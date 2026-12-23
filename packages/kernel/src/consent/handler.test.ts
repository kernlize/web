import { expect, it } from 'vitest';
import type { Ask, AskHost, SignAnswer } from '../asks/kinds.js';
import { createSigningConsent, SIGNING_LEASE_CHOICES_MS } from './handler.js';

const APPLET = { dTag: 'chat', hash: 'ab'.repeat(32) };
const PUBKEY = 'cd'.repeat(32);

/** A host that answers every signing ask with the same answer and counts how often it was asked. */
function hostAnswering(answer: SignAnswer | boolean): { host: AskHost; asks: () => Ask<'sign.replace'>[] } {
  const drawn: Ask<'sign.replace'>[] = [];
  const host: AskHost = {
    asks: {
      'sign.replace': (ask) => {
        drawn.push(ask);
        return answer as SignAnswer;
      },
    },
  };
  return { host, asks: () => drawn };
}

const gateFor = (answer: SignAnswer | boolean, extra: { now?: () => number; leaseChoicesMs?: readonly number[] } = {}) => {
  const { host, asks } = hostAnswering(answer);
  let pubkey: string | undefined = PUBKEY;
  const gate = createSigningConsent({
    host,
    lookupBefore: async () => undefined,
    resolveApplet: () => APPLET,
    pubkey: () => pubkey,
    ...extra,
  });
  return { gate, asks, setPubkey: (next: string | undefined) => (pubkey = next) };
};

it('asks about a routine write, which is signed once and not leased', async () => {
  const { gate, asks } = gateFor('once');
  await gate('w1', { kind: 1, content: 'hello' });
  await gate('w1', { kind: 1, content: 'hello' });
  expect(asks()).toHaveLength(2);
  expect(asks()[0]?.facts.leaseChoicesMs).toEqual(SIGNING_LEASE_CHOICES_MS);
  expect(asks()[0]?.defaultText.title).toBe('Publish a post');
});

it('leases routine writes for a window until the chosen lease runs out', async () => {
  let clock = 1_000;
  const { gate, asks } = gateFor({ leaseMs: 10 * 60_000 }, { now: () => clock });
  await gate('w1', { kind: 1, content: 'hello' });
  await gate('w1', { kind: 1, content: 'again' });
  expect(asks()).toHaveLength(1);
  clock += 10 * 60_000;
  await gate('w1', { kind: 1, content: 'again' });
  expect(asks()).toHaveLength(2);
});

it('offers the lease lengths the host configured, and refuses a length it did not offer', async () => {
  const configured = gateFor({ leaseMs: 1_000 }, { leaseChoicesMs: [1_000] });
  await configured.gate('w1', { kind: 1, content: 'hello' });
  expect(configured.asks()[0]?.facts.leaseChoicesMs).toEqual([1_000]);

  const unoffered = gateFor({ leaseMs: 5 * 60_000 }, { leaseChoicesMs: [1_000] });
  await expect(unoffered.gate('w1', { kind: 1, content: 'hello' })).rejects.toThrow('denied:consent');
});

it('sorts and cleans the lease lengths a host configured before offering them', async () => {
  const { gate, asks } = gateFor({ leaseMs: 5_000 }, { leaseChoicesMs: [10_000, 5_000, 5_000, 0, -1, Number.POSITIVE_INFINITY, Number.NaN] });
  await gate('w1', { kind: 1, content: 'hello' });
  expect(asks()[0]?.facts.leaseChoicesMs).toEqual([5_000, 10_000]);
  const reversed = gateFor('once', { leaseChoicesMs: [20_000, 10_000] });
  await reversed.gate('w1', { kind: 1, content: 'hello' });
  expect(reversed.asks()[0]?.facts.leaseChoicesMs).toEqual([10_000, 20_000]);
});

it('offers no timed answer when the host configured no lease lengths', async () => {
  const { gate, asks } = gateFor('once', { leaseChoicesMs: [] });
  await gate('w1', { kind: 1, content: 'hello' });
  expect(asks()[0]?.facts.leaseChoicesMs).toBeUndefined();
});

it('asks about a destructive write every time, and offers no lease to choose', async () => {
  const { gate, asks } = gateFor('once');
  await gate('w1', { kind: 1, content: 'hello' });
  await gate('w1', { kind: 0, content: '{"name":"bob"}' });
  await gate('w1', { kind: 0, content: '{"name":"bob"}' });
  expect(asks()).toHaveLength(3);
  expect(asks()[1]?.facts.leaseChoicesMs).toBeUndefined();
});

it('refuses a timed answer to a destructive write, which offered no lease to choose', async () => {
  const { gate } = gateFor({ leaseMs: 5 * 60_000 });
  await expect(gate('w1', { kind: 0, content: '{"name":"bob"}' })).rejects.toThrow('denied:consent');
});

it("keeps a lease to the window it was given for, so another window of the applet asks again", async () => {
  const { gate, asks } = gateFor({ leaseMs: 5 * 60_000 });
  await gate('w1', { kind: 1, content: 'hello' });
  await gate('w1', { kind: 1, content: 'again' });
  expect(asks()).toHaveLength(1);
  await gate('w2', { kind: 1, content: 'other' });
  expect(asks()).toHaveLength(2);
});

it('ends a lease with the window, with every window, and with the key that asked', async () => {
  const { gate, asks, setPubkey } = gateFor({ leaseMs: SIGNING_LEASE_CHOICES_MS[0] as number });
  await gate('w1', { kind: 1, content: 'hello' });
  gate.forget('w1');
  await gate('w1', { kind: 1, content: 'again' });
  expect(asks()).toHaveLength(2);

  await gate('w1', { kind: 1, content: 'again' }); // a lease for w1 again
  gate.forgetAll();
  await gate('w1', { kind: 1, content: 'again' });
  expect(asks()).toHaveLength(3);

  await gate('w1', { kind: 1, content: 'again' }); // a lease for the first key
  setPubkey('ef'.repeat(32));
  await gate('w1', { kind: 1, content: 'again' });
  expect(asks()).toHaveLength(4);
});

it('treats an answer that is neither allow as a refusal', async () => {
  const { gate } = gateFor(false);
  await expect(gate('w1', { kind: 1, content: 'hello' })).rejects.toThrow('denied:consent');

  const nothing = gateFor(null as unknown as SignAnswer);
  await expect(nothing.gate('w1', { kind: 1, content: 'hello' })).rejects.toThrow('denied:consent');
});

it('refuses a write it cannot name, sign or read the kind of', async () => {
  const { gate } = gateFor('once');
  await expect(gate('w1', { content: 'hello' })).rejects.toThrow('invalid:event-kind');
  const unknown = createSigningConsent({ host: {}, lookupBefore: async () => undefined, resolveApplet: () => undefined, pubkey: () => PUBKEY });
  await expect(unknown('w1', { kind: 1 })).rejects.toThrow('denied:unknown-applet');
  const signedOut = createSigningConsent({ host: {}, lookupBefore: async () => undefined, resolveApplet: () => APPLET, pubkey: () => undefined });
  await expect(signedOut('w1', { kind: 1 })).rejects.toThrow('denied:signed-out');
});
