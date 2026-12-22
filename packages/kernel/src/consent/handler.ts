import { catchError, EMPTY, lastValueFrom, takeUntil, timer, toArray } from 'rxjs';
import type { EventStore } from 'applesauce-core';
import { isAddressableKind, isReplaceable } from 'applesauce-core/helpers';
import type { AddressPointerLoader } from 'applesauce-loaders/loaders';
import type { ConsentRequest } from '@kehto/runtime';
import type { EventTemplate, NostrEvent } from '@napplet/core';
import type { AppletIdentity, ConsentLine, ConsentSummary } from '../types.js';
import { toAskChannel, type AskChannel, type AskHost } from '../asks/channel.js';
import type { Ask, SignAnswer } from '../asks/kinds.js';
import { describeChange, isDestructiveKind } from './describe-change.js';

/** Finds the current version of a replaceable event so the summary can show a diff; undefined when it cannot be found. */
export type LookupBefore = (kind: number, pubkey: string, identifier?: string) => Promise<NostrEvent | undefined>;

/** Maps a window to the verified applet running in it. */
export type ResolveAppletIdentity = (windowId: string) => AppletIdentity | undefined;

/**
 * How long a consent prompt waits for the network to return the current version, in milliseconds.
 *
 * @example
 * ```ts
 * const lookup = lookupReplaceable(eventStore, { loader, relays: () => tiers.super, timeoutMs: CURRENT_VERSION_TIMEOUT_MS / 2 });
 * ```
 */
export const CURRENT_VERSION_TIMEOUT_MS = 4000;

/**
 * The line a destructive summary carries when the version it replaces could not be loaded.
 *
 * @example
 * ```ts
 * summary.lines[0] === UNKNOWN_CURRENT_VERSION; // true when the replaced version could not be loaded
 * UNKNOWN_CURRENT_VERSION.label; // 'Current version'
 * ```
 */
export const UNKNOWN_CURRENT_VERSION: ConsentLine = { label: 'Current version', after: 'could not be loaded; this replaces it entirely' };

/** Options for {@link lookupReplaceable}. */
export interface LookupReplaceableOptions {
  /** Loads the current version from the network when the store has none. Without it the lookup reads the store only. */
  readonly loader?: AddressPointerLoader;
  /** The relays to ask, read each time a lookup runs. */
  readonly relays?: () => readonly string[];
  /** How long to wait for the loader; defaults to {@link CURRENT_VERSION_TIMEOUT_MS}. */
  readonly timeoutMs?: number;
}

function newest(events: readonly NostrEvent[]): NostrEvent | undefined {
  return events.reduce<NostrEvent | undefined>((best, event) => (!best || event.created_at > best.created_at ? event : best), undefined);
}

/**
 * A {@link LookupBefore} over the shell's event store and, on a miss, the
 * network.
 *
 * The store answers first. When it holds no version, the applesauce address
 * loader asks the given relays and the lookup waits at most `timeoutMs` for
 * an answer, then takes the newest version that arrived. A loader that fails
 * or stays silent yields undefined, which the consent summary reports as a
 * current version that could not be loaded.
 *
 * @param store - The event store that holds the current replaceable events.
 * @param options - Network loader, relays and timeout.
 * @returns A lookup for {@link createConsentHandler} and {@link createSigningConsent}.
 * @example
 * ```ts
 * const lookupBefore = lookupReplaceable(eventStore, { loader, relays: () => tiers.get().discovery });
 * createConsentHandler(host, lookupBefore, resolveApplet);
 * ```
 */
export function lookupReplaceable(store: Pick<EventStore, 'getReplaceable'>, options: LookupReplaceableOptions = {}): LookupBefore {
  const { loader } = options;
  return async (kind, pubkey, identifier) => {
    const cached = store.getReplaceable(kind, pubkey, identifier);
    if (cached || !loader) return cached;
    const pointer = { kind, pubkey, relays: [...(options.relays?.() ?? [])], ...(identifier === undefined ? {} : { identifier }) };
    const loaded = await lastValueFrom(
      loader(pointer).pipe(takeUntil(timer(options.timeoutMs ?? CURRENT_VERSION_TIMEOUT_MS)), catchError(() => EMPTY), toArray()),
    );
    return newest(loaded);
  };
}

function identifierOf(event: NostrEvent): string | undefined {
  if (!isAddressableKind(event.kind)) return undefined;
  const tag = event.tags.find((entry) => entry[0] === 'd');
  return tag?.[1] ?? '';
}

/**
 * Describe a write against the version it replaces. A replaceable or
 * addressable write whose current version cannot be found stays destructive
 * and says so first, rather than reading as a first version that removes
 * nothing.
 */
/** The `sign.replace` ask for a draft: the version it replaces, when found, and kernl's summary of the change. `leaseChoicesMs` is present only when a timed answer covers this write. */
async function signAsk(windowId: string, draft: NostrEvent, lookupBefore: LookupBefore, applet: AppletIdentity, leaseChoicesMs?: readonly number[]): Promise<Ask<'sign.replace'>> {
  const ask = (before: NostrEvent | undefined, defaultText: ConsentSummary): Ask<'sign.replace'> => ({
    kind: 'sign.replace',
    windowId,
    applet,
    facts: { draft, ...(before ? { before } : {}), ...(leaseChoicesMs === undefined ? {} : { leaseChoicesMs }) },
    defaultText,
  });
  if (!isReplaceable(draft.kind)) return ask(undefined, describeChange(draft, undefined, applet));
  const before = await lookupBefore(draft.kind, draft.pubkey, identifierOf(draft));
  const summary = describeChange(draft, before, applet);
  return ask(before, before ? summary : { ...summary, lines: [UNKNOWN_CURRENT_VERSION, ...summary.lines] });
}

/**
 * Answer kehto's own consent requests.
 *
 * The kehto runtime kernl pins emits only `firewall-policy` requests, which
 * carry no event; kernl's guard decides firewall policy itself, so those are
 * refused without asking. Destructive writes are not asked for here: kehto
 * signs through `ShellAdapter.auth.getSigner`, and kernl gates that seam with
 * {@link createSigningConsent}. A request that does carry an event, from a
 * window the shell recognises, is still described and put to the user, so a
 * kehto release that adds such prompts is answered honestly; one from a
 * window the shell cannot name is refused.
 *
 * @param host - The host whose renderer draws `sign.replace`, or the kernel's ask channel.
 * @param lookupBefore - Finds the current replaceable event for the diff.
 * @param resolveApplet - Maps the requesting window to its applet identity.
 * @returns A handler for `bridge.registerConsentHandler`.
 * @example
 * ```ts
 * bridge.registerConsentHandler(createConsentHandler(host, lookupBefore, (windowId) => applets.get(windowId)?.summary.identity));
 * ```
 */
export function createConsentHandler(
  host: AskHost | AskChannel,
  lookupBefore: LookupBefore,
  resolveApplet: ResolveAppletIdentity,
): (request: ConsentRequest) => void {
  return (request) => {
    const applet = resolveApplet(request.windowId);
    const { event } = request;
    if (!event || !applet) {
      request.resolve(false);
      return;
    }
    const asks = toAskChannel(host);
    // kehto's own request carries no window-scoped lease, so its answer is the one write it asked about.
    void signAsk(request.windowId, event, lookupBefore, applet).then((ask) => asks.ask(ask)).then((answer) => request.resolve(answer === 'once'));
  };
}

/** The event fields the signing gate reads, as an applet supplied them. */
export type SigningTemplate = Readonly<Partial<EventTemplate>>;

/**
 * Resolves when an applet's write may be signed and rejects with a stable
 * reason when it may not: `denied:consent` when the user refuses,
 * `denied:unknown-applet` for a write from a window the shell did not mount,
 * `denied:signed-out` for a write while nobody is signed in,
 * `invalid:event-kind` when the kind is not a number.
 */
export type SigningConsent = (windowId: string, template: SigningTemplate) => Promise<void>;

/**
 * The lengths a timed answer may lease a window's routine writes for, in milliseconds, shortest
 * first: five minutes, ten minutes, an hour and a day (D-092).
 *
 * @example
 * ```ts
 * SIGNING_LEASE_CHOICES_MS; // [300000, 600000, 3600000, 86400000]
 * ```
 */
export const SIGNING_LEASE_CHOICES_MS: readonly number[] = Object.freeze([5 * 60_000, 10 * 60_000, 60 * 60_000, 24 * 60 * 60_000]);

/**
 * The signing gate, with the leases it keeps beside it: what the shell calls when a window goes
 * away, so a lease never outlives the applet that was given it.
 *
 * @example
 * ```ts
 * const consent: SigningConsentGate = createSigningConsent(options);
 * consent.forget(windowId); // the window was revoked or closed
 * ```
 */
export type SigningConsentGate = SigningConsent & {
  /** Drop the lease of one window, as the shell does when it revokes or closes that window. */
  forget(windowId: string): void;
  /** Drop every lease, as the shell does when the account changes. */
  forgetAll(): void;
};

/** What {@link createSigningConsent} needs from the shell. */
export interface SigningConsentOptions {
  /** The host whose renderer draws `sign.replace`, or the kernel's ask channel. */
  readonly host: AskHost | AskChannel;
  readonly lookupBefore: LookupBefore;
  readonly resolveApplet: ResolveAppletIdentity;
  /** The account that will sign, for the before lookup; undefined while nobody is signed in. */
  readonly pubkey: () => string | undefined;
  /** The clock a lease is measured against; `Date.now` when left out. */
  readonly now?: () => number;
  /** The lengths a timed answer may take, in milliseconds; {@link SIGNING_LEASE_CHOICES_MS} when left out. Duplicates, and values that are not positive and finite, are dropped, and the list is sorted shortest first. */
  readonly leaseChoicesMs?: readonly number[];
}

function draftOf(template: SigningTemplate, kind: number, pubkey: string): NostrEvent {
  return {
    id: '',
    sig: '',
    pubkey,
    kind,
    created_at: template.created_at ?? 0,
    tags: Array.isArray(template.tags) ? template.tags : [],
    content: typeof template.content === 'string' ? template.content : '',
  };
}

/** One window's timed answer: the account it was given for, and when it stops counting. */
interface Lease {
  readonly pubkey: string;
  readonly until: number;
}

/** The lease lengths to offer: finite positive numbers only, each once, shortest first. */
function normalizedChoices(choices: readonly number[]): readonly number[] {
  return Object.freeze([...new Set(choices.filter((ms) => Number.isFinite(ms) && ms > 0))].sort((a, b) => a - b));
}

/** The lease length a timed answer chose, when it is one of the offered choices; undefined otherwise. */
function timedLeaseOf(answer: SignAnswer, choices: readonly number[] | undefined): number | undefined {
  if (typeof answer !== 'object' || answer === null) return undefined;
  return choices?.includes(answer.leaseMs) ? answer.leaseMs : undefined;
}

/**
 * The consent gate kernl puts in front of every signature it makes for an
 * applet.
 *
 * Every write is put to the person: no kind is signed because it is harmless
 * (D-092). A write is described as what it changes; a destructive kind (see
 * {@link isDestructiveKind}) is described against the account's current
 * version, from the event store or the network (see {@link lookupReplaceable}),
 * and a routine one carries a preview. Nothing is signed unless the answer
 * allows it.
 *
 * A routine write may be allowed for a while: the person's timed answer lets
 * that window's routine writes through for one of the lease lengths the ask
 * offered ({@link SIGNING_LEASE_CHOICES_MS}) without asking again. A lease is
 * the asking window's, ends when the account changes, and never covers a
 * destructive write, which is asked about every time. The summary's `event` is
 * the unsigned draft: its `id` and `sig` are empty because signing has not
 * happened yet.
 *
 * @param options - Host, before lookup, window-to-applet lookup, the signing pubkey, the clock and the lease choices.
 * @returns The gate for `createAuthHooks` and the outbox service.
 * @example
 * ```ts
 * const consent = createSigningConsent({ host, lookupBefore: lookupReplaceable(store), resolveApplet, pubkey: () => accounts.active?.pubkey });
 * await consent('applet-1', { kind: 1, content: 'hello', tags: [] }); // asks the user first
 * ```
 */
export function createSigningConsent(options: SigningConsentOptions): SigningConsentGate {
  const now = options.now ?? Date.now;
  const leaseChoicesMs = normalizedChoices(options.leaseChoicesMs ?? SIGNING_LEASE_CHOICES_MS);
  const leases = new Map<string, Lease>();
  const leased = (windowId: string, pubkey: string): boolean => {
    const lease = leases.get(windowId);
    if (!lease) return false;
    if (lease.pubkey === pubkey && lease.until > now()) return true;
    leases.delete(windowId);
    return false;
  };
  const gate = async (windowId: string, template: SigningTemplate): Promise<void> => {
    const { kind } = template;
    if (typeof kind !== 'number') throw new Error('invalid:event-kind');
    const applet = options.resolveApplet(windowId);
    if (!applet) throw new Error('denied:unknown-applet');
    const pubkey = options.pubkey();
    if (pubkey === undefined) throw new Error('denied:signed-out');
    const destructive = isDestructiveKind(kind);
    if (!destructive && leased(windowId, pubkey)) return;
    const choices = destructive || leaseChoicesMs.length === 0 ? undefined : leaseChoicesMs;
    const answer = await toAskChannel(options.host).ask(await signAsk(windowId, draftOf(template, kind, pubkey), options.lookupBefore, applet, choices));
    const leaseMs = answer === 'once' ? undefined : timedLeaseOf(answer, choices);
    // Only an allow allows: an answer that is not `'once'` and names no offered lease is a refusal (D-067).
    if (answer !== 'once' && leaseMs === undefined) throw new Error('denied:consent');
    if (leaseMs !== undefined) leases.set(windowId, { pubkey, until: now() + leaseMs });
  };
  return Object.assign(gate, {
    forget: (windowId: string): void => {
      leases.delete(windowId);
    },
    forgetAll: (): void => leases.clear(),
  });
}
