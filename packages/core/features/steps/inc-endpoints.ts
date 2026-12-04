import { expect, vi } from 'vitest';
import { After, Given, Then, When } from 'quickpickle';
import { hello, k, settle, vector } from './kernl.js';
import { createFakeFrame, scratch, type CoreWorld } from './world.js';

interface IncWindow {
  readonly channel: MessageChannel;
  readonly received: Array<Record<string, unknown>>;
}

interface IncScratch {
  first: IncWindow;
  second: IncWindow;
  sender?: string;
}

const inc = (world: CoreWorld): IncScratch => scratch(world).inc as IncScratch;

async function open(world: CoreWorld, n: number): Promise<IncWindow> {
  const { kernl } = k(world);
  const summary = k(world).summary ?? await kernl.resolve(kernl.decodePointer(`${vector(world).pubkey}:35129:chat`));
  k(world).summary = summary;
  kernl.grants.allowDomain(summary.identity, 'relay');
  const frame = createFakeFrame();
  kernl.mount(await kernl.plan(summary), frame);
  const channel = hello(world, frame.contentWindow!);
  const received: Array<Record<string, unknown>> = [];
  channel.port1.onmessage = (event) => void received.push(event.data as Record<string, unknown>);
  channel.port1.postMessage({ type: 'shell.ready', id: `ready-${n}` });
  await settle();
  return { channel, received };
}

const find = (win: IncWindow, type: string): Record<string, unknown> | undefined => win.received.find((message) => message.type === type);

Given('two windows of the applet that have said hello', async (world: CoreWorld) => {
  scratch(world).inc = { first: await open(world, 1), second: await open(world, 2) } satisfies IncScratch;
});

When('the second window subscribes to {string}', async (world: CoreWorld, topic: string) => {
  inc(world).second.channel.port1.postMessage({ type: 'inc.subscribe', id: 'sub-1', topic });
  await vi.waitFor(() => expect(find(inc(world).second, 'inc.subscribe.result')).toEqual({ type: 'inc.subscribe.result', id: 'sub-1' }));
});

When('the first window emits on {string}', async (world: CoreWorld, topic: string) => {
  inc(world).first.channel.port1.postMessage({ type: 'inc.emit', topic, payload: { ping: 1 } });
  await settle();
});

Then("the second window hears it from a sender that is not the applet's d tag", async (world: CoreWorld) => {
  await vi.waitFor(() => expect(find(inc(world).second, 'inc.event')).toMatchObject({ payload: { ping: 1 } }));
  const sender = find(inc(world).second, 'inc.event')?.sender;
  expect(typeof sender).toBe('string');
  expect(sender).not.toBe(k(world).summary?.identity.dTag);
  inc(world).sender = sender as string;
});

When('the second window opens a channel to that sender', async (world: CoreWorld) => {
  inc(world).second.channel.port1.postMessage({ type: 'inc.channel.open', id: 'open-1', target: inc(world).sender });
  await vi.waitFor(() => expect(find(inc(world).second, 'inc.channel.open.result')).toBeDefined());
});

When('the second window opens a channel to {string}', async (world: CoreWorld, target: string) => {
  inc(world).second.channel.port1.postMessage({ type: 'inc.channel.open', id: 'open-1', target });
  await vi.waitFor(() => expect(find(inc(world).second, 'inc.channel.open.result')).toBeDefined());
});

Then('the channel opens to that sender', (world: CoreWorld) => {
  expect(find(inc(world).second, 'inc.channel.open.result')).toEqual({ type: 'inc.channel.open.result', id: 'open-1', channelId: expect.any(String), peer: inc(world).sender });
});

Then('the first window is told the channel was opened by a different sender', async (world: CoreWorld) => {
  const { channelId } = find(inc(world).second, 'inc.channel.open.result') as { channelId: string };
  await vi.waitFor(() => expect(find(inc(world).first, 'inc.channel.opened')).toEqual({ type: 'inc.channel.opened', channelId, peer: expect.any(String) }));
  expect(find(inc(world).first, 'inc.channel.opened')?.peer).not.toBe(inc(world).sender);
});

Then("the second window's channel open fails with {string}", (world: CoreWorld, error: string) => {
  expect(find(inc(world).second, 'inc.channel.open.result')).toEqual({ type: 'inc.channel.open.result', id: 'open-1', error });
});

After((world: CoreWorld) => {
  const state = scratch(world).inc as IncScratch | undefined;
  state?.first.channel.port1.close();
  state?.second.channel.port1.close();
});
