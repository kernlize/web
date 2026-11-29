import type { NostrEvent, NostrFilter } from '@napplet/core';
import type { Observable } from 'rxjs';

/** The kind NIP-5C scrolls are published as. */
export type ScrollKind = 1227;

/** A parameter type NIP-5C defines. */
export type ScrollParamType = 'public_key' | 'event' | 'string' | 'number' | 'timestamp' | 'relay';

/** One `param` tag of a scroll. */
export interface ScrollParam {
  readonly name: string;
  readonly description: string;
  readonly type: ScrollParamType;
  readonly required: boolean;
  /** For `event` params: the kinds the scroll accepts, when it says. */
  readonly kinds?: readonly number[];
}

/** A value for one parameter: hex for a key, an event, text, or a number. */
export type ScrollParamValue = string | number | NostrEvent;

/** A scroll the shell can run, parsed and checked. */
export interface ScrollDescriptor {
  /** The kind 1227 event id, or `built-in:<name>` for one that ships with kernl. */
  readonly id: string;
  readonly pubkey: string;
  readonly name: string;
  readonly description?: string;
  readonly icon?: string;
  readonly params: readonly ScrollParam[];
  /** Bytes of the decoded wasm. */
  readonly size: number;
  /** sha256 of the decoded wasm, hex. */
  readonly sha256: string;
  readonly bytes: Uint8Array;
  readonly builtIn: boolean;
  /** Relays it was seen on, for a pointer to it. */
  readonly relays: readonly string[];
  readonly createdAt: number;
}

/** What a running scroll may use; a scroll past any of these is stopped. */
export interface ScrollLimits {
  /** Longest one call into the scroll may take, in ms. Enforced by an engine that can stop it. */
  readonly callMs: number;
  /** Longest a whole run may take, in ms. */
  readonly runMs: number;
  /** Largest linear memory, in bytes. */
  readonly memoryBytes: number;
  readonly subscriptions: number;
  readonly handles: number;
  /** Events delivered to one subscription before it is ended. */
  readonly eventsPerSubscription: number;
  /** Relays one request may name itself. */
  readonly relaysPerRequest: number;
}

/** A request a scroll sent: the filter it built and the relays it named, if any. */
export interface ScrollRequest {
  readonly sub: number;
  /** 1 for requests made during `run`, then one more for each callback that subscribed. */
  readonly step: number;
  readonly filter: NostrFilter;
  readonly relays: readonly string[];
}

/** The state of a run as it goes. */
export interface ScrollRun {
  readonly state: 'running' | 'done' | 'failed';
  /** Events the scroll displayed, in order. */
  readonly displayed: readonly NostrEvent[];
  readonly requests: readonly ScrollRequest[];
  readonly logs: readonly string[];
  /** Events delivered to the scroll. */
  readonly received: number;
  /** A prefixed reason when `state` is `failed`. */
  readonly reason?: string;
}

/** Answers a scroll's request: events, completing at the end of stored events. */
export type ScrollRequester = (request: ScrollRequest) => Observable<NostrEvent>;

/** Messages the main thread sends the side running the scroll. */
export type ToScroll =
  | { readonly type: 'start'; readonly bytes: Uint8Array; readonly params: readonly ScrollParam[]; readonly values: Readonly<Record<string, ScrollParamValue>>; readonly limits: ScrollLimits }
  | { readonly type: 'event'; readonly sub: number; readonly event: NostrEvent }
  | { readonly type: 'eose'; readonly sub: number };

/** Messages the side running the scroll sends back. */
export type FromScroll =
  | { readonly type: 'busy' }
  | { readonly type: 'idle' }
  | { readonly type: 'subscribe'; readonly request: ScrollRequest }
  | { readonly type: 'close'; readonly sub: number }
  | { readonly type: 'display'; readonly id: string }
  | { readonly type: 'log'; readonly text: string }
  | { readonly type: 'done' }
  | { readonly type: 'failed'; readonly reason: string };

/** Where a scroll runs: a channel to it, and a way to stop it outright. */
export interface ScrollEngine {
  post(message: ToScroll): void;
  onMessage(listener: (message: FromScroll) => void): void;
  /** Stop the scroll at once. True when the engine can interrupt a call that never returns. */
  terminate(): void;
  readonly canInterrupt: boolean;
}

/** Options for running a scroll through `kernl.scrolls.run`. */
export interface RunOptions {
  readonly dryRun?: boolean;
  /** The relays a request with no relays of its own goes to; the kernel's tier for its kinds by default. */
  readonly baseRelays?: (filter: NostrFilter) => readonly string[];
  readonly limits?: Partial<ScrollLimits>;
}

/** `kernl.scrolls`: find, look up and run scrolls, and choose which one serves each use. */
export interface ScrollsApi {
  readonly settings: import('./settings.js').ScrollSettings;
  readonly slots: import('./slots.js').ScrollSlots;
  /** The store scroll that ships with kernl. */
  builtIn(): ScrollDescriptor;
  /** The built-in, then every scroll on the scroll relays. */
  browse(): Observable<readonly ScrollDescriptor[]>;
  /** Look a scroll up by `nevent`, `note` or hex id. Rejects `invalid:scroll-address` or `unavailable:scroll-not-found`. */
  resolve(address: string): Promise<ScrollDescriptor>;
  /** The scroll a slot points at, looked up when it is not the built-in. */
  scrollFor(slot: string): Promise<ScrollDescriptor>;
  run(scroll: Pick<ScrollDescriptor, 'bytes' | 'params'>, values: Readonly<Record<string, ScrollParamValue>>, options?: RunOptions): Observable<ScrollRun>;
}
