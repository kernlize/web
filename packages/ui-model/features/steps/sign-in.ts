import { expect } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import type { SignInDetection, WalletState } from '@kernlize/kernel';
import { planSignIn, type SignInOption, type SignInPlan } from '@kernlize/ui-model';

interface SignInWorld {
  detection?: SignInDetection;
  plan?: SignInPlan;
}

const plan = (world: SignInWorld): SignInPlan => {
  if (!world.plan) throw new Error('plan the sign-in options first');
  return world.plan;
};

Given(
  'a page where the extension is {word}, MetaMask is {string}, OneKey is {string}, OKX is {string} and passkeys are {string}',
  (world: SignInWorld, extension: string, metamask: string, onekey: string, okx: string, passkey: string) => {
    world.detection = { extension: extension === 'present', metamask: metamask as WalletState, onekey: onekey as WalletState, okx: okx as WalletState, passkey: passkey as 'ready' | 'unsupported' };
  },
);

When('the sign-in options are planned', (world: SignInWorld) => {
  if (!world.detection) throw new Error('describe the page first');
  world.plan = planSignIn(world.detection);
});

Then('the list is {string}', (world: SignInWorld, expected: string) => {
  expect(plan(world).shown.map((option) => `${option.method}:${option.emphasis}`).join(', ')).toBe(expected);
});

Then('the other options are {string}', (world: SignInWorld, expected: string) => {
  expect(plan(world).others.map((option: SignInOption) => `${option.method}:${option.link?.kind}`).join(', ')).toBe(expected);
  expect(plan(world).others.every((option) => !option.usable)).toBe(true);
});

Then('the extension row is disabled with an info link', (world: SignInWorld) => {
  const extension = plan(world).shown.find((option) => option.method === 'extension');
  expect(extension?.usable).toBe(false);
  expect(extension?.link?.kind).toBe('info');
});
