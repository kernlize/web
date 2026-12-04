import { describe, expect, it, vi } from 'vitest';
import type { AppletSummary } from './contract';
import { IntentReviewQueue } from './intent-review-queue';

const review = (sourceWindowId: string | undefined, catalogId: string, start = async () => 'handler') => ({
  sourceWindowId,
  target: { manifest: { catalogId } } as AppletSummary,
  start,
});

function pendingStart() {
  const { promise, resolve } = Promise.withResolvers<string>();
  return { start: vi.fn((_apply: () => void, _active: () => boolean) => promise), resolve };
}

const apply = () => {};

describe('IntentReviewQueue', () => {
  it('deduplicates the pair of the source window and handler catalog id', async () => {
    const queue = new IntentReviewQueue();
    const first = queue.ask(review('notes', 'profiles'));
    await expect(queue.ask(review('notes', 'profiles'))).resolves.toBeUndefined();
    const anotherSource = queue.ask(review('messages', 'profiles'));
    const anotherTarget = queue.ask(review('notes', 'search'));

    expect(queue.current).toMatchObject({ sourceWindowId: 'notes', target: { manifest: { catalogId: 'profiles' } } });
    queue.cancel();
    await expect(first).resolves.toBeUndefined();
    expect(queue.current).toMatchObject({ sourceWindowId: 'messages' });
    queue.cancel();
    await expect(anotherSource).resolves.toBeUndefined();
    expect(queue.current?.target.manifest.catalogId).toBe('search');
    queue.clear();
    await expect(anotherTarget).resolves.toBeUndefined();
  });

  it('caps the number of pending requests at sixteen, freeing a place when one is answered', async () => {
    const queue = new IntentReviewQueue();
    const waiting = Array.from({ length: 16 }, (_, index) => queue.ask(review(`source-${index}`, 'profiles')));
    await expect(queue.ask(review('extra', 'profiles'))).resolves.toBeUndefined();
    queue.cancel();
    const next = queue.ask(review('extra', 'profiles'));
    for (let index = 1; index < 16; index++) queue.cancel();
    expect(queue.current?.sourceWindowId).toBe('extra');
    await queue.confirm(queue.current!, apply);
    await expect(next).resolves.toBe('handler');
    await expect(Promise.all(waiting)).resolves.toEqual(Array(16).fill(undefined));
    expect(queue.current).toBeUndefined();
    queue.cancel();
  });

  it('refuses cancellation and duplicate confirmation while the current review is starting', async () => {
    const queue = new IntentReviewQueue();
    const { start, resolve } = pendingStart();
    const waiting = queue.ask({ ...review('notes', 'profiles'), start });
    const current = queue.current!;
    const confirming = queue.confirm(current, apply);

    expect(queue.busy).toBe(true);
    queue.cancel();
    await queue.confirm(current, apply);
    expect(queue.current).toBe(current);
    expect(start).toHaveBeenCalledTimes(1);
    resolve('profiles');
    await confirming;
    await expect(waiting).resolves.toBe('profiles');
    expect(queue.busy).toBe(false);
    await queue.confirm(current, apply);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('withdraws closed sources, with or without a start in flight, and keeps independent reviews', async () => {
    const queue = new IntentReviewQueue();
    const { start, resolve } = pendingStart();
    const closed = queue.ask({ ...review('closed', 'profiles'), start });
    const confirming = queue.confirm(queue.current!, apply);
    const next = pendingStart();
    const open = queue.ask({ ...review('open', 'profiles'), start: next.start });
    const closedSecond = queue.ask(review('closed', 'search'));
    const shell = queue.ask(review(undefined, 'profiles'));
    queue.retain((source) => source === 'open');

    await expect(Promise.all([closed, closedSecond])).resolves.toEqual([undefined, undefined]);
    expect(start.mock.calls[0]?.[1]()).toBe(false);
    expect(queue.current?.sourceWindowId).toBe('open');
    expect(queue.busy).toBe(false);
    const nextConfirming = queue.confirm(queue.current!, apply);
    resolve('late');
    await confirming;
    expect(queue.busy).toBe(true);
    next.resolve('handler');
    await nextConfirming;
    await expect(open).resolves.toBe('handler');
    expect(queue.current?.sourceWindowId).toBeUndefined();
    expect(queue.current?.target.manifest.catalogId).toBe('profiles');
    queue.clear();
    await expect(shell).resolves.toBeUndefined();
  });

  it('keeps a failed review open for the person to retry or cancel', async () => {
    const queue = new IntentReviewQueue();
    const failure = new Error('denied:required-permissions');
    const waiting = queue.ask(review('notes', 'profiles', async () => { throw failure; }));
    const current = queue.current!;
    await expect(queue.confirm(current, apply)).rejects.toBe(failure);
    expect(queue.current).toBe(current);
    expect(queue.busy).toBe(false);
    queue.cancel();
    await expect(waiting).resolves.toBeUndefined();
  });
});
