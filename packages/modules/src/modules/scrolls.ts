import { selectRelayTier, type KernlModule } from '@kernlize/kernel';
import type { ConnectedEventCache } from '../cache/connect.js';
import { inlineScrollEngine } from '../scrolls/engines.js';
import { browseScrolls, builtInStoreScroll, createScrollRequester, resolveScroll, scrollPointer, type ScrollNetwork } from '../scrolls/lookup.js';
import { runScroll } from '../scrolls/session.js';
import { createScrollSettings } from '../scrolls/settings.js';
import { createScrollSlots } from '../scrolls/slots.js';
import type { ScrollEngine, ScrollLimits, ScrollsApi } from '../scrolls/types.js';

/** Options for {@link scrollsModule}. */
export interface ScrollsModuleOptions {
  /** Where scrolls run. A browser shell passes a Worker engine, which can stop a scroll stuck in a loop; on-thread by default. */
  readonly engine?: () => ScrollEngine;
  readonly limits?: Partial<ScrollLimits>;
}

/**
 * Scrolls (NIP-5C): `kernl.scrolls`, small wasm programs that build requests from their
 * parameters and pick events from what comes back. The store lists whatever its slot's scroll
 * displays (D-077); the slot points at the built-in until the person picks another (D-078).
 *
 * @param options - The engine and limits.
 * @returns The module; its api is the `ScrollsApi`.
 * @example
 * ```ts
 * const kernl = createKernl({ host, modules: [scrollsModule({ engine: () => workerScrollEngine(spawn) }), catalogModule()] });
 * kernl.scrolls.browse().subscribe(render);
 * ```
 */
export function scrollsModule(options: ScrollsModuleOptions = {}): KernlModule<'scrolls', ScrollsApi> {
  return {
    id: 'scrolls',
    setup(context) {
      const settings = createScrollSettings(context.storage);
      const slots = createScrollSlots(context.storage);
      const engine = options.engine ?? inlineScrollEngine;
      const network: ScrollNetwork = {
        pool: context.pool,
        store: context.eventStore,
        loadReplaceable: (pointer) => context.loadReplaceable(pointer),
        // Read when asked, so the cache module may be loaded after this one, or not at all.
        cache: (filters) => context.find<ConnectedEventCache>('cache')?.cacheRequest(filters) ?? Promise.resolve([]),
      };
      const resolve: ScrollsApi['resolve'] = async (address) => {
        const pointer = scrollPointer(address);
        if (!pointer) throw new Error('invalid:scroll-address');
        return resolveScroll(network, pointer, settings.get());
      };
      return {
        api: {
          settings,
          slots,
          builtIn: builtInStoreScroll,
          browse: () => browseScrolls(network, settings.get().relays),
          resolve,
          scrollFor: async (slot) => {
            const choice = slots.get(slot);
            return choice.kind === 'built-in' ? builtInStoreScroll() : resolveScroll(network, { id: choice.id, relays: choice.relays, author: choice.pubkey }, settings.get());
          },
          run: (scroll, values, run = {}) => {
            const base = run.baseRelays ?? ((filter) => selectRelayTier(context.tiers, [filter]));
            return runScroll(engine, scroll, values, createScrollRequester(network, base), { ...(run.dryRun ? { dryRun: true } : {}), limits: { ...options.limits, ...run.limits } });
          },
        },
      };
    },
  };
}
