import { createRelayEventResultWithHints, type RelayEventResult } from '@kehto/runtime';
import type { OutboxRelayPlan, StreamingOutboxRouter } from '@kehto/services';
import { isEvent, matchFilter, verifyEvent, type NostrEvent } from 'applesauce-core/helpers';
import { asFilters } from './applesauce/relay-hooks.js';
import type { OutboxCacheBacking, OutboxCacheRecord, StorageLike } from './types.js';

const STORAGE_KEY = 'kernl:outbox-public-events:v1';
const PUBLIC_KINDS = new Set([0, 1, 3, 31971, 31969, 31108, 1111]);
const PUBLIC_RELAYS = new Set(['wss://nos.lol', 'wss://relay.routstr.com', 'wss://relay.redsh1ft.com']);
const MAX_RECORDS = 256;
const MAX_STORAGE_CHARS = 256_000;
const MAX_EVENT_CHARS = 16_000;
const MAX_FILTERS = 32;
const MAX_FILTER_KEYS = 32;
const MAX_FILTER_VALUES = 256;
const MAX_REPLAY = 128;
const CACHE_READ_MS = 250;

type PlannedSubscribe = NonNullable<StreamingOutboxRouter['subscribeWithPlan']>;
type Filters = Parameters<PlannedSubscribe>[0];

interface Observation {
  readonly identity: string;
  readonly relay: string;
  readonly observed: number;
  readonly event: NostrEvent;
}

function publicRelay(url: string): string | undefined {
  const normalized = url.endsWith('/') ? url.slice(0, -1) : url;
  return PUBLIC_RELAYS.has(normalized) ? normalized : undefined;
}

function livePredicate(filter: Filters[number]): Filters[number] | undefined {
  if (supportedFilter(filter)) return filter;
  // Search is evaluated by the relay. Unknown extensions or unbounded local predicates cannot vouch for admission.
  const { search, ...local } = filter as Filters[number] & { search?: unknown };
  return typeof search === 'string' && supportedFilter(local) ? local : undefined;
}

function plannedRelays(plan: OutboxRelayPlan): Set<string> {
  return new Set(plan.relays.map(publicRelay).filter((url): url is string => url !== undefined));
}

function supportedFilter(filter: Filters[number]): boolean {
  const entries = Object.entries(filter);
  return entries.length <= MAX_FILTER_KEYS && entries.every(([key, value]) => {
    if (key === 'since' || key === 'until' || key === 'limit') return Number.isSafeInteger(value) && value >= 0;
    if (key === 'kinds') return Array.isArray(value) && value.length <= MAX_FILTER_VALUES && value.every(Number.isSafeInteger);
    if (key !== 'ids' && key !== 'authors' && !/^#[a-zA-Z]$/.test(key)) return false;
    return Array.isArray(value) && value.length > 0 && value.length <= MAX_FILTER_VALUES && value.every((part) => typeof part === 'string');
  });
}

function isObservation(value: unknown): value is Observation {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<Observation>;
  if (typeof row.identity !== 'string' || !row.identity || typeof row.relay !== 'string' || !publicRelay(row.relay)) return false;
  if (typeof row.observed !== 'number' || !Number.isSafeInteger(row.observed)) return false;
  return isEvent(row.event) && PUBLIC_KINDS.has(row.event.kind) && verifyEvent(row.event);
}

function readStorage(storage: StorageLike): Observation[] {
  try {
    const value = storage.getItem(STORAGE_KEY);
    if (!value || value.length > MAX_STORAGE_CHARS) return [];
    const rows: unknown = JSON.parse(value);
    return Array.isArray(rows) && rows.length <= MAX_RECORDS ? rows.filter(isObservation).map((row) => ({ identity: row.identity, relay: publicRelay(row.relay)!, observed: row.observed, event: signedFields(row.event) })) : [];
  } catch {
    return [];
  }
}

function matchesEvent(filter: ReturnType<typeof asFilters>[number], event: NostrEvent): boolean {
  // Applesauce's standard matcher treats until=0 as absent.
  return (filter.until !== 0 || event.created_at <= 0) && matchFilter(filter, event);
}

function signedFields({ id, kind, pubkey, created_at, content, tags, sig }: NostrEvent): NostrEvent {
  return { id, kind, pubkey, created_at, content, tags, sig };
}

function compareEvents(a: Observation, b: Observation): number {
  return b.event.created_at - a.event.created_at || a.event.id.localeCompare(b.event.id);
}

/** D-091: replay is bound to the identity and the approved source relay. */
export function createOutboxEventCache(storage?: StorageLike, backing?: OutboxCacheBacking) {
  let durable = backing;
  let rows: Observation[] | undefined;
  let flush: ReturnType<typeof setTimeout> | undefined;
  const load = () => (rows ??= storage ? readStorage(storage) : []);

  function persist(): void {
    if (flush === undefined) return;
    clearTimeout(flush);
    flush = undefined;
    try {
      const encoded = load().map((row) => JSON.stringify(row));
      let size = 2;
      const kept = encoded.filter((row) => (size += row.length + 1) <= MAX_STORAGE_CHARS);
      storage!.setItem(STORAGE_KEY, `[${kept.join(',')}]`);
    } catch {
      // Storage quotas and unavailable browser storage cannot break a relay read.
    }
  }

  function close(): void {
    persist();
    durable = undefined;
    backing?.close();
  }

  async function read(replay: (isCurrent: () => boolean) => Promise<RelayEventResult[]>, isCurrent: () => boolean, fallback: () => RelayEventResult[]): Promise<RelayEventResult[]> {
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<RelayEventResult[]>((resolve) => {
      timer = setTimeout(() => resolve(fallback()), CACHE_READ_MS);
    });
    try {
      return await Promise.race([deadline, replay(() => !finished && isCurrent())]);
    } finally {
      finished = true;
      clearTimeout(timer);
    }
  }

  function open(filters: Filters, plan: OutboxRelayPlan, authors: readonly string[] | undefined, identity: string) {
    const relays = plannedRelays(plan);
    if (relays.size === 0 || filters.length > MAX_FILTERS || (authors?.length ?? 0) > MAX_FILTER_VALUES) return undefined;
    const publicFilters = filters.filter((filter) => Array.isArray(filter.kinds) && filter.kinds.some((kind) => PUBLIC_KINDS.has(kind)));
    if (publicFilters.length === 0) return undefined;
    const predicates = asFilters(publicFilters.flatMap((filter) => livePredicate(filter) ?? []));
    const understood = filters.filter(supportedFilter);
    const supported = asFilters(publicFilters.filter((filter) => understood.includes(filter)));
    const limited = filters.some((filter) => filter.limit !== undefined);
    const matchesAuthor = (event: NostrEvent) => !authors || authors.includes(event.pubkey);

    async function replayFrom(backing: OutboxCacheBacking, isCurrent: () => boolean): Promise<RelayEventResult[]> {
      const matched = supported.map((filter) => ({ filter, limit: Math.min(filter.limit ?? MAX_REPLAY, MAX_REPLAY), events: [] as RelayEventResult[] }));
      if (matched.every(({ limit }) => limit === 0)) return [];
      await backing.visit((record: OutboxCacheRecord) => {
        if (!isCurrent()) return false;
        const event = record?.event;
        if (record?.identity !== identity || !isEvent(event) || !PUBLIC_KINDS.has(event.kind) || !matchesAuthor(event) || !Array.isArray(record.relays)) return true;
        const hints = [...new Set(record.relays.filter((relay) => relays.has(relay)))];
        if (hints.length === 0) return true;
        const accepting = matched.filter(({ filter, limit, events }) => events.length < limit && matchesEvent(filter, event));
        if (accepting.length === 0) return true;
        const signed = signedFields(event);
        if (!verifyEvent(signed)) return true;
        const result = createRelayEventResultWithHints(signedFields(signed), hints);
        for (const { events } of accepting) events.push(result);
        return matched.some(({ events, limit }) => events.length < limit);
      });
      const results = new Map<string, RelayEventResult>();
      for (const { events } of matched) {
        for (const result of events) {
          results.set(result.event.id, result);
          if (results.size === MAX_REPLAY) return [...results.values()];
        }
      }
      return [...results.values()];
    }

    function replayMemory(): RelayEventResult[] {
      const events = load().filter((row) => row.identity === identity && relays.has(row.relay) && matchesAuthor(row.event)).sort(compareEvents);
      const results = new Map<string, RelayEventResult>();
      for (const filter of supported) {
        const ids = new Set<string>();
        for (const row of events) {
          if (!matchesEvent(filter, row.event) || (!ids.has(row.event.id) && ids.size >= (filter.limit ?? MAX_REPLAY))) continue;
          const existing = results.get(row.event.id);
          if (!existing && results.size >= MAX_REPLAY) continue;
          ids.add(row.event.id);
          const hints = new Set([...(existing?.sidecar?.relayHints ?? []), row.relay]);
          results.set(row.event.id, createRelayEventResultWithHints(row.event, [...hints]));
        }
      }
      return [...results.values()];
    }

    function remember(event: NostrEvent, relay: string): void {
      const row = { identity, relay, observed: Date.now(), event };
      rows = [row, ...load().filter((old) => old.identity !== identity || old.relay !== relay || old.event.id !== event.id)].slice(0, MAX_RECORDS);
      if (storage) flush ??= setTimeout(persist, 50);
    }

    return {
      // A relay-only extension (e.g. search) cannot be evaluated when allocating per-filter limits.
      canMergeQuery: understood.length === filters.length || !limited,
      limitQuery(events: RelayEventResult[]): RelayEventResult[] {
        if (!limited) return events;
        const selected = new Set<string>();
        for (const filter of asFilters(understood)) {
          const matches = events.filter(({ event }) => matchesEvent(filter, event));
          for (const match of matches.slice(0, filter.limit)) selected.add(match.event.id);
        }
        return events.filter(({ event }) => selected.has(event.id));
      },
      replay(isCurrent = () => true): RelayEventResult[] | Promise<RelayEventResult[]> {
        const active = durable;
        if (!active) return replayMemory();
        return read((current) => replayFrom(active, current), isCurrent, replayMemory).catch(() => {
          durable = undefined;
          return replayMemory();
        });
      },
      observe(result: RelayEventResult, source: string | undefined): void {
        const event = signedFields(result.event);
        const [url, ...extra] = result.sidecar?.relayHints ?? [];
        const relay = url && publicRelay(url);
        if (!relay || extra.length !== 0 || !relays.has(relay) || !PUBLIC_KINDS.has(event.kind)) return;
        if (!source || publicRelay(source) !== relay || !matchesAuthor(event)) return;
        if (!predicates.some((filter) => filter.kinds!.includes(event.kind) && matchesEvent(filter, event))) return;
        if (JSON.stringify(event).length > MAX_EVENT_CHARS || !verifyEvent(event)) return;
        if (!durable) remember(signedFields(event), relay);
        else void durable.observe(signedFields(event), relay, identity).catch(() => {
          durable = undefined;
          remember(signedFields(event), relay);
        });
      },
    };
  }

  return { open, persist, close };
}
