import { expect } from 'vitest';
import { Then, When } from 'quickpickle';
import {
  createGuardConfig,
  DEFAULT_GUARD_PROFILES,
  DEFAULT_GUARD_START,
  defineGuardProfiles,
  GUARD_OFF,
  GUARD_PROFILES,
  scaleGuardLimits,
  type DefaultGuardProfile,
  type GuardLimits,
  type OpClass,
} from '@kernlize/guard';
import { scratch, splitList, type GuardWorld } from './world.js';

function config(world: GuardWorld) {
  const { config } = scratch(world);
  if (!config) throw new Error('build a profile first');
  return config;
}

Then('the guard profiles are {string}', (_world: GuardWorld, list: string) => {
  expect([...GUARD_PROFILES]).toEqual(splitList(list));
});

When('the guard builds the {string} profile', (world: GuardWorld, profile: DefaultGuardProfile) => {
  const built = createGuardConfig(profile);
  scratch(world).config = built;
  expect(built.profile).toBe(profile);
});

Then('the guard limit {string} is {float}', (world: GuardWorld, name: keyof GuardLimits, value: number) => {
  expect(config(world).limits[name]).toBe(value);
});

Then('the guard rate {string} is {int} per {int} ms', (world: GuardWorld, opClass: OpClass, capacity: number, windowMs: number) => {
  expect(config(world).limits.rates[opClass]).toEqual({ capacity, windowMs });
});

Then(
  'the guard budget for {string} is {int} per {int} ms with action {string}',
  (world: GuardWorld, opClass: OpClass, capacity: number, windowMs: number, action: string) => {
    expect(config(world).rateLimits[opClass]).toMatchObject({ capacity, windowMs, action });
  },
);

Then('every guard budget has unfocused multiplier {float}', (world: GuardWorld, value: number) => {
  const budgets = Object.values(config(world).rateLimits);
  expect(budgets).toHaveLength(Object.keys(config(world).limits.rates).length);
  for (const budget of budgets) expect(budget.unfocusedMultiplier).toBe(value);
});

Then('no guard budget has a startup burst of its own', (world: GuardWorld) => {
  for (const budget of Object.values(config(world).rateLimits)) expect(budget.burst.windowMs).toBe(0);
});

Then('the guard starts in {string}', (_world: GuardWorld, profile: string) => {
  expect(DEFAULT_GUARD_START).toBe(profile);
});

Then("the guard's off setting is {string}", (_world: GuardWorld, setting: string) => {
  expect(GUARD_OFF).toBe(setting);
  expect(GUARD_PROFILES).not.toContain(setting);
});

Then('the default guard profile {string} is summarised as {string}', (_world: GuardWorld, profile: DefaultGuardProfile, summary: string) => {
  expect(DEFAULT_GUARD_PROFILES[profile]).toMatchObject({ id: profile, summary });
});

Then('building the default guard profile {string} from its definition matches building it by id', (_world: GuardWorld, profile: DefaultGuardProfile) => {
  expect(createGuardConfig(DEFAULT_GUARD_PROFILES[profile])).toEqual(createGuardConfig(profile));
});

When('the guard builds a host profile {string} from strict scaled by {int}', (world: GuardWorld, id: string, factor: number) => {
  scratch(world).config = createGuardConfig({ id, summary: id, limits: scaleGuardLimits(DEFAULT_GUARD_PROFILES.strict.limits, factor) });
});

Then('the guard config is for profile {string}', (world: GuardWorld, id: string) => {
  expect(config(world).profile).toBe(id);
});

When('the guard checks the host profiles {string}', (world: GuardWorld, list: string) => {
  const s = scratch(world);
  const profiles = (list ? splitList(list) : []).map((id) => ({ id, summary: id, limits: DEFAULT_GUARD_PROFILES.strict.limits }));
  try {
    s.profiles = defineGuardProfiles(profiles);
  } catch (error) {
    s.refusal = (error as Error).message;
  }
});

Then('the checked guard profiles are {string}', (world: GuardWorld, list: string) => {
  const { profiles } = scratch(world);
  expect(profiles?.map(({ id }) => id)).toEqual(splitList(list));
  expect(Object.isFrozen(profiles)).toBe(true);
});

Then('the guard refused the host profiles with {string}', (world: GuardWorld, reason: string) => {
  expect(scratch(world).refusal).toBe(reason);
});
