import { lastValueFrom, NEVER, Observable, of } from 'rxjs';
import { describe, expect, test, vi } from 'vitest';
import wabtInit from 'wabt';
import type { NostrEvent } from '@napplet/core';
import { inlineScrollEngine } from './engines.js';
import { serveScroll } from './host.js';
import { DEFAULT_SCROLL_LIMITS, runScroll } from './session.js';
import type { FromScroll, ScrollLimits, ScrollParam, ScrollParamValue, ScrollRequester, ScrollRun, ToScroll } from './types.js';

const wabt = await wabtInit();

const SIGNATURES: Readonly<Record<string, string>> = {
  req_new: '(result i32)',
  req_add_author: '(param i32 i32)',
  req_add_author_hex: '(param i32 i32)',
  req_add_id: '(param i32 i32)',
  req_add_id_hex: '(param i32 i32)',
  req_add_kind: '(param i32 i32)',
  req_add_tag: '(param i32 i32 i32 i32)',
  req_add_tag_bin32: '(param i32 i32 i32)',
  req_set_limit: '(param i32 i32)',
  req_set_since: '(param i32 i32)',
  req_set_until: '(param i32 i32)',
  req_set_search: '(param i32 i32 i32)',
  req_add_relay: '(param i32 i32 i32)',
  req_close_on_eose: '(param i32)',
  subscribe: '(param i32) (result i32)',
  event_get_id: '(param i32) (result i32)',
  event_get_id_hex: '(param i32) (result i32)',
  event_get_pubkey: '(param i32) (result i32)',
  event_get_pubkey_hex: '(param i32) (result i32)',
  event_get_kind: '(param i32) (result i32)',
  event_get_created_at: '(param i32) (result i32)',
  event_get_content: '(param i32) (result i32)',
  event_get_tag_count: '(param i32) (result i32)',
  event_get_tag_item_count: '(param i32 i32) (result i32)',
  event_get_tag_item: '(param i32 i32 i32) (result i32)',
  event_get_tag_item_bin32: '(param i32 i32 i32) (result i32)',
  event_get_tag_item_by_name: '(param i32 i32 i32 i32) (result i32)',
  event_get_tag_item_by_name_bin32: '(param i32 i32 i32 i32) (result i32)',
  display: '(param i32)',
  log: '(param i32 i32)',
  drop: '(param i32)',
};

const IMPORTS = Object.entries(SIGNATURES)
  .map(([name, signature]) => `(import "nostr" "${name}" (func $${name} ${signature}))`)
  .join('\n');

// Memory at 0: a hex key, 64 bytes that are not hex, three relays, a word, tag names.
const DATA = `
  (data (i32.const 0) "${'a'.repeat(64)}")
  (data (i32.const 64) "${'z'.repeat(64)}")
  (data (i32.const 128) "wss://r1wss://r2wss://r3")
  (data (i32.const 160) "hello")
  (data (i32.const 176) "et")
  (data (i32.const 180) "writing")`;

interface Parts {
  readonly run?: string;
  readonly onEvent?: string;
  readonly onEose?: string;
  readonly extra?: string;
  readonly alloc?: boolean;
  readonly memory?: boolean;
}

/** A scroll written in WAT around a bump allocator, with every `nostr` import declared. */
function scrollWat(parts: Parts): Uint8Array {
  const source = `(module
    ${IMPORTS}
    (memory $mem 1)
    ${parts.memory === false ? '' : '(export "memory" (memory $mem))'}
    (global $heap (mut i32) (i32.const 8192))
    (func $alloc (param $n i32) (result i32) (local $p i32)
      (local.set $p (global.get $heap))
      (global.set $heap (i32.add (global.get $heap) (local.get $n)))
      (local.get $p))
    ${parts.alloc === false ? '' : '(export "alloc" (func $alloc))'}
    ${DATA}
    ${parts.run === undefined ? '' : `(func (export "run") (param $p i32) (local $r i32) (local $e i32) (local $s i32) (local $x i32) ${parts.run})`}
    ${parts.onEvent === undefined ? '' : `(func (export "on_event") (param $sub i32) (param $ev i32) (param $eosed i32) ${parts.onEvent})`}
    ${parts.onEose === undefined ? '' : `(func (export "on_eose") (param $sub i32) ${parts.onEose})`}
    ${parts.extra ?? ''}
  )`;
  const module = wabt.parseWat('scroll.wat', source, { exceptions: true });
  const { buffer } = module.toBinary({});
  module.destroy();
  return buffer;
}

const EVENT_PARAM: ScrollParam = { name: 'e', description: '', type: 'event', required: true };
const LOAD_EVENT = '(local.set $e (i32.load offset=1 align=1 (local.get $p)))';
const DISPLAY = '(call $display (local.get $ev))';
const SUBSCRIBE_NEW = '(local.set $r (call $req_new)) (call $req_add_kind (local.get $r) (i32.const 1)) (local.set $s (call $subscribe (local.get $r)))';

const event = (id: string, extra: Partial<NostrEvent> = {}): NostrEvent => ({ id, pubkey: 'c'.repeat(64), kind: 1, created_at: 1, tags: [], content: '', sig: '0'.repeat(128), ...extra });

function run(bytes: Uint8Array, options: { params?: ScrollParam[]; values?: Record<string, ScrollParamValue>; requester?: ScrollRequester; limits?: Partial<ScrollLimits> } = {}): Promise<ScrollRun> {
  return lastValueFrom(runScroll(() => inlineScrollEngine(), { bytes, params: options.params ?? [] }, options.values ?? {}, options.requester ?? (() => of()), { limits: options.limits ?? {} }));
}

const failure = async (bytes: Uint8Array, options: Parameters<typeof run>[1] = {}): Promise<string | undefined> => (await run(bytes, options)).reason;

describe('the scroll host', () => {
  test('answers every event getter from the event it was given', async () => {
    const target = event('b'.repeat(64), { kind: 7, created_at: 1234, content: 'hi', tags: [['e', 'd'.repeat(64), 'wss://x'], ['t', 'writing'], ['p', 'not-hex']] });
    const logText = (ptr: string) => `(local.set $x ${ptr}) (call $log (i32.add (local.get $x) (i32.const 4)) (i32.load (local.get $x)))`;
    const bytes = scrollWat({
      onEvent: DISPLAY,
      run: `${LOAD_EVENT}
        (local.set $r (call $req_new))
        (call $req_add_id (local.get $r) (call $event_get_id (local.get $e)))
        (call $req_add_id (local.get $r) (call $event_get_tag_item_by_name_bin32 (local.get $e) (i32.const 176) (i32.const 1) (i32.const 1)))
        (call $req_add_id_hex (local.get $r) (i32.const 0))
        (call $req_add_author (local.get $r) (call $event_get_pubkey (local.get $e)))
        (call $req_add_author (local.get $r) (i32.const 0))
        (call $req_add_author_hex (local.get $r) (i32.const 0))
        (call $req_add_kind (local.get $r) (call $event_get_kind (local.get $e)))
        (call $req_add_kind (local.get $r) (call $event_get_tag_item_count (local.get $e) (i32.const 0)))
        (call $req_add_kind (local.get $r) (call $event_get_tag_item_count (local.get $e) (i32.const 9)))
        (call $req_add_kind (local.get $r) (i32.add (i32.const 100) (call $event_get_tag_item_bin32 (local.get $e) (i32.const 2) (i32.const 1))))
        (call $req_add_kind (local.get $r) (i32.add (i32.const 200) (call $event_get_tag_item (local.get $e) (i32.const 9) (i32.const 0))))
        (call $req_add_kind (local.get $r) (i32.add (i32.const 300) (call $event_get_tag_item_by_name (local.get $e) (i32.const 64) (i32.const 2) (i32.const 1))))
        (call $req_add_kind (local.get $r) (i32.add (i32.const 400) (call $event_get_tag_item_by_name_bin32 (local.get $e) (i32.const 64) (i32.const 2) (i32.const 1))))
        (call $req_add_tag_bin32 (local.get $r) (i32.const 101) (call $event_get_tag_item_bin32 (local.get $e) (i32.const 0) (i32.const 1)))
        (call $req_add_tag (local.get $r) (i32.const 116) (i32.const 180) (i32.const 7))
        (call $req_add_tag (local.get $r) (i32.const 116) (i32.const 160) (i32.const 5))
        (call $req_set_limit (local.get $r) (call $event_get_tag_count (local.get $e)))
        (call $req_set_since (local.get $r) (i32.const 10))
        (call $req_set_until (local.get $r) (call $event_get_created_at (local.get $e)))
        (call $req_set_search (local.get $r) (i32.const 160) (i32.const 5))
        (call $req_close_on_eose (local.get $r))
        ${logText('(call $event_get_content (local.get $e))')}
        ${logText('(call $event_get_tag_item (local.get $e) (i32.const 0) (i32.const 2))')}
        ${logText('(call $event_get_tag_item_by_name (local.get $e) (i32.const 177) (i32.const 1) (i32.const 1))')}
        (call $drop (local.get $e))
        (drop (call $subscribe (local.get $r)))`,
    });
    const result = await run(bytes, { params: [EVENT_PARAM], values: { e: target } });
    expect(result.state).toBe('done');
    expect(result.logs).toEqual(['hi', 'wss://x', 'writing']);
    expect(result.requests).toEqual([
      {
        sub: 3,
        step: 1,
        relays: [],
        filter: {
          ids: ['b'.repeat(64), 'd'.repeat(64), 'a'.repeat(64)],
          authors: ['c'.repeat(64), '61'.repeat(32), 'a'.repeat(64)],
          kinds: [7, 3, 0, 100, 200, 300, 400],
          '#e': ['d'.repeat(64)],
          '#t': ['writing', 'hello'],
          limit: 3,
          since: 10,
          until: 1234,
          search: 'hello',
        },
      },
    ]);
  });

  // NIP-5C String Convention: hex pubkeys and ids are a bare 64-character string, not length-prefixed,
  // so a scroll hands the pointer straight back. host.ts prefixes them; remove `.fails` once it does not.
  test('returns hex ids and pubkeys as bare 64-character strings', async () => {
    const target = event('b'.repeat(64));
    const bytes = scrollWat({
      onEvent: DISPLAY,
      run: `${LOAD_EVENT}
        (local.set $r (call $req_new))
        (local.set $x (call $event_get_pubkey_hex (local.get $e)))
        (local.set $s (call $event_get_id_hex (local.get $e)))
        (call $req_add_author_hex (local.get $r) (local.get $x))
        (call $req_add_id_hex (local.get $r) (local.get $s))
        (drop (call $subscribe (local.get $r)))`,
    });
    const result = await run(bytes, { params: [EVENT_PARAM], values: { e: target } });
    expect(result.requests[0]?.filter).toEqual({ ids: [target.id], authors: [target.pubkey] });
  });

  test('keeps at most relaysPerRequest relays a request names', async () => {
    const relay = (at: number) => `(call $req_add_relay (local.get $r) (i32.const ${at}) (i32.const 8))`;
    const bytes = scrollWat({ onEvent: DISPLAY, run: `(local.set $r (call $req_new)) ${relay(128)} ${relay(136)} ${relay(144)} (drop (call $subscribe (local.get $r)))` });
    const result = await run(bytes, { limits: { relaysPerRequest: 2 } });
    expect(result.requests[0]?.relays).toEqual(['wss://r1', 'wss://r2']);
    expect(result.requests[0]?.filter).toEqual({});
  });

  test('drops anything a scroll names that is not a relay address', async () => {
    const bytes = scrollWat({ onEvent: DISPLAY, run: '(local.set $r (call $req_new)) (call $req_add_relay (local.get $r) (i32.const 180) (i32.const 7)) (call $req_add_relay (local.get $r) (i32.const 128) (i32.const 8)) (drop (call $subscribe (local.get $r)))' });
    const result = await run(bytes);
    expect(result.requests[0]?.relays).toEqual(['wss://r1']);
  });

  test('calls _initialize before run', async () => {
    const bytes = scrollWat({ run: '(call $log (i32.const 176) (i32.const 1))', extra: '(func (export "_initialize") (call $log (i32.const 160) (i32.const 5)))' });
    const result = await run(bytes);
    expect(result).toMatchObject({ state: 'done', logs: ['hello', 'e'] });
  });

});

describe('the scroll host’s callbacks', () => {
  test('displays what it is delivered, in order, ending each request at EOSE', async () => {
    const one = event('1'.repeat(64));
    const two = event('2'.repeat(64));
    const bytes = scrollWat({ onEvent: `${DISPLAY} (call $drop (local.get $ev))`, onEose: '(call $log (i32.const 160) (i32.const 5))', run: SUBSCRIBE_NEW });
    const result = await run(bytes, { requester: () => of(one, two) });
    expect(result).toMatchObject({ state: 'done', displayed: [one, two], received: 2, logs: ['hello'] });
  });

  test('ends a subscription past eventsPerSubscription and closes it', async () => {
    const one = event('1'.repeat(64));
    const bytes = scrollWat({ onEvent: DISPLAY, run: SUBSCRIBE_NEW });
    const result = await run(bytes, { requester: () => of(one, event('2'.repeat(64)), event('3'.repeat(64))), limits: { eventsPerSubscription: 1 } });
    expect(result).toMatchObject({ state: 'done', displayed: [one] });
  });

  test('closes a subscription the scroll drops', async () => {
    const unsubscribed = vi.fn();
    const requester: ScrollRequester = () => new Observable<NostrEvent>(() => unsubscribed);
    const bytes = scrollWat({ onEvent: DISPLAY, run: `${SUBSCRIBE_NEW} (call $drop (local.get $s))` });
    const result = await run(bytes, { requester });
    expect(result.state).toBe('done');
    expect(unsubscribed).toHaveBeenCalled();
  });

  test('ends a subscription for a scroll without on_eose', async () => {
    const result = await run(scrollWat({ onEvent: DISPLAY, run: SUBSCRIBE_NEW }));
    expect(result.state).toBe('done');
    expect(result.requests).toHaveLength(1);
  });

  test('numbers each callback that subscribes as a new step', async () => {
    const bytes = scrollWat({
      onEvent: '(if (i32.eq (local.get $sub) (i32.const 2)) (then (drop (call $subscribe (call $req_new)))))',
      run: SUBSCRIBE_NEW,
    });
    const result = await run(bytes, { requester: (request) => (request.step === 1 ? of(event('1'.repeat(64))) : NEVER), limits: { runMs: 200 } });
    expect(result.requests.map((request) => request.step)).toEqual([1, 2]);
    expect(result.state).toBe('failed');
    expect(result.reason).toBe('unavailable:scroll-deadline');
  });
});

describe('the scroll host refuses', () => {
  test('bytes that are not wasm', async () => {
    expect(await failure(Uint8Array.of(1, 2, 3))).toBe('invalid:scroll-not-wasm');
  });

  test('a module importing what nostr does not offer', async () => {
    const module = wabt.parseWat('x.wat', '(module (import "nostr" "nope" (func)))');
    expect(await failure(module.toBinary({}).buffer)).toBe('invalid:scroll-not-wasm');
  });

  test.each([
    ['no run', { onEvent: DISPLAY }],
    ['no alloc', { run: '', alloc: false }],
    ['no memory', { run: '', memory: false }],
  ])('a module with %s', async (_name, parts) => {
    expect(await failure(scrollWat(parts))).toBe('invalid:scroll-no-run');
  });

  test('a required parameter left out', async () => {
    expect(await failure(scrollWat({ run: '' }), { params: [EVENT_PARAM] })).toBe('invalid:scroll-param-missing:e');
  });

  test.each([
    ['a trap', 'unreachable', 'unavailable:scroll-trap'],
    ['a handle that is not a request', '(call $req_add_kind (i32.const 99) (i32.const 1))', 'invalid:scroll-handle'],
    ['a request used as an event', '(drop (call $event_get_kind (call $req_new)))', 'invalid:scroll-handle'],
    ['a pointer past memory', '(call $req_add_author (call $req_new) (i32.const 65530))', 'invalid:scroll-pointer'],
    ['a negative pointer', '(call $req_add_id (call $req_new) (i32.const -1))', 'invalid:scroll-pointer'],
    ['a negative length', '(call $log (i32.const 0) (i32.const -1))', 'invalid:scroll-pointer'],
    ['a key that is not hex', '(call $req_add_author_hex (call $req_new) (i32.const 64))', 'invalid:scroll-hex'],
    ['a tag that is not a letter', '(call $req_add_tag (call $req_new) (i32.const 49) (i32.const 160) (i32.const 5))', 'invalid:scroll-tag'],
    ['a subscription without on_event', '(drop (call $subscribe (call $req_new)))', 'invalid:scroll-no-on-event'],
    ['memory past the limit', '(drop (memory.grow (i32.const 1)))', 'unavailable:scroll-memory'],
  ])('%s', async (_name, body, reason) => {
    expect(await failure(scrollWat({ run: body }), { limits: { memoryBytes: 65536 } })).toBe(reason);
  });

  test('a wasm exception, which is not an Error', async () => {
    expect(await failure(scrollWat({ run: '(throw $boom)', extra: '(tag $boom)' }))).toBe('unavailable:scroll-trap');
  });

  test('more subscriptions than the limit', async () => {
    const bytes = scrollWat({ onEvent: DISPLAY, run: `${SUBSCRIBE_NEW} ${SUBSCRIBE_NEW}` });
    expect(await failure(bytes, { requester: () => NEVER, limits: { subscriptions: 1 } })).toBe('unavailable:scroll-subscriptions');
  });

  test('more handles than the limit', async () => {
    expect(await failure(scrollWat({ run: '(drop (call $req_new)) (drop (call $req_new)) (drop (call $req_new))' }), { limits: { handles: 2 } })).toBe('unavailable:scroll-handles');
  });
});

interface DirectPort {
  readonly out: FromScroll[];
  send(message: ToScroll): void;
  ended(): Promise<FromScroll>;
}

/** Serve a scroll over a synchronous port, so a reply can arrive while the host is still in a call. */
function direct(react: (message: FromScroll, send: (message: ToScroll) => void) => void = () => {}): DirectPort {
  const out: FromScroll[] = [];
  let listener: (message: ToScroll) => void = () => {};
  const send = (message: ToScroll): void => listener(message);
  serveScroll({
    post: (message) => {
      out.push(message);
      react(message, send);
    },
    onMessage: (next) => void (listener = next),
  });
  const ended = async (): Promise<FromScroll> => {
    await vi.waitFor(() => expect(out.some((message) => message.type === 'done' || message.type === 'failed')).toBe(true));
    return out.find((message) => message.type === 'done' || message.type === 'failed') as FromScroll;
  };
  return { out, send, ended };
}

const start = (bytes: Uint8Array, limits: Partial<ScrollLimits> = {}): ToScroll => ({ type: 'start', bytes, params: [], values: {}, limits: { ...DEFAULT_SCROLL_LIMITS, ...limits } });

describe('serveScroll', () => {
  test('ignores messages before start, a second start, and messages before the module is ready', async () => {
    const port = direct();
    port.send({ type: 'eose', sub: 1 });
    expect(port.out).toEqual([]);
    port.send(start(scrollWat({ run: '(call $log (i32.const 160) (i32.const 5))' })));
    port.send(start(scrollWat({ run: 'unreachable' })));
    port.send({ type: 'event', sub: 1, event: event('1'.repeat(64)) });
    expect(await port.ended()).toEqual({ type: 'done' });
    expect(port.out).toEqual([{ type: 'busy' }, { type: 'log', text: 'hello' }, { type: 'idle' }, { type: 'done' }]);
  });

  test('ignores an event for a subscription it does not hold, and anything after it is done', async () => {
    const port = direct();
    port.send(start(scrollWat({ onEvent: DISPLAY, run: SUBSCRIBE_NEW })));
    await vi.waitFor(() => expect(port.out.some((message) => message.type === 'idle')).toBe(true));
    port.send({ type: 'event', sub: 99, event: event('1'.repeat(64)) });
    port.send({ type: 'eose', sub: 2 });
    expect(await port.ended()).toEqual({ type: 'done' });
    port.send({ type: 'event', sub: 2, event: event('1'.repeat(64)) });
    expect(port.out.at(-1)).toEqual({ type: 'done' });
  });

  test('a scroll that traps after it is already done stays done', async () => {
    // The subscription ends while run is still on the stack, so run's trap comes after `done`.
    const port = direct((message, send) => {
      if (message.type === 'subscribe') send({ type: 'eose', sub: message.request.sub });
    });
    port.send(start(scrollWat({ onEvent: DISPLAY, run: `${SUBSCRIBE_NEW} unreachable` })));
    expect(await port.ended()).toEqual({ type: 'done' });
    expect(port.out.filter((message) => message.type === 'failed')).toEqual([]);
  });

  test('does not call into a scroll that ended while a subscription was being closed', async () => {
    const port = direct((message, send) => {
      if (message.type === 'close') send({ type: 'eose', sub: message.sub });
    });
    port.send(start(scrollWat({ onEvent: DISPLAY, onEose: '(call $log (i32.const 160) (i32.const 5))', run: SUBSCRIBE_NEW }), { eventsPerSubscription: 0 }));
    await vi.waitFor(() => expect(port.out.some((message) => message.type === 'idle')).toBe(true));
    port.send({ type: 'event', sub: 2, event: event('1'.repeat(64)) });
    expect(await port.ended()).toEqual({ type: 'done' });
    expect(port.out.filter((message) => message.type === 'log')).toHaveLength(1);
  });
});
