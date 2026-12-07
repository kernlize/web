import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShellNotice } from '@kernlize/kernel';
import { createDeviceSaves, SAVE_SETTLE_MS } from './device-saves';

describe('files saved in a browser with no save picker', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('offers one Save once the writes settle, and saves the whole file when pressed', async () => {
    const notices: Array<Omit<ShellNotice, 'kind'>> = [];
    const downloads: Array<{ name: string; text: string }> = [];
    const saves = createDeviceSaves({ raise: (notice) => void notices.push(notice), download: (name, bytes) => void downloads.push({ name, text: new TextDecoder().decode(bytes) }) });
    const file = saves.create('export.csv', 'w1');
    for (const [chunk, keep] of [['one,', false], ['two,', true], ['three', true]] as const) {
      const writable = await file.createWritable({ keepExistingData: keep });
      await writable.seek((await file.getFile()).size);
      await writable.write(new TextEncoder().encode(chunk));
      await writable.close();
      vi.advanceTimersByTime(SAVE_SETTLE_MS - 1);
    }
    expect(notices).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(notices).toEqual([expect.objectContaining({ title: 'export.csv is ready', windowId: 'w1', actions: [{ id: 'save', label: 'Save' }] })]);
    expect(downloads).toEqual([]);
    notices[0]!.onAction!('save');
    await vi.waitFor(() => expect(downloads).toEqual([{ name: 'export.csv', text: 'one,two,three' }]));
  });
});
