// pnpm scrolls:publish <name…> --relay <host>… [--yes]
// Signs built scrolls with SCROLL_SECRET_KEY (nsec or hex, from the environment only) and sends them. A dry run unless --yes.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { neventOf, npubOf, secretKeyFrom, signScroll } from './sign.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Read the command line.
 * @param {string[]} argv
 * @returns {{ names: string[], relays: string[], yes: boolean }}
 */
export function parseArgs(argv) {
  const names = [];
  const relays = [];
  let yes = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--yes') yes = true;
    else if (arg === '--relay') {
      const host = argv[++i];
      if (!host) throw new Error('invalid:relay-missing');
      relays.push(/^wss?:\/\//.test(host) ? host : `wss://${host}`);
    } else if (arg.startsWith('--')) throw new Error(`invalid:flag:${arg}`);
    else names.push(arg);
  }
  if (names.length === 0) throw new Error('invalid:no-scroll-named');
  if (yes && relays.length === 0) throw new Error('invalid:no-relay');
  return { names, relays, yes };
}

/**
 * Send one event to one relay and wait for its OK.
 * @param {string} url
 * @param {object} event
 * @param {{ WebSocket?: typeof WebSocket, timeoutMs?: number }} options
 * @returns {Promise<{ relay: string, ok: boolean, message: string }>}
 */
export function sendTo(url, event, { WebSocket: Socket = globalThis.WebSocket, timeoutMs = 10_000 } = {}) {
  return new Promise((resolve) => {
    const socket = new Socket(url);
    const done = (ok, message) => {
      clearTimeout(timer);
      socket.close();
      resolve({ relay: url, ok, message });
    };
    const timer = setTimeout(() => done(false, 'no answer'), timeoutMs);
    socket.addEventListener('open', () => socket.send(JSON.stringify(['EVENT', event])));
    socket.addEventListener('error', () => done(false, 'could not connect'));
    socket.addEventListener('message', (message) => {
      const [type, id, ok, text] = JSON.parse(String(message.data));
      if (type === 'OK' && id === event.id) done(ok === true, text ?? '');
    });
  });
}

/**
 * Publish, or describe what would be published.
 * @param {{ names: string[], relays: string[], yes: boolean }} args
 * @param {{ index: object[], secret?: string, send?: typeof sendTo, write?: (line: string) => void }} deps
 */
export async function publish(args, { index, secret, send = sendTo, write = (line) => process.stdout.write(`${line}\n`) }) {
  if (!secret) throw new Error('invalid:SCROLL_SECRET_KEY-unset');
  const secretKey = secretKeyFrom(secret);
  const results = [];
  for (const name of args.names) {
    const entry = index.find((item) => item.name === name);
    if (!entry) throw new Error(`invalid:unknown-scroll:${name}`);
    const event = signScroll(entry.template, secretKey);
    const params = entry.template.tags.filter((tag) => tag[0] === 'param').length;
    write(`kind 1227 · name "${entry.template.tags[0][1]}" · ${(entry.size / 1000).toFixed(1)} kB · ${params} params`);
    write(`signer: ${npubOf(secretKey)} (from SCROLL_SECRET_KEY)`);
    if (!args.yes) {
      write('dry run: nothing sent. Add --yes to publish.');
      results.push({ name, event, answers: [] });
      continue;
    }
    const answers = await Promise.all(args.relays.map((relay) => send(relay, event)));
    for (const answer of answers) write(`${answer.ok ? '✓' : '✗'} ${answer.relay} ${answer.ok ? 'accepted' : answer.message}`);
    // One relay keeping it is a publish (D-028).
    if (answers.some((answer) => answer.ok)) write(neventOf(event, answers.filter((answer) => answer.ok).map((answer) => answer.relay)));
    results.push({ name, event, answers });
  }
  secretKey.fill(0);
  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const index = JSON.parse(readFileSync(join(root, 'dist', 'index.json'), 'utf8'));
    const results = await publish(parseArgs(process.argv.slice(2)), { index, secret: process.env.SCROLL_SECRET_KEY });
    if (results.some((result) => result.answers.length > 0 && !result.answers.some((answer) => answer.ok))) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
