import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The two places that may push a toast directly: the host's fallback when no module draws notifications, and the notifier before the shell is up (D-081). */
const ALLOWED = new Set(['host.ts', 'shell-notices.ts']);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

describe('the one path for notices', () => {
  it('leaves toasts to the notifier: no other shell code pushes one directly', () => {
    const root = import.meta.dirname;
    const offenders = sources(root).filter((path) => !ALLOWED.has(relative(root, path)) && readFileSync(path, 'utf8').includes('notices.push('));
    expect(offenders.map((path) => relative(root, path))).toEqual([]);
  });
});
