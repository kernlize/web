import { bytesToHex, hexToBytes } from 'applesauce-core/helpers';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import { encodeParams } from './params.js';
import type { FromScroll, ScrollLimits, ToScroll } from './types.js';

/** One end of a message channel: what {@link serveScroll} talks over. */
export interface ScrollPort {
  post(message: FromScroll): void;
  onMessage(listener: (message: ToScroll) => void): void;
}

interface Draft {
  readonly kind: 'req';
  readonly ids: Set<string>;
  readonly authors: Set<string>;
  readonly kinds: Set<number>;
  readonly tags: Map<string, Set<string>>;
  readonly relays: Set<string>;
  limit?: number;
  since?: number;
  until?: number;
  search?: string;
}

type Handle = Draft | { readonly kind: 'sub'; delivered: number } | { readonly kind: 'event'; readonly event: NostrEvent };

interface Exports {
  readonly memory: WebAssembly.Memory;
  alloc(size: number): number;
  run(params: number): void;
  on_event?(sub: number, event: number, eosed: number): void;
  on_eose?(sub: number): void;
  _initialize?(): void;
}

const HEX = /^[0-9a-f]{64}$/;
const TAG_LETTER = /^[a-zA-Z]$/;
const RELAY_URL = /^wss?:\/\/[^\s/]+(\/\S*)?$/;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

function filterOf(draft: Draft): NostrFilter {
  const filter: Record<string, unknown> = {};
  if (draft.ids.size) filter.ids = [...draft.ids];
  if (draft.authors.size) filter.authors = [...draft.authors];
  if (draft.kinds.size) filter.kinds = [...draft.kinds];
  for (const [letter, values] of draft.tags) filter[`#${letter}`] = [...values];
  if (draft.limit !== undefined) filter.limit = draft.limit;
  if (draft.since !== undefined) filter.since = draft.since;
  if (draft.until !== undefined) filter.until = draft.until;
  if (draft.search !== undefined) filter.search = draft.search;
  return filter as NostrFilter;
}

function isExports(value: WebAssembly.Exports): value is WebAssembly.Exports & Exports {
  return value.memory instanceof WebAssembly.Memory && typeof value.alloc === 'function' && typeof value.run === 'function';
}

class ScrollHost {
  private readonly handles = new Map<number, Handle>();
  private readonly open = new Set<number>();
  private nextHandle = 1;
  private exports?: Exports;
  private step = 1;
  private stepTaken = false;
  private stopped = false;

  constructor(
    private readonly port: ScrollPort,
    private readonly limits: ScrollLimits,
  ) {}

  async start(bytes: Uint8Array, encode: (register: (event: NostrEvent) => number) => Uint8Array): Promise<void> {
    let instance: WebAssembly.Instance;
    try {
      instance = (await WebAssembly.instantiate(await WebAssembly.compile(bytes as BufferSource), { nostr: this.imports() })) as WebAssembly.Instance;
    } catch {
      return this.fail('invalid:scroll-not-wasm');
    }
    if (!isExports(instance.exports)) return this.fail('invalid:scroll-no-run');
    const exports = instance.exports;
    this.exports = exports;
    this.call(() => {
      exports._initialize?.();
      const params = encode((event) => this.add({ kind: 'event', event }));
      exports.run(this.write(params, false));
    });
  }

  receive(message: ToScroll): void {
    if (this.stopped || !this.exports || message.type === 'start') return;
    const exports = this.exports;
    const sub = this.handles.get(message.sub);
    if (sub?.kind !== 'sub') return;
    if (message.type === 'eose') {
      this.endSub(message.sub);
      return;
    }
    if (++sub.delivered > this.limits.eventsPerSubscription) {
      this.port.post({ type: 'close', sub: message.sub });
      this.endSub(message.sub);
      return;
    }
    const event = message.event;
    this.call(() => exports.on_event?.(message.sub, this.add({ kind: 'event', event }), 0));
  }

  private endSub(sub: number): void {
    const exports = this.exports as Exports;
    this.call(() => exports.on_eose?.(sub));
    // kernl answers a scroll's request with stored events and ends it at EOSE, so every subscription closes here.
    this.release(sub);
    this.settle();
  }

  private call(body: () => void): void {
    if (this.stopped) return;
    this.port.post({ type: 'busy' });
    this.stepTaken = false;
    try {
      body();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      return this.fail(/^(invalid|unavailable|denied):/.test(message) ? message : 'unavailable:scroll-trap');
    }
    this.port.post({ type: 'idle' });
    if (this.stepTaken) this.step++;
    if ((this.exports as Exports).memory.buffer.byteLength > this.limits.memoryBytes) return this.fail('unavailable:scroll-memory');
    this.settle();
  }

  private settle(): void {
    if (!this.stopped && this.open.size === 0) {
      this.stopped = true;
      this.port.post({ type: 'done' });
    }
  }

  private fail(reason: string): void {
    if (this.stopped) return;
    this.stopped = true;
    this.port.post({ type: 'failed', reason });
  }

  private add(handle: Handle): number {
    if (this.handles.size >= this.limits.handles) throw new Error('unavailable:scroll-handles');
    const id = this.nextHandle++;
    this.handles.set(id, handle);
    return id;
  }

  private release(id: number): void {
    this.handles.delete(id);
    this.open.delete(id);
  }

  private bytes(ptr: number, len: number): Uint8Array {
    const memory = (this.exports as Exports).memory;
    if (ptr < 0 || len < 0 || ptr + len > memory.buffer.byteLength) throw new Error('invalid:scroll-pointer');
    return new Uint8Array(memory.buffer, ptr, len).slice();
  }

  private text(ptr: number, len: number): string {
    return decoder.decode(this.bytes(ptr, len));
  }

  private hex(ptr: number): string {
    const value = this.text(ptr, 64).toLowerCase();
    if (!HEX.test(value)) throw new Error('invalid:scroll-hex');
    return value;
  }

  private write(bytes: Uint8Array, prefixed: boolean): number {
    const exports = this.exports as Exports;
    const size = bytes.length + (prefixed ? 4 : 0);
    const ptr = exports.alloc(size);
    const view = new DataView(exports.memory.buffer);
    if (prefixed) view.setUint32(ptr, bytes.length, true);
    new Uint8Array(exports.memory.buffer).set(bytes, ptr + (prefixed ? 4 : 0));
    return ptr;
  }

  private writeText(value: string | undefined): number {
    return value === undefined ? 0 : this.write(encoder.encode(value), true);
  }

  private writeBin32(hex: string | undefined): number {
    return hex && HEX.test(hex) ? this.write(hexToBytes(hex), false) : 0;
  }

  private draft(id: number): Draft {
    const handle = this.handles.get(id);
    if (handle?.kind !== 'req') throw new Error('invalid:scroll-handle');
    return handle;
  }

  private event(id: number): NostrEvent {
    const handle = this.handles.get(id);
    if (handle?.kind !== 'event') throw new Error('invalid:scroll-handle');
    return handle.event;
  }

  private addTag(req: number, tag: number, value: string): void {
    const letter = String.fromCharCode(tag);
    if (!TAG_LETTER.test(letter)) throw new Error('invalid:scroll-tag');
    const draft = this.draft(req);
    const values = draft.tags.get(letter) ?? new Set<string>();
    values.add(value);
    draft.tags.set(letter, values);
  }

  private subscribe(req: number): number {
    const draft = this.draft(req);
    if (typeof (this.exports as Exports).on_event !== 'function') throw new Error('invalid:scroll-no-on-event');
    if (this.open.size >= this.limits.subscriptions) throw new Error('unavailable:scroll-subscriptions');
    this.handles.delete(req);
    const sub = this.add({ kind: 'sub', delivered: 0 });
    this.open.add(sub);
    this.stepTaken = true;
    this.port.post({ type: 'subscribe', request: { sub, step: this.step, filter: filterOf(draft), relays: [...draft.relays] } });
    return sub;
  }

  private tagItem(event: number, tag: number, item: number): string | undefined {
    return this.event(event).tags[tag]?.[item];
  }

  private tagByName(event: number, namePtr: number, nameLen: number, item: number): string | undefined {
    const name = this.text(namePtr, nameLen);
    return this.event(event).tags.find((tag) => tag[0] === name)?.[item];
  }

  private drop(id: number): void {
    const handle = this.handles.get(id);
    if (handle?.kind === 'sub') this.port.post({ type: 'close', sub: id });
    this.release(id);
  }

  private imports(): Record<string, (...args: number[]) => number | void> {
    return {
      req_new: () => this.add({ kind: 'req', ids: new Set(), authors: new Set(), kinds: new Set(), tags: new Map(), relays: new Set() }),
      req_add_author: (req, ptr) => void this.draft(req).authors.add(bytesToHex(this.bytes(ptr, 32))),
      req_add_author_hex: (req, ptr) => void this.draft(req).authors.add(this.hex(ptr)),
      req_add_id: (req, ptr) => void this.draft(req).ids.add(bytesToHex(this.bytes(ptr, 32))),
      req_add_id_hex: (req, ptr) => void this.draft(req).ids.add(this.hex(ptr)),
      req_add_kind: (req, kind) => void this.draft(req).kinds.add(kind >>> 0),
      req_add_tag: (req, tag, ptr, len) => this.addTag(req, tag, this.text(ptr, len)),
      req_add_tag_bin32: (req, tag, ptr) => this.addTag(req, tag, bytesToHex(this.bytes(ptr, 32))),
      req_set_limit: (req, limit) => void (this.draft(req).limit = limit >>> 0),
      req_set_since: (req, at) => void (this.draft(req).since = at >>> 0),
      req_set_until: (req, at) => void (this.draft(req).until = at >>> 0),
      req_set_search: (req, ptr, len) => void (this.draft(req).search = this.text(ptr, len)),
      req_add_relay: (req, ptr, len) => {
        const draft = this.draft(req);
        const url = this.text(ptr, len);
        // Only relay addresses; anything else a scroll names is dropped, not dialled.
        if (RELAY_URL.test(url) && draft.relays.size < this.limits.relaysPerRequest) draft.relays.add(url);
      },
      // kernl ends every request at EOSE, so the mark changes nothing; it is accepted as the spec defines it.
      req_close_on_eose: (req) => void this.draft(req),
      subscribe: (req) => this.subscribe(req),
      event_get_id: (event) => this.writeBin32(this.event(event).id),
      // Hex ids and pubkeys are 64 bare characters, the String Convention's stated exception: no length prefix.
      event_get_id_hex: (event) => this.write(encoder.encode(this.event(event).id), false),
      event_get_pubkey: (event) => this.writeBin32(this.event(event).pubkey),
      event_get_pubkey_hex: (event) => this.write(encoder.encode(this.event(event).pubkey), false),
      event_get_kind: (event) => this.event(event).kind,
      event_get_created_at: (event) => this.event(event).created_at,
      event_get_content: (event) => this.writeText(this.event(event).content),
      event_get_tag_count: (event) => this.event(event).tags.length,
      event_get_tag_item_count: (event, tag) => this.event(event).tags[tag]?.length ?? 0,
      event_get_tag_item: (event, tag, item) => this.writeText(this.tagItem(event, tag, item)),
      event_get_tag_item_bin32: (event, tag, item) => this.writeBin32(this.tagItem(event, tag, item)),
      event_get_tag_item_by_name: (event, ptr, len, item) => this.writeText(this.tagByName(event, ptr, len, item)),
      event_get_tag_item_by_name_bin32: (event, ptr, len, item) => this.writeBin32(this.tagByName(event, ptr, len, item)),
      display: (event) => this.port.post({ type: 'display', id: this.event(event).id }),
      log: (ptr, len) => this.port.post({ type: 'log', text: this.text(ptr, Math.min(len, 1000)) }),
      drop: (id) => this.drop(id),
    };
  }
}

/**
 * Run scrolls on one side of a channel: a Worker's global scope in the browser, or an in-memory
 * channel where nothing can be interrupted. It answers a `start` message by instantiating the
 * wasm with the NIP-5C `nostr` imports, calls `_initialize` when the module has one (TinyGo's
 * reactor mode, which the spec does not mention), then `run`, and reports what the scroll asks for.
 *
 * @param port - The channel to the main thread.
 * @example
 * ```ts
 * // scroll-worker.ts
 * serveScroll({ post: (message) => self.postMessage(message), onMessage: (listener) => (self.onmessage = (event) => listener(event.data)) });
 * ```
 */
export function serveScroll(port: ScrollPort): void {
  let host: ScrollHost | undefined;
  port.onMessage((message) => {
    if (message.type !== 'start') return host?.receive(message);
    if (host) return;
    host = new ScrollHost(port, message.limits);
    void host.start(message.bytes, (register) => encodeParams(message.params, message.values, register));
  });
}
