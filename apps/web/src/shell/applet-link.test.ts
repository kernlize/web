import { describe, expect, it } from 'vitest';
import { alreadyGranted } from './applet-link';
import type { AppletSummary, GrantRecord, InstalledApplet } from './contract';

const target = { title: 'Routstr Stats', identity: { dTag: 'stats', hash: 'new' }, manifest: { catalogId: 'stats', archetypes: [] }, requires: ['outbox'] } as unknown as AppletSummary;

describe('installed applet links', () => {
  const standing = { domains: ['outbox'], withheld: [], blocked: false } as unknown as GrantRecord;
  function has(hash: string | undefined, grant: GrantRecord | undefined, offered = true, catalogId = 'stats', baseline = false, applet = target) {
    const kernl = {
      intents: { installed: () => [{ catalogId, artifactHash: hash } as InstalledApplet] },
      grants: { get: () => grant, baselineDomains: () => baseline ? ['outbox'] : [], availableDomains: () => offered ? ['outbox'] : [] },
    };
    return alreadyGranted(kernl, applet);
  }
  it('matches the catalog, artifact and grants, including availability and withheld permissions', () => {
    expect(has('new', standing)).toBe(true);
    expect(has('new', { ...standing, domains: [] }, true, 'stats', true)).toBe(true);
    expect(has(undefined, standing)).toBe(false);
    expect(has('old', standing)).toBe(false);
    expect(has('new', standing, true, 'another')).toBe(false);
    expect(has('new', undefined)).toBe(false);
    expect(has('new', { ...standing, blocked: true })).toBe(false);
    expect(has('new', { ...standing, withheld: ['outbox'] })).toBe(false);
    expect(has('new', { ...standing, domains: [] })).toBe(false);
    expect(has('new', standing, false)).toBe(false);
    expect(has('new', standing, true, 'stats', false, { ...target, manifest: { ...target.manifest, archetypes: [{} as AppletSummary['manifest']['archetypes'][number]] } })).toBe(false);
  });
});
