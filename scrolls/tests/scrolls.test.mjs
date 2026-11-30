import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyEvent, nip19 } from 'nostr-tools';
import { scrollNames, scrollTags } from '../scripts/build.mjs';
import { parseArgs, publish, sendTo } from '../scripts/publish.mjs';
import { ship } from '../scripts/ship.mjs';
import { secretKeyFrom } from '../scripts/sign.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const index = JSON.parse(readFileSync(join(root, 'dist', 'index.json'), 'utf8'));
const KEY = '1'.repeat(64);

test('every scroll directory is built', () => {
  assert.deepEqual(index.map((entry) => entry.name), scrollNames());
  for (const entry of index) {
    const bytes = readFileSync(join(root, 'dist', entry.file));
    assert.equal(entry.size, bytes.length);
    assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'));
    assert.equal(entry.template.kind, 1227);
    assert.equal(Buffer.from(entry.template.content, 'base64').compare(bytes), 0);
    const module = new WebAssembly.Module(bytes);
    assert.deepEqual([...new Set(WebAssembly.Module.imports(module).map((item) => item.module))], ['nostr']);
    assert.deepEqual(WebAssembly.Module.exports(module).map((item) => item.name).sort(), ['alloc', 'memory', 'on_eose', 'on_event', 'run']);
  }
});

test('the built-in in modules is the store scroll as built', () => {
  const builtIn = readFileSync(join(root, '..', 'packages', 'modules', 'src', 'scrolls', 'built-in.ts'), 'utf8');
  assert.ok(builtIn.includes(index.find((entry) => entry.name === 'store').sha256));
});

test('metadata becomes tags in NIP-5C order', () => {
  assert.deepEqual(scrollTags({ name: 'n', description: 'd', icon: 'i', params: [['me', '', 'public_key', 'required']] }), [['name', 'n'], ['description', 'd'], ['icon', 'i'], ['param', 'me', '', 'public_key', 'required']]);
  assert.deepEqual(scrollTags({ name: 'n' }), [['name', 'n']]);
});

test('ship signs the samples with one throwaway key', () => {
  const shipped = ship(index, mkdtempSync(join(tmpdir(), 'scrolls-')));
  assert.equal(shipped.scrolls.length, 2);
  for (const event of shipped.scrolls) {
    assert.ok(verifyEvent(event));
    assert.equal(event.pubkey, shipped.publisher);
  }
});

test('arguments', () => {
  assert.deepEqual(parseArgs(['store', '--relay', 'relay.example', '--relay', 'ws://x', '--yes']), { names: ['store'], relays: ['wss://relay.example', 'ws://x'], yes: true });
  assert.throws(() => parseArgs([]), /no-scroll-named/);
  assert.throws(() => parseArgs(['store', '--yes']), /no-relay/);
  assert.throws(() => parseArgs(['store', '--relay']), /relay-missing/);
  assert.throws(() => parseArgs(['store', '--force']), /flag/);
});

test('keys are nsec or hex, never anything else', () => {
  assert.equal(secretKeyFrom(KEY).length, 32);
  assert.equal(secretKeyFrom(nip19.nsecEncode(secretKeyFrom(KEY))).length, 32);
  assert.throws(() => secretKeyFrom('nope'), /secret-key/);
});

test('a dry run sends nothing', async () => {
  const lines = [];
  let sent = 0;
  const results = await publish({ names: ['store'], relays: ['wss://r'], yes: false }, { index, secret: KEY, send: async () => (sent++, {}), write: (line) => lines.push(line) });
  assert.equal(sent, 0);
  assert.ok(verifyEvent(results[0].event));
  assert.ok(lines.some((line) => line.startsWith('dry run')));
  await assert.rejects(publish({ names: ['store'], relays: [], yes: false }, { index }), /SCROLL_SECRET_KEY/);
  await assert.rejects(publish({ names: ['nope'], relays: [], yes: false }, { index, secret: KEY, write: () => {} }), /unknown-scroll/);
});

test('one relay accepting is a publish, and prints the address', async () => {
  const lines = [];
  const send = async (relay) => ({ relay, ok: relay === 'wss://good', message: relay === 'wss://good' ? '' : 'blocked' });
  const [result] = await publish({ names: ['writing'], relays: ['wss://good', 'wss://bad'], yes: true }, { index, secret: KEY, send, write: (line) => lines.push(line) });
  assert.equal(result.answers.length, 2);
  assert.ok(lines.includes('✗ wss://bad blocked'));
  assert.ok(lines.some((line) => line.startsWith('nevent1')));
});

class FakeSocket {
  static answer = 'ok';
  constructor() {
    this.listeners = {};
    queueMicrotask(() => (FakeSocket.answer === 'error' ? this.emit('error') : this.emit('open')));
  }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  emit(type, value) { this.listeners[type]?.(value); }
  send(text) {
    const [, event] = JSON.parse(text);
    if (FakeSocket.answer === 'ok') this.emit('message', { data: JSON.stringify(['OK', event.id, true, '']) });
  }
  close() {}
}

test('sendTo waits for the relay’s OK', async () => {
  const event = { id: 'e' };
  FakeSocket.answer = 'ok';
  assert.deepEqual(await sendTo('wss://r', event, { WebSocket: FakeSocket }), { relay: 'wss://r', ok: true, message: '' });
  FakeSocket.answer = 'error';
  assert.equal((await sendTo('wss://r', event, { WebSocket: FakeSocket })).message, 'could not connect');
  FakeSocket.answer = 'silent';
  assert.equal((await sendTo('wss://r', event, { WebSocket: FakeSocket, timeoutMs: 10 })).message, 'no answer');
});
