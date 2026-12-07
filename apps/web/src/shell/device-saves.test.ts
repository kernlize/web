import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileHandleLike } from '@kernlize/modules/fs';
import { createDeviceSaves, SAVE_SETTLE_MS, type ReadySave } from './device-saves';

async function write(file: FileHandleLike, text: string, append: boolean): Promise<void> {
  const writable = await file.createWritable({ keepExistingData: append });
  await writable.seek(append ? (await file.getFile()).size : 0);
  await writable.write(new TextEncoder().encode(text));
  await writable.close();
}

describe('files saved in a browser with no save picker', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup() {
    let ready: readonly ReadySave[] = [];
    const downloads: Array<{ name: string; text: string }> = [];
    const saves = createDeviceSaves({ onchange: (next) => (ready = next), download: (name, bytes) => void downloads.push({ name, text: new TextDecoder().decode(bytes) }) });
    return { saves, downloads, ready: () => ready };
  }

  it('offers a file once its writes settle, and saves it whole when the person asks', async () => {
    const { saves, downloads, ready } = setup();
    const file = saves.create('export.csv');
    for (const [chunk, append] of [['one,', false], ['two,', true], ['three', true]] as const) {
      await write(file, chunk, append);
      await vi.advanceTimersByTimeAsync(SAVE_SETTLE_MS - 1);
    }
    expect(ready()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(ready()).toEqual([{ id: 1, name: 'export.csv', size: 13 }]);
    expect(downloads).toEqual([]);
    await saves.save(1);
    expect(downloads).toEqual([{ name: 'export.csv', text: 'one,two,three' }]);
    expect(ready()).toEqual([]);
  });

  it('lists each file once, brings one back when it is written again, and lets the person put one aside', async () => {
    const { saves, downloads, ready } = setup();
    const first = saves.create('a.txt');
    const second = saves.create('b.txt');
    await write(first, 'a', false);
    await write(second, 'b', false);
    await vi.advanceTimersByTimeAsync(SAVE_SETTLE_MS);
    expect(ready().map((entry) => entry.name)).toEqual(['a.txt', 'b.txt']);
    saves.dismiss(1);
    expect(ready().map((entry) => entry.name)).toEqual(['b.txt']);
    await write(first, 'a again', false);
    await write(second, 'b more', false);
    await vi.advanceTimersByTimeAsync(SAVE_SETTLE_MS);
    expect(ready()).toEqual([{ id: 1, name: 'a.txt', size: 7 }, { id: 2, name: 'b.txt', size: 6 }]);
    await saves.save(99);
    expect(downloads).toEqual([]);
  });

  it('forgets every file when the session ends, even one still being written', async () => {
    const { saves, downloads, ready } = setup();
    const shown = saves.create('shown.txt');
    await write(shown, 'x', false);
    await vi.advanceTimersByTimeAsync(SAVE_SETTLE_MS);
    const late = saves.create('late.txt');
    await write(late, 'y', false);
    saves.clear();
    expect(ready()).toEqual([]);
    await vi.advanceTimersByTimeAsync(SAVE_SETTLE_MS);
    await write(shown, 'again', false);
    await vi.advanceTimersByTimeAsync(SAVE_SETTLE_MS);
    expect(ready()).toEqual([]);
    await saves.save(1);
    expect(downloads).toEqual([]);
  });
});
