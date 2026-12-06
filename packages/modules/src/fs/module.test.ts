import { describe, expect, it } from 'vitest';
import type { KernelContext } from '@kernlize/kernel';
import { fsModule } from '../modules/fs.js';

describe('the files module', () => {
  it('finds no files in a page without the origin-private file system, and offers none', async () => {
    const items = new Map<string, string>([['kernl:fs:enabled:v1', 'on']]);
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) };
    const instance = fsModule().setup({ storage } as unknown as KernelContext);
    expect(instance.services).toEqual({});
    expect(instance.api).toMatchObject({ supported: false, offered: false });
    await expect(instance.api!.list('/files')).rejects.toMatchObject({ code: 'io-error' });
    instance.dispose?.();
  });
});
