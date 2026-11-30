import { lastValueFrom, of } from 'rxjs';
import { describe, expect, test } from 'vitest';
import { BUILT_IN_STORE_SHA256, BUILT_IN_STORE_WASM } from './built-in.js';
import { inlineScrollEngine } from './engines.js';
import { runScroll } from './session.js';
import type { ScrollParam } from './types.js';

const PARAMS: ScrollParam[] = [
  { name: 'limit', description: '', type: 'number', required: false },
  { name: 'publishers', description: '', type: 'string', required: false },
];
const bytes = Uint8Array.from(atob(BUILT_IN_STORE_WASM), (char) => char.charCodeAt(0));

// The store's query before it ran on a scroll, which the built-in must reproduce (packages/modules/src/catalog/fetch.ts before D-077).
describe('the built-in store scroll', () => {
  test('makes the store’s two requests', async () => {
    const run = await lastValueFrom(runScroll(() => inlineScrollEngine(), { bytes, params: PARAMS }, { limit: 500 }, () => of()));
    expect(run.state).toBe('done');
    expect(run.requests.map((request) => request.filter)).toEqual([
      { kinds: [35129, 15129], limit: 500 },
      { kinds: [5], '#k': ['35129', '15129'], limit: 500 },
    ]);
  });

  test('passes publishers through as authors', async () => {
    const publishers = ['a'.repeat(64), 'b'.repeat(64)];
    const run = await lastValueFrom(runScroll(() => inlineScrollEngine(), { bytes, params: PARAMS }, { limit: 10, publishers: publishers.join(',') }, () => of()));
    expect(run.requests.map((request) => request.filter.authors)).toEqual([publishers, publishers]);
  });

  test('has a recorded hash', () => {
    expect(BUILT_IN_STORE_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });
});
