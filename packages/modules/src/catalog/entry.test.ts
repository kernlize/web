import { describe, expect, test } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'applesauce-core/helpers';
import type { NostrEvent } from '@napplet/core';
import { toCatalogEntry } from './entry.js';

const key = generateSecretKey();
const iconHash = 'ab'.repeat(32);
const server = 'https://blossom.example';

const sign = (tags: string[][]): NostrEvent => finalizeEvent({ kind: 35129, tags, content: 'An applet.', created_at: 1_700_000_000 }, key) as NostrEvent;

/** A manifest in the legacy shape: path tags and an aggregate `x`, which kehto parses without its icon. */
const legacy = (...extra: string[][]): NostrEvent =>
  sign([['d', 'toy-rocket'], ['x', 'cd'.repeat(32), 'aggregate'], ['path', '/index.html', 'ef'.repeat(32)], ['server', server], ...extra]);

const iconUrl = (event: NostrEvent): string | undefined => toCatalogEntry(event)?.iconUrl;

describe('a legacy manifest icon', () => {
  test('is read from its icon tag', () => {
    expect(iconUrl(legacy(['icon', iconHash, 'image/png']))).toBe(`${server}/${iconHash}`);
  });

  test('is read for every supported image type', () => {
    expect(iconUrl(legacy(['icon', iconHash, 'image/jpeg']))).toBe(`${server}/${iconHash}`);
    expect(iconUrl(legacy(['icon', iconHash, 'image/webp']))).toBe(`${server}/${iconHash}`);
  });

  test('is absent without a server to fetch it from', () => {
    const event = sign([['d', 'no-server'], ['x', 'cd'.repeat(32), 'aggregate'], ['path', '/index.html', 'ef'.repeat(32)], ['icon', iconHash, 'image/png']]);
    expect(iconUrl(event)).toBeUndefined();
  });

  test.each([
    ['two declarations', [['icon', iconHash, 'image/png'], ['icon', iconHash, 'image/jpeg']]],
    ['a declaration without a hash', [['icon']]],
    ['a declaration without a MIME type', [['icon', iconHash]]],
    ['a hash that is not 64 lowercase hex characters', [['icon', iconHash.toUpperCase(), 'image/png']]],
    ['an unsupported image type', [['icon', iconHash, 'image/svg+xml']]],
  ])('is ignored with %s', (_case, tags) => {
    expect(iconUrl(legacy(...(tags as string[][])))).toBeUndefined();
  });
});

describe('a current manifest icon', () => {
  test('comes from the parsed manifest', () => {
    const event = sign([['d', 'current'], ['x', 'cd'.repeat(32)], ['server', server], ['icon', iconHash, 'image/png']]);
    expect(iconUrl(event)).toBe(`${server}/${iconHash}`);
  });
});
