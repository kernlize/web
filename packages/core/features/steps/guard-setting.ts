import { expect } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import { DEFAULT_GUARD_PROFILES, describeMitigations, type GuardProfileDefinition } from '@kernlize/guard';
import { GUARD_SETTING_KEY, type GuardOptions } from '@kernlize/core';
import { blobFetcher, boot, guardOf, k } from './kernl.js';
import { scratch, splitList, type CoreWorld } from './world.js';

function hostProfiles(ids: string): GuardProfileDefinition[] {
  return splitList(ids).map((id) => ({ id, summary: id, limits: DEFAULT_GUARD_PROFILES.strict.limits }));
}

function bootWithGuard(world: CoreWorld, guard: GuardOptions | false): void {
  boot(world, { guard }, blobFetcher(world));
}

Given('the host storage already remembers the guard setting {string}', (world: CoreWorld, setting: string) => {
  scratch(world).storage.setItem(GUARD_SETTING_KEY, JSON.stringify({ profile: setting }));
});

Given('the host storage holds {string} as the guard setting', (world: CoreWorld, raw: string) => {
  scratch(world).storage.setItem(GUARD_SETTING_KEY, raw);
});

Given('a kernl shell whose host offers the guard profiles {string}', (world: CoreWorld, ids: string) => {
  bootWithGuard(world, { profiles: hostProfiles(ids) });
});

Given('a kernl shell whose host offers the guard profiles {string} starting in {string}', (world: CoreWorld, ids: string, initial: string) => {
  bootWithGuard(world, { profiles: hostProfiles(ids), initial });
});

Given("a kernl shell whose host offers kernl's profiles with balanced's burst at {int}", (world: CoreWorld, burst: number) => {
  const { strict, balanced, relaxed } = DEFAULT_GUARD_PROFILES;
  bootWithGuard(world, { profiles: [strict, { ...balanced, limits: { ...balanced.limits, ingressBurst: burst } }, relaxed], initial: 'balanced' });
});

Given('a kernl shell whose host starts the guard {string}', (world: CoreWorld, initial: string) => {
  bootWithGuard(world, { initial });
});

Given('a kernl shell over that host and pool with no guard', (world: CoreWorld) => {
  bootWithGuard(world, false);
});

When('a kernl shell is built whose host offers the guard profiles {string} starting in {string}', (world: CoreWorld, ids: string, initial: string) => {
  try {
    bootWithGuard(world, { profiles: hostProfiles(ids), initial });
  } catch (error) {
    scratch(world).bootError = (error as Error).message;
  }
});

Then('building the shell failed with {string}', (world: CoreWorld, reason: string) => {
  expect(scratch(world).bootError).toBe(reason);
});

When('the shell is booted again over the same storage', (world: CoreWorld) => {
  k(world).kernl.destroy();
  boot(world, {}, blobFetcher(world));
});

When('the person asks the shell guard for {string}', (world: CoreWorld, setting: string) => {
  try {
    guardOf(world).setProfile(setting);
  } catch (error) {
    scratch(world).guardError = (error as Error).message;
  }
});

Then('the shell guard refused with {string}', (world: CoreWorld, reason: string) => {
  expect(scratch(world).guardError).toBe(reason);
});

Then('the shell guard setting is {string}', (world: CoreWorld, setting: string) => {
  expect(guardOf(world).setting).toBe(setting);
  expect(k(world).profiles.at(-1)).toBe(setting);
});

Then('the shell guard offers {string} and starts in {string}', (world: CoreWorld, ids: string, initial: string) => {
  const guard = guardOf(world);
  expect(guard.profiles.map(({ id }) => id)).toEqual(splitList(ids));
  expect(guard.initial).toBe(initial);
});

Then('the host storage remembers the guard setting {string}', (world: CoreWorld, setting: string) => {
  expect(JSON.parse(scratch(world).storage.getItem(GUARD_SETTING_KEY) ?? 'null')).toEqual({ profile: setting });
});

Then('the host storage remembers no guard setting', (world: CoreWorld) => {
  expect(scratch(world).storage.getItem(GUARD_SETTING_KEY)).toBeNull();
});

Then('the shell guard has no limits in force', (world: CoreWorld) => {
  expect(guardOf(world).config).toBeNull();
});

Then('the shell guard describes its limits as off and the rest as on', (world: CoreWorld) => {
  const described = guardOf(world).mitigations();
  expect(described).toEqual(describeMitigations(null));
  expect(described.filter(({ enabled }) => !enabled).map(({ scope }) => scope)).toEqual(Array(5).fill('limit'));
});

Then('the shell guard limit {string} is {int}', (world: CoreWorld, name: 'ingressBurst', value: number) => {
  expect(guardOf(world).config?.limits[name]).toBe(value);
});

Then('the shell has no guard', (world: CoreWorld) => {
  expect(k(world).kernl.guard).toBeNull();
});
