import { createRelayEventResult, type RelayEventResult } from '@kehto/runtime';
import type { StreamingOutboxRouter } from '@kehto/services';
import { isEphemeralKind, isEvent, matchFilter, verifyEvent, type NostrEvent } from 'applesauce-core/helpers';
import { asFilters } from './applesauce/relay-hooks.js';
import type { OutboxCacheBacking, OutboxCacheRecord, StorageLike } from './types.js';

const STORAGE_KEY = 'kernl:outbox-events:v3';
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
  readonly observed: number;
  readonly event: NostrEvent;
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
  if (typeof row.observed !== 'number' || !Number.isSafeInteger(row.observed)) return false;
  return isEvent(row.event) && !isEphemeralKind(row.event.kind) && verifyEvent(row.event);
}

function readStorage(storage: StorageLike): Observation[] {
  try {
    const value = storage.getItem(STORAGE_KEY);
    if (!value || value.length > MAX_STORAGE_CHARS) return [];
    const rows: unknown = JSON.parse(value);
    return Array.isArray(rows) && rows.length <= MAX_RECORDS ? rows.filter(isObservation).map((row) => ({ observed: row.observed, event: signedFields(row.event) })) : [];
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

/** Only approved Outbox reads reach this shared cache (D-087). */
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

  function remember(event: NostrEvent): void {
    const row = { observed: Date.now(), event };
    rows = [row, ...load().filter((old) => old.event.id !== event.id)].slice(0, MAX_RECORDS);
    if (storage) flush ??= setTimeout(persist, 50);
  }

  function observe(event: NostrEvent): void {
    if (isEphemeralKind(event.kind)) return;
    const signed = signedFields(event);
    if (JSON.stringify(signed).length > MAX_EVENT_CHARS || !verifyEvent(signed)) return;
    const record = signedFields(signed);
    if (!durable) remember(record);
    else void durable.observe(record).catch(() => {
      durable = undefined;
      remember(record);
    });
  }

  function open(filters: Filters, authors: readonly string[] | undefined) {
    if (filters.length > MAX_FILTERS || (authors?.length ?? 0) > MAX_FILTER_VALUES) return undefined;
    const supported = asFilters(filters.filter(supportedFilter));
    if (supported.length === 0) return undefined;
    const limited = filters.some((filter) => filter.limit !== undefined);
    const matchesAuthor = (event: NostrEvent) => !authors || authors.includes(event.pubkey);

    async function replayFrom(backing: OutboxCacheBacking, isCurrent: () => boolean): Promise<RelayEventResult[]> {
      const matched = supported.map((filter) => ({ filter, limit: Math.min(filter.limit ?? MAX_REPLAY, MAX_REPLAY), events: [] as RelayEventResult[] }));
      if (matched.every(({ limit }) => limit === 0)) return [];
      await backing.visit((record: OutboxCacheRecord) => {
        if (!isCurrent()) return false;
        const event = record?.event;
        if (!isEvent(event) || isEphemeralKind(event.kind) || !matchesAuthor(event)) return true;
        const accepting = matched.filter(({ filter, limit, events }) => events.length < limit && matchesEvent(filter, event));
        if (accepting.length === 0) return true;
        const signed = signedFields(event);
        if (!verifyEvent(signed)) return true;
        const result = createRelayEventResult(signedFields(signed));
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
      const events = load().filter((row) => matchesAuthor(row.event)).sort(compareEvents);
      const results = new Map<string, RelayEventResult>();
      for (const filter of supported) {
        let matched = 0;
        for (const { event } of events) {
          if (matched >= (filter.limit ?? MAX_REPLAY) || results.size >= MAX_REPLAY) break;
          if (!matchesEvent(filter, event)) continue;
          matched += 1;
          results.set(event.id, createRelayEventResult(event));
        }
      }
      return [...results.values()];
    }

    return {
      // A relay-only extension (e.g. search) cannot be evaluated when allocating per-filter limits.
      canMergeQuery: supported.length === filters.length || !limited,
      limitQuery(events: RelayEventResult[]): RelayEventResult[] {
        if (!limited) return events;
        const selected = new Set<string>();
        for (const filter of supported) {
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
    };
  }

  return { open, observe, persist, close };
}
