import { expect } from 'vitest';
import { Then, When, type DataTable } from 'quickpickle';
import { createGuardConfig, describeMitigations, type DefaultGuardProfile, type MitigationDescription } from '@kernlize/guard';
import { scratch, type GuardWorld } from './world.js';

const PROTOCOL_WORDS = /nostr|nip|relay|napplet|pubkey|npub/i;

function mitigations(world: GuardWorld) {
  const { mitigations } = scratch(world);
  if (!mitigations) throw new Error('describe the mitigations first');
  return mitigations;
}

function mitigation(world: GuardWorld, id: string) {
  const found = mitigations(world).find((entry) => entry.id === id);
  if (!found) throw new Error(`no mitigation ${id}`);
  return found;
}

When('the guard describes the mitigations for the {string} profile', (world: GuardWorld, profile: DefaultGuardProfile) => {
  scratch(world).mitigations = describeMitigations(createGuardConfig(profile));
});

Then('the guard describes {int} mitigations', (world: GuardWorld, count: number) => {
  expect(mitigations(world)).toHaveLength(count);
});

Then('every guard mitigation is enabled', (world: GuardWorld) => {
  expect(mitigations(world).every((entry) => entry.enabled)).toBe(true);
});

Then('the guard mitigations are listed in this order:', (world: GuardWorld, table: DataTable) => {
  const listed = mitigations(world).map(({ id, provider }) => ({ id, provider }));
  expect(listed).toEqual(table.hashes());
});

Then('no guard mitigation names a protocol', (world: GuardWorld) => {
  for (const entry of mitigations(world)) {
    expect(`${entry.title} ${entry.summary} ${entry.limit ?? ''}`).not.toMatch(PROTOCOL_WORDS);
  }
});

Then('the guard mitigation {string} has limit {string}', (world: GuardWorld, id: string, limit: string) => {
  expect(mitigation(world, id).limit).toBe(limit);
});

Then('the guard mitigation {string} has no limit', (world: GuardWorld, id: string) => {
  expect(mitigation(world, id).limit).toBeUndefined();
});

Then('the guard mitigations {string} never claim to hold, queue or pause', (world: GuardWorld, ids: string) => {
  for (const id of ids.split(',')) {
    const { title, summary } = mitigation(world, id);
    expect(`${title} ${summary}`).not.toMatch(/\b(held until|are held|queued|wait their turn|paused)\b/i);
  }
});

Then('the guard mitigations {string} say they refuse and never that they only report', (world: GuardWorld, ids: string) => {
  for (const id of ids.split(',')) {
    const { summary } = mitigation(world, id);
    expect(summary).toMatch(/\brefuse[sd]?\b/);
    expect(summary).not.toMatch(/\b(reported|not refused|recorded, not|not held back)\b/i);
  }
});

Then('the guard mitigation {string} is titled {string}', (world: GuardWorld, id: string, title: string) => {
  expect(mitigation(world, id).title).toBe(title);
});

Then('the guard mitigation {string} says {string}', (world: GuardWorld, id: string, summary: string) => {
  expect(mitigation(world, id).summary).toBe(summary);
});

When('the guard describes the mitigations with the guard off', (world: GuardWorld) => {
  scratch(world).mitigations = describeMitigations(null);
});

function scoped(world: GuardWorld, scope: MitigationDescription['scope']): readonly MitigationDescription[] {
  return mitigations(world).filter((entry) => entry.scope === scope);
}

Then('the guard mitigations of scope {string} are {string}', (world: GuardWorld, scope: MitigationDescription['scope'], list: string) => {
  expect(scoped(world, scope).map(({ id }) => id)).toEqual(list.split(',').map((id) => id.trim()));
});

Then('every guard mitigation of scope {string} states its limit', (world: GuardWorld, scope: MitigationDescription['scope']) => {
  for (const entry of scoped(world, scope)) expect(entry.limit).toBeTruthy();
});

Then('no guard mitigation of scope {string} states a limit', (world: GuardWorld, scope: MitigationDescription['scope']) => {
  for (const entry of scoped(world, scope)) expect(entry.limit).toBeUndefined();
});

Then('no guard mitigation of scope {string} is enabled or states a limit', (world: GuardWorld, scope: MitigationDescription['scope']) => {
  for (const entry of scoped(world, scope)) {
    expect(entry.enabled).toBe(false);
    expect(entry).not.toHaveProperty('limit');
  }
});

Then('every guard mitigation of scope {string} is enabled', (world: GuardWorld, scope: MitigationDescription['scope']) => {
  expect(scoped(world, scope).every((entry) => entry.enabled)).toBe(true);
});
