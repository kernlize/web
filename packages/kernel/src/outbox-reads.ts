import { createRelayEventResult, type RelayEventResult, type ServiceHandler } from '@kehto/runtime';
import type { NostrEvent } from '@napplet/core';
import type { Observable, Subscription as RxSubscription } from 'rxjs';
import type { StreamingOutboxRouter } from '@kehto/services';
import { createInspectedOutboxService } from './outbox-diagnostics.js';
import type { createOutboxEventCache } from './outbox-event-cache.js';

type OutboxEventCache = ReturnType<typeof createOutboxEventCache>;
type PlannedSubscribe = NonNullable<StreamingOutboxRouter['subscribeWithPlan']>;
type Subscription = ReturnType<PlannedSubscribe>;
const MAX_DEDUP_IDS = 512;

interface PendingRead {
  closed: boolean;
  readonly identity: string | null;
  readonly finish: () => void;
  retire?: () => void;
  active?: Subscription;
}

interface OutboxReads {
  readonly router: StreamingOutboxRouter;
  readonly cache: OutboxEventCache;
  readonly getIdentity: () => string | null;
  readonly sourceOf: (event: NostrEvent) => string | undefined;
  readonly identityChanges$: Observable<string | null> | undefined;
}

function stop(read: PendingRead): void {
  read.closed = true;
  const active = read.active;
  delete read.active;
  active?.close();
}

function track(read: PendingRead, active: Subscription): void {
  if (read.closed) active.close();
  else read.active = active;
}

function replayedSubscription(options: OutboxReads, pending: PendingRead, observation: ReturnType<OutboxEventCache['open']>, args: Parameters<PlannedSubscribe>, cached: RelayEventResult[]): Subscription | undefined {
  const [filters, plan, sink] = args;
  const seen = new Map<string, ReadonlySet<string>>();
  for (const result of cached) {
    seen.set(result.event.id, new Set(result.sidecar?.relayHints));
    sink.event(result);
    if (pending.closed) return undefined;
    if (options.getIdentity() !== pending.identity) {
      pending.retire?.();
      return undefined;
    }
  }

  return options.router.subscribeWithPlan!(filters, plan, {
    ...sink,
    event(result) {
      if (pending.closed) return;
      if (options.getIdentity() !== pending.identity) return pending.retire?.();
      observation?.observe(result, options.sourceOf(result.event));
      if (!observation) {
        sink.event(result);
        return;
      }
      const oldHints = seen.get(result.event.id);
      if (!oldHints) {
        if (seen.size < MAX_DEDUP_IDS) seen.set(result.event.id, new Set(result.sidecar?.relayHints?.map((hint) => hint.replace(/\/$/, ''))));
        sink.event(result);
        return;
      }
      const additional = result.sidecar?.relayHints?.filter((hint) => !oldHints.has(hint.replace(/\/$/, '')));
      if (!additional?.length) return;
      const relayHints = new Set([...oldHints, ...additional.map((hint) => hint.replace(/\/$/, ''))]);
      seen.set(result.event.id, relayHints);
      sink.event(createRelayEventResult(result.event, { ...result.sidecar, relayHints: [...relayHints] }));
    },
  });
}

function subscriptionRouter(options: OutboxReads, pending: PendingRead): StreamingOutboxRouter {
  const { router, cache } = options;
  let authors: readonly string[] | undefined;
  // Planning is per request. Author hints guide routing; don't replay anything beyond them.
  return {
    ...router,
    subscribe(filters, readOptions, sink) {
      pending.retire = () => sink.closed('policy denied');
      const active = router.subscribe(filters, readOptions, {
        closed(reason) {
          if (!pending.closed) sink.closed(reason);
        },
        event(result) {
          if (pending.closed) return;
          if (options.getIdentity() !== pending.identity) return pending.retire?.();
          sink.event(result);
        },
      });
      track(pending, active);
      return { close: () => stop(pending) };
    },
    planRead(filters, readOptions) {
      authors = readOptions?.authors;
      return router.planRead!(filters, readOptions);
    },
    subscribeWithPlan(filters, plan, sink) {
      pending.retire = () => sink.closed('policy denied');
      const isCurrent = () => !pending.closed && options.getIdentity() === pending.identity;
      const observation = pending.identity && isCurrent() ? cache.open(filters, plan, authors, pending.identity) : undefined;
      const cached = observation?.replay(isCurrent) ?? [];
      const start = (results: RelayEventResult[]) => {
        if (pending.closed) return;
        if (!isCurrent()) return sink.closed('policy denied');
        const active = replayedSubscription(options, pending, observation, [filters, plan, sink], results);
        if (active) track(pending, active);
      };
      if (Array.isArray(cached)) start(cached);
      else void cached.then(start).catch(() => {
        if (!pending.closed) sink.closed('policy denied');
      });
      return { close: () => stop(pending) };
    },
  };
}

function newestFirst(a: RelayEventResult, b: RelayEventResult): number {
  return b.event.created_at - a.event.created_at || a.event.id.localeCompare(b.event.id);
}

function queryRouter(options: OutboxReads): StreamingOutboxRouter {
  const { router, cache, getIdentity } = options;
  const identity = getIdentity();
  return {
    ...router,
    async queryWithPlan(filters, readOptions, plan, signal) {
      const live = await router.queryWithPlan!(filters, readOptions, plan, signal);
      const isCurrent = () => !signal?.aborted && getIdentity() === identity;
      if (!identity || !isCurrent() || live.error === 'policy denied') return live;
      const observation = cache.open(filters, plan, readOptions?.authors, identity);
      if (!observation?.canMergeQuery) return live;
      const cached = await observation.replay(isCurrent);
      if (!isCurrent()) return live;
      const merged = new Map(live.events.map((result) => [result.event.id, result]));
      for (const result of cached) {
        // The installed kehto planned query puts the whole plan in each sidecar, not the actual source.
        const current = merged.get(result.event.id);
        merged.set(result.event.id, current ? createRelayEventResult(current.event, { ...current.sidecar, ...result.sidecar }) : result);
      }
      const events = [...merged.values()];
      if (readOptions?.limit !== undefined || filters.some((filter) => filter.limit !== undefined)) events.sort(newestFirst);
      return { ...live, events: observation.limitQuery(events).slice(0, readOptions?.limit) };
    },
  };
}

/** kehto only registers the subscription once authorization finishes. Track the pending close too. */
export function createCachedOutboxService(options: OutboxReads): ServiceHandler {
  const pending = new Map<string, Map<string, PendingRead>>();
  let dispatching: PendingRead | undefined;
  let identitySubscription: RxSubscription | undefined;
  function forget(windowId: string): void {
    pending.get(windowId)?.forEach(stop);
    pending.delete(windowId);
  }

  const service = createInspectedOutboxService({
    router: options.router,
    getReadRouter: () => dispatching ? subscriptionRouter(options, dispatching) : options.router,
    getQueryRouter: () => queryRouter(options),
  });
  return {
    ...service,
    onRegistered(context) {
      service.onRegistered?.(context);
      identitySubscription?.unsubscribe();
      identitySubscription = options.identityChanges$?.subscribe((identity) => {
        const reads = [...pending.values()].flatMap((window) => [...window.values()]);
        for (const read of reads) {
          if (read.closed || read.identity === identity) continue;
          (read.retire ?? read.finish)();
        }
      });
    },
    handleMessage(windowId, message, send) {
      const subId = 'subId' in message ? message.subId : undefined;
      if ((message.type !== 'outbox.subscribe' && message.type !== 'outbox.close') || typeof subId !== 'string' || !subId) {
        service.handleMessage(windowId, message, send);
        return;
      }
      const reads = pending.get(windowId) ?? new Map<string, PendingRead>();
      const old = reads.get(subId);
      if (old) stop(old);
      reads.delete(subId);
      if (message.type === 'outbox.close') {
        if (reads.size === 0) pending.delete(windowId);
        service.handleMessage(windowId, message, send);
        return;
      }
      const deliver = (response: Parameters<typeof send>[0]) => {
        if (read.closed) return;
        if (response.type === 'outbox.closed') {
          stop(read);
          reads.delete(subId);
          if (reads.size === 0) pending.delete(windowId);
        }
        send(response);
      };
      const read: PendingRead = {
        closed: false,
        identity: options.getIdentity(),
        finish() {
          const response = { type: 'outbox.closed', subId, reason: 'policy denied' };
          deliver(response);
        },
      };
      reads.set(subId, read);
      pending.set(windowId, reads);
      dispatching = read;
      try {
        service.handleMessage(windowId, message, deliver);
      } finally {
        dispatching = undefined;
      }
    },
    onWindowDestroyed(windowId) {
      forget(windowId);
      service.onWindowDestroyed?.(windowId);
    },
    onCapabilityRevoked(windowId, capability) {
      if (capability === null || capability === 'outbox:read') forget(windowId);
      service.onCapabilityRevoked?.(windowId, capability);
    },
    onPermissionRevoked(windowId) {
      forget(windowId);
      service.onPermissionRevoked?.(windowId);
    },
    onUnregistered() {
      identitySubscription?.unsubscribe();
      identitySubscription = undefined;
      for (const windowId of pending.keys()) forget(windowId);
      options.cache.close();
      service.onUnregistered?.();
    },
  };
}
