import { describe, expect, it } from 'vitest';
import type { KernelContext } from '@kernlize/kernel';
import { fsModule } from '../modules/fs.js';

describe('the files module', () => {
  it('serves the domain in a page without the origin-private file system, with no shared files to keep', async () => {
    const items = new Map<string, string>([['kernl:fs:enabled:v1', 'on']]);
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) };
    const instance = fsModule().setup({ storage } as unknown as KernelContext);
    expect(Object.keys(instance.services ?? {})).toEqual(['fs']);
    expect(instance.api).toMatchObject({ supported: false });
    expect(instance.api!.enabled()).toBe(true);
    await expect(instance.api!.list('/files')).rejects.toMatchObject({ code: 'io-error' });
    instance.dispose?.();
  });
});
