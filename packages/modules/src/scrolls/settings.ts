import { BehaviorSubject, type Observable } from 'rxjs';
import { createNamespacedStore, type StorageLike } from '@kernlize/kernel';

/**
 * Where scrolls are looked for when nothing is configured: the applet relay kernl reads, and two
 * public relays the published scrolls are on today.
 *
 * @example
 * ```ts
 * DEFAULT_SCROLL_RELAYS[0]; // 'wss://relay.napplet.soy'
 * ```
 */
export const DEFAULT_SCROLL_RELAYS: readonly string[] = Object.freeze(['wss://relay.napplet.soy', 'wss://nos.lol', 'wss://relay.primal.net']);

/** Where the shell looks for scrolls. */
export interface ScrollLookup {
  readonly relays: readonly string[];
  /** Also ask a scroll publisher's outbox relays when looking one up by address. */
  readonly outbox: boolean;
}

/** The person's scroll lookup settings, persisted under `kernl:scrolls:lookup:v1`. */
export interface ScrollSettings {
  get(): ScrollLookup;
  readonly changes$: Observable<ScrollLookup>;
  /** Add a relay; rejects `invalid:relay-url` for anything but a `ws(s)://` address. */
  add(url: string): void;
  remove(url: string): void;
  setOutbox(on: boolean): void;
}

const KEY = 'scrolls:lookup:v1';
const RELAY = /^wss?:\/\/\S+$/;

function read(raw: Partial<ScrollLookup>): ScrollLookup {
  const relays = Array.isArray(raw.relays) ? raw.relays.filter((url) => typeof url === 'string' && RELAY.test(url)) : DEFAULT_SCROLL_RELAYS;
  return Object.freeze({ relays: Object.freeze([...relays]), outbox: raw.outbox !== false });
}

/**
 * Create the scroll lookup settings: the scroll relays, and the switch that adds a publisher's
 * outbox when a scroll is looked up by address. Kept by the scrolls module, not as a kernel
 * relay tier, so the kernel's tiers stay as they are.
 *
 * @param storage - Where the settings persist.
 * @returns The settings, replaying the current value to new subscribers.
 * @example
 * ```ts
 * const settings = createScrollSettings(localStorage);
 * settings.add('wss://relay.example');
 * settings.get().relays; // [..., 'wss://relay.example']
 * ```
 */
export function createScrollSettings(storage: StorageLike): ScrollSettings {
  const store = createNamespacedStore(storage, 'kernl');
  const state = new BehaviorSubject(read(store.getJson<Partial<ScrollLookup>>(KEY, {})));
  const save = (next: ScrollLookup): void => {
    store.setJson(KEY, next);
    state.next(read(next));
  };
  return {
    get: () => state.value,
    changes$: state.asObservable(),
    add: (url) => {
      if (!RELAY.test(url)) throw new Error('invalid:relay-url');
      if (!state.value.relays.includes(url)) save({ ...state.value, relays: [...state.value.relays, url] });
    },
    remove: (url) => save({ ...state.value, relays: state.value.relays.filter((relay) => relay !== url) }),
    setOutbox: (on) => save({ ...state.value, outbox: on }),
  };
}
