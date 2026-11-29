import { Given } from 'quickpickle';
import { addressOf, type AppletSummary } from '@kernlize/core';
import type { NostrEvent } from '@napplet/core';
import { k, mountFrame, vector } from './kernl.js';
import { scratch, signManifest, type CoreWorld } from './world.js';

Given(/^the fake pool also serves a (pinned version|root applet) of "(.*)"$/, async (world: CoreWorld, which: string, dTag: string) => {
  const manifest = vector(world);
  const tags = which === 'pinned version' ? { kind: 5129, extraTags: [['a', `35129:${manifest.pubkey}:${dTag}`]] } : { kind: 15129 };
  const unnamed = await signManifest({ ...tags, html: manifest.html, createdAt: 1_700_000_001 });
  scratch(world).pool.events = [...scratch(world).pool.events, unnamed.event];
});

Given(/^that (?:pinned version|root applet) is mounted$/, async (world: CoreWorld) => {
  const { kernl } = k(world);
  const event = scratch(world).pool.events.at(-1) as NostrEvent;
  k(world).summary = await kernl.resolve(kernl.decodePointer(addressOf(event)));
  k(world).plan = await kernl.plan(k(world).summary as AppletSummary);
  mountFrame(world);
});
