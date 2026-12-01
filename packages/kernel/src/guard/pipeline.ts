import { Subject, type Observable } from 'rxjs';
import type { NappletMessageDecision } from '@kehto/shell';
import {
  classifyEnvelope,
  createFocusRateLimiter,
  createIngressGuard,
  createVisibilityGate,
  estimateEnvelopeSize,
  type AdmitOptions,
  type FocusRateLimiter,
  type GuardConfig,
  type GuardDisposition,
  type GuardEnvelope,
  type GuardEvent,
  type IngressGuard,
  type OpClass,
  type VisibilityGate,
  type WindowVisibility,
} from '@kernlize/guard';
import { createForwardedKeys } from './forwarded-keys.js';
import { createKeymapHold } from './keymap-hold.js';

/** The window a message came from, as the shell resolved it. Never taken from the message. */
export interface WindowResolution {
  readonly windowId: string;
  readonly napplet: string;
}

/** Options for {@link createGuardPipeline}. */
export interface GuardPipelineOptions {
  /** The limits in force, or `null` while the guard is off (D-086). */
  readonly config: GuardConfig | null;
  readonly now?: () => number;
  /** Receives every guard event from every layer. */
  readonly onEvent?: (event: GuardEvent) => void;
  /**
   * Called once when a window crosses the quarantine threshold; kernl revokes it here, before the
   * triggering envelope is dispatched. `reason` is the guard's: `flood:quarantine` or `flood:hidden-resource`;
   * `config` is the one whose limit was crossed.
   */
  readonly onQuarantine?: (windowId: string, napplet: string, reason: string, config: GuardConfig) => void;
  /** Visibility for a window the pipeline has not been told about yet. */
  readonly getVisibility?: (windowId: string) => WindowVisibility;
  /** Called when a window becomes visible; kernl releases the port envelopes kehto held for it here. */
  readonly onRelease?: (windowId: string) => void;
}

/** What the pipeline decided about a message. `unrouted` means no registered window sent it. */
export type PipelineDisposition = GuardDisposition | 'unrouted';

/** A message held back until its window is visible or its budget refills. */
interface Pending {
  readonly event: MessageEvent;
  readonly napplet: string;
  readonly envelope: GuardEnvelope;
  readonly forward: (event: MessageEvent) => void;
}

/** The composed guard the shell puts in front of kehto's bridge. */
export interface GuardPipeline {
  /** The limits in force, or `null` while the guard is off. */
  readonly config: GuardConfig | null;
  /** A window whose reported focus changed, after the guard updated its answer. */
  readonly focusChanges$: Observable<string>;
  /**
   * Rebuild every layer for a configuration; held messages are dropped and counters restart.
   * `null` turns the limits off: what was held is handed on, and every message passes from then on
   * except a forwarded key's repeat and an early keymap, which are the person's, not the guard's (D-054, D-086).
   */
  setConfig(config: GuardConfig | null): void;
  /**
   * Admit, hold or drop one window-level message. Messages from unregistered
   * windows are forwarded so the bridge can report them as unrouted.
   */
  handleWindowMessage(event: MessageEvent, resolveWindow: (event: MessageEvent) => WindowResolution | null, forward: (event: MessageEvent) => void): PipelineDisposition;
  /**
   * Decide one envelope that arrived over a bound port, for kehto's
   * `filterNappletMessage`. `defer` holds every non-control envelope from a
   * window that is not visible (reason `hidden:<class>`) until it is visible
   * again, up to `deferQueue` envelopes, and a shortcut registration from a
   * window in its first second until that second is over (D-054). `drop` discards an envelope over its
   * size cap, a forwarded key that is a held key's repeat or comes from a
   * window that is not focused (D-054), a burst above the per-second rate, a request over the
   * focus-aware rate limiter's budget, a hidden window's envelope past the defer
   * queue, and the envelope that triggers a quarantine. Control envelopes are
   * dispatched unless the window is quarantined.
   */
  observe(windowId: string, napplet: string, message: unknown): NappletMessageDecision;
  setVisibility(windowId: string, visibility: WindowVisibility): void;
  getVisibility(windowId: string): WindowVisibility;
  /** Lift quarantine after the user chose to. */
  release(windowId: string): void;
  isQuarantined(windowId: string): boolean;
  /** Drop every queue and counter for a window. */
  forget(windowId: string): void;
  /** Forward what the budget and visibility now allow. */
  drainAll(windowId: string): void;
}

interface Layers {
  config: GuardConfig;
  ingress: IngressGuard;
  gate: VisibilityGate;
  rateLimiter: FocusRateLimiter;
}

function toEnvelope(data: unknown): GuardEnvelope {
  const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  const event = typeof record.event === 'object' && record.event !== null ? (record.event as Record<string, unknown>) : {};
  const envelope: GuardEnvelope = {
    type: typeof record.type === 'string' ? record.type : 'unknown',
    size: estimateEnvelopeSize(data),
  };
  return typeof event.kind === 'number' ? { ...envelope, kind: event.kind } : envelope;
}

/** One envelope that arrived over a bound port, with the visibility the shell reported for its window. */
interface PortEnvelope {
  readonly windowId: string;
  readonly napplet: string;
  readonly envelope: GuardEnvelope;
  readonly visibility: WindowVisibility;
}

/** How the pipeline holds a hidden window's port envelope: counted against `deferQueue`, reported, and left with kehto. */
type HoldPort = (port: PortEnvelope, opClass: OpClass) => NappletMessageDecision;

/**
 * What the pipeline answers for a port envelope once the ingress guard has
 * admitted it. Control envelopes are dispatched; a hidden window's other
 * envelopes are held; the rest go to the rate limiter.
 */
function judgePort(port: PortEnvelope, admitted: GuardDisposition, rateLimiter: FocusRateLimiter, hold: HoldPort): NappletMessageDecision {
  const { windowId, napplet, envelope, visibility } = port;
  if (admitted === 'quarantine') return 'drop';
  const opClass = classifyEnvelope(envelope);
  if (opClass === 'control') {
    if (admitted === 'pass') rateLimiter.observe(windowId, napplet, envelope, visibility);
    return 'dispatch';
  }
  if (admitted !== 'pass') return 'drop';
  if (!visibility.visible) return hold(port, opClass);
  return rateLimiter.observe(windowId, napplet, envelope, visibility).decision === 'pass' ? 'dispatch' : 'drop';
}

function push(queue: Map<string, Pending[]>, windowId: string, pending: Pending): void {
  const list = queue.get(windowId) ?? [];
  list.push(pending);
  queue.set(windowId, list);
}

function take(queue: Map<string, Pending[]>, windowId: string, count: number): Pending[] {
  const list = queue.get(windowId) ?? [];
  return list.splice(0, count);
}

/**
 * How long a window's keymap waits after the window starts: its first second
 * (D-054). The wait was the legacy rate gate's startup window, which kehto's
 * runtime no longer has under the firewall (D-056); one second is what that
 * window was in every profile, and what the keymap is held for still.
 */
const KEYMAP_HOLD_MS = 1000;

/** A window nobody has reported on yet counts as visible and unfocused, as the visibility gate counts it. */
const UNKNOWN_VISIBILITY: WindowVisibility = { visible: true, focused: false };

/**
 * What the pipeline does with shortcut traffic before the guard counts anything
 * (D-054). A held key is the person's typing, not the applet's traffic, so its
 * repeats are dropped; an applet's keymap arrives as it starts, so it waits out
 * the window's first second.
 */
function createKeyTraffic(startupMs: () => number, release: (windowId: string) => void) {
  const forwarded = createForwardedKeys();
  const keymap = createKeymapHold({ startupMs, release });
  return {
    decide(windowId: string, message: unknown, focused: boolean, at: number): NappletMessageDecision | undefined {
      if (forwarded.drops(windowId, message, focused, at)) return 'drop';
      return keymap.holds(windowId, message, at) ? 'defer' : undefined;
    },
    holding: keymap.holding,
    forget(windowId: string): void {
      forwarded.forget(windowId);
      keymap.forget(windowId);
    },
  };
}

/**
 * The ingress guard says why it quarantined only in its event, emitted inside `admit`, so the
 * pipeline keeps the last quarantine reason for the callback that follows.
 */
function trackQuarantines(sink: ((event: GuardEvent) => void) | undefined): { readonly onEvent: (event: GuardEvent) => void; reason(): string } {
  let last = '';
  return {
    onEvent(event) {
      if (event.disposition === 'quarantine') last = event.reason;
      sink?.(event);
    },
    reason: () => last,
  };
}

/**
 * Compose the guard: ingress flood control, then the visibility gate, then the
 * focus-aware rate limiter, then kehto's bridge.
 *
 * What is enforced where (D-020): kehto binds NAP traffic to a `MessagePort`
 * the bridge owns. Window-level messages, of which only `napplet.hello` is
 * legitimate, are held or dropped by `handleWindowMessage`. Port traffic
 * reaches `observe` through kehto's `filterNappletMessage`, whose answer
 * kehto follows: dispatch, hold until `releaseDeferred`, or drop. Hidden
 * windows' envelopes are held and `onRelease` is called when the window is
 * visible again. Quarantine revokes the window inside the filter, and kehto
 * discards what it held. kehto's runtime then charges what it
 * carries out against the same budgets (`createRuntimeRateLimiter`), held
 * envelopes included, and puts each request to the firewall.
 *
 * @param options - Configuration, clock, event sink and quarantine callback.
 * @returns The pipeline.
 * @example
 * ```ts
 * const pipeline = createGuardPipeline({ config: createGuardConfig('strict'), onEvent: (e) => log.push(e) });
 * window.addEventListener('message', (event) => pipeline.handleWindowMessage(event, resolve, bridge.handleMessage));
 * ```
 */
export function createGuardPipeline(options: GuardPipelineOptions): GuardPipeline {
  let config = options.config;
  const clock = options.now ?? Date.now;
  const focusChanges$ = new Subject<string>();
  const known = new Map<string, WindowVisibility>();
  const heldByIngress = new Map<string, Pending[]>();
  const heldByGate = new Map<string, Pending[]>();
  const handOn = (windowId: string): void => options.onRelease?.(windowId);
  // A hidden window's envelopes stay held while the guard is on; becoming visible hands them on with the keymap.
  const keys = createKeyTraffic(() => KEYMAP_HOLD_MS, (windowId) => (!layers || visibilityOf(windowId).visible) && handOn(windowId));
  const quarantines = trackQuarantines(options.onEvent);
  const layerOptions = (limits: GuardConfig) => ({
    config: limits,
    ...(options.now ? { now: options.now } : {}),
    onEvent: quarantines.onEvent,
  });
  // The gate only asks for the applet while `defer` runs, which always follows `admit`.
  let deferring = '';
  const buildLayers = (limits: GuardConfig | null): Layers | null => {
    if (!limits) return null;
    const built: Layers = {
      config: limits,
      ingress: createIngressGuard(layerOptions(limits)),
      gate: createVisibilityGate({ ...layerOptions(limits), nappletFor: () => deferring }),
      rateLimiter: createFocusRateLimiter(layerOptions(limits)),
    };
    for (const [windowId, visibility] of known) built.gate.setVisibility(windowId, visibility);
    return built;
  };
  let layers = buildLayers(config);

  function visibilityOf(windowId: string): WindowVisibility {
    const seen = known.get(windowId);
    if (seen || !options.getVisibility) return seen ?? UNKNOWN_VISIBILITY;
    const visibility = options.getVisibility(windowId);
    known.set(windowId, visibility);
    layers?.gate.setVisibility(windowId, visibility);
    return visibility;
  }

  function pastGate(windowId: string, pending: Pending): GuardDisposition {
    if (!layers) {
      pending.forward(pending.event);
      return 'pass';
    }
    const opClass = classifyEnvelope(pending.envelope);
    if (layers.gate.shouldDefer(windowId, opClass)) {
      deferring = pending.napplet;
      if (!layers.gate.defer(windowId, pending.envelope)) return 'reject';
      push(heldByGate, windowId, pending);
      return 'defer';
    }
    return pastRateLimiter(windowId, pending, layers.rateLimiter);
  }

  function pastRateLimiter(windowId: string, pending: Pending, rateLimiter: FocusRateLimiter): GuardDisposition {
    const result = rateLimiter.observe(windowId, pending.napplet, pending.envelope, visibilityOf(windowId));
    if (result.decision !== 'pass') return 'reject';
    pending.forward(pending.event);
    return 'pass';
  }

  function admit(active: Layers, port: Omit<PortEnvelope, 'visibility'>, admitOptions?: AdmitOptions): GuardDisposition {
    const { windowId, napplet, envelope } = port;
    const disposition = active.ingress.admit(windowId, napplet, envelope, visibilityOf(windowId), admitOptions);
    if (disposition === 'quarantine') options.onQuarantine?.(windowId, napplet, quarantines.reason(), active.config);
    return disposition;
  }

  function holdPort(gate: VisibilityGate): HoldPort {
    return (port, opClass) => {
      const { windowId, napplet } = port;
      deferring = napplet;
      if (!gate.defer(windowId, port.envelope)) return 'drop';
      options.onEvent?.({ disposition: 'defer', windowId, napplet, opClass, reason: `hidden:${opClass}`, at: clock() });
      return 'defer';
    };
  }

  function drainAll(windowId: string): void {
    if (!layers) return;
    const released = layers.ingress.drain(windowId).length;
    for (const pending of take(heldByIngress, windowId, released)) pastGate(windowId, pending);
    const visible = layers.gate.drain(windowId).length;
    for (const pending of take(heldByGate, windowId, visible)) pastRateLimiter(windowId, pending, layers.rateLimiter);
  }

  /** Turning the limits off hands on what they held, window messages first, then what kehto holds. */
  function handOnEverything(): void {
    for (const queue of [heldByIngress, heldByGate]) {
      for (const list of queue.values()) for (const pending of list) pending.forward(pending.event);
    }
    for (const windowId of known.keys()) if (!keys.holding(windowId)) handOn(windowId);
  }

  return {
    get config() {
      return config;
    },
    focusChanges$: focusChanges$.asObservable(),
    setConfig(next) {
      if (!next) handOnEverything();
      config = next;
      layers = buildLayers(next);
      heldByIngress.clear();
      heldByGate.clear();
    },
    handleWindowMessage(event, resolveWindow, forward) {
      const resolved = resolveWindow(event);
      if (!resolved) {
        forward(event);
        return 'unrouted';
      }
      const { windowId, napplet } = resolved;
      const pending: Pending = { event, napplet, envelope: toEnvelope(event.data), forward };
      if (!layers) return pastGate(windowId, pending);
      const disposition = admit(layers, { windowId, napplet, envelope: pending.envelope });
      if (disposition === 'defer') push(heldByIngress, windowId, pending);
      return disposition === 'pass' ? pastGate(windowId, pending) : disposition;
    },
    observe(windowId, napplet, message) {
      const visibility = visibilityOf(windowId);
      const shortcut = keys.decide(windowId, message, visibility.focused, clock());
      if (shortcut) return shortcut;
      if (!layers) return 'dispatch';
      const envelope = toEnvelope(message);
      const port: PortEnvelope = { windowId, napplet, envelope, visibility };
      return judgePort(port, admit(layers, port, { hold: false }), layers.rateLimiter, holdPort(layers.gate));
    },
    setVisibility(windowId, visibility) {
      const previousFocus = known.get(windowId)?.focused;
      known.set(windowId, visibility);
      layers?.gate.setVisibility(windowId, visibility);
      if (previousFocus !== visibility.focused) focusChanges$.next(windowId);
      if (!visibility.visible) return;
      drainAll(windowId);
      // kehto hands on everything it holds for a window at once, so a held keymap keeps the rest until its wait is over.
      if (!keys.holding(windowId)) handOn(windowId);
    },
    getVisibility: visibilityOf,
    release: (windowId) => layers?.ingress.release(windowId),
    isQuarantined: (windowId) => layers?.ingress.isQuarantined(windowId) ?? false,
    forget(windowId) {
      layers?.ingress.forget(windowId);
      layers?.gate.forget(windowId);
      layers?.rateLimiter.forget(windowId);
      keys.forget(windowId);
      heldByIngress.delete(windowId);
      heldByGate.delete(windowId);
      known.delete(windowId);
    },
    drainAll,
  };
}
