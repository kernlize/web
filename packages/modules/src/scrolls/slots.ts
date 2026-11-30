import { BehaviorSubject, distinctUntilChanged, map, type Observable } from 'rxjs';
import { createNamespacedStore, type StorageLike } from '@kernlize/kernel';
import type { ScrollDescriptor, ScrollParam } from './types.js';

/** Which scroll serves a use: the built-in, or one published scroll pinned by its event id. */
export type SlotChoice =
  | { readonly kind: 'built-in' }
  | { readonly kind: 'event'; readonly id: string; readonly pubkey: string; readonly relays: readonly string[]; readonly name: string };

/** The scroll each named use runs, persisted under `kernl:scrolls:slots:v1`. */
export interface ScrollSlots {
  get(slot: string): SlotChoice;
  changes(slot: string): Observable<SlotChoice>;
  use(slot: string, scroll: ScrollDescriptor): void;
  reset(slot: string): void;
}

const KEY = 'scrolls:slots:v1';
const BUILT_IN: SlotChoice = Object.freeze({ kind: 'built-in' });

function valid(choice: unknown): choice is SlotChoice {
  if (!choice || typeof choice !== 'object') return false;
  const value = choice as Record<string, unknown>;
  return value.kind === 'built-in' || (value.kind === 'event' && typeof value.id === 'string' && typeof value.pubkey === 'string' && typeof value.name === 'string' && Array.isArray(value.relays));
}

/**
 * Create the slots: per use, which scroll runs. A published scroll is pinned by its event id; kind
 * 1227 is a regular event, so the bytes behind a choice never change under the person (D-078).
 *
 * @param storage - Where the choices persist.
 * @returns The slots.
 * @example
 * ```ts
 * const slots = createScrollSlots(localStorage);
 * slots.use('store', followsOnly);
 * slots.get('store'); // { kind: 'event', id: '…', name: 'Follows only', … }
 * ```
 */
export function createScrollSlots(storage: StorageLike): ScrollSlots {
  const store = createNamespacedStore(storage, 'kernl');
  const state = new BehaviorSubject<Readonly<Record<string, SlotChoice>>>(store.getJson<Record<string, SlotChoice>>(KEY, {}));
  const get = (slot: string): SlotChoice => {
    const choice = state.value[slot];
    return valid(choice) ? choice : BUILT_IN;
  };
  const set = (slot: string, choice: SlotChoice): void => {
    const next = { ...state.value, [slot]: choice };
    store.setJson(KEY, next);
    state.next(next);
  };
  return {
    get,
    changes: (slot) => state.pipe(map(() => get(slot)), distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b))),
    use: (slot, scroll) => set(slot, scroll.builtIn ? BUILT_IN : { kind: 'event', id: scroll.id, pubkey: scroll.pubkey, relays: [...scroll.relays], name: scroll.name }),
    reset: (slot) => set(slot, BUILT_IN),
  };
}

/**
 * The required parameters a use cannot fill. Empty means the scroll fits that use.
 *
 * @param params - The scroll's parameters.
 * @param fillable - Parameter names the use fills, with their types.
 * @returns The parameters in the way, in tag order.
 * @example
 * ```ts
 * unfilledParams(resonate.params, STORE_FILLS); // [{ name: 'target_event', type: 'event', … }]
 * ```
 */
export function unfilledParams(params: readonly ScrollParam[], fillable: Readonly<Record<string, ScrollParam['type']>>): readonly ScrollParam[] {
  return params.filter((param) => param.required && fillable[param.name] !== param.type);
}
