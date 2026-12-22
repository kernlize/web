import { describe, expect, test } from 'vitest';
import type { AppletPointer, AppletStack, StackMember } from './contract';
import { entryPointsOf, isStackPointer, stackAddress, stackLink, stackPointerOf } from './stack-link';

const PUBLISHER = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

const stackPointer: AppletPointer = { kind: 'address', pubkey: PUBLISHER, identifier: 'napplets', eventKind: 30267, relays: ['wss://relay.napplet.soy'] };
const appletAddress: AppletPointer = { kind: 'address', pubkey: PUBLISHER, identifier: 'chat', eventKind: 35129, relays: [] };
const rootedApplet: AppletPointer = { kind: 'address', pubkey: PUBLISHER, identifier: '', eventKind: 15129, relays: [] };
const eventPointer: AppletPointer = { kind: 'event', id: 'c'.repeat(64), relays: [] };
const builtin: AppletPointer = { kind: 'builtin', id: 'messages', relays: [] };

const member = (identifier: string, start: boolean): StackMember => ({
  ref: `35129:${OTHER}:${identifier}`,
  catalogId: `nip5d:35129:${OTHER}:${identifier}`,
  pubkey: OTHER,
  identifier,
  eventKind: 35129,
  relays: [],
  start,
});

const stack = (members: readonly StackMember[]): AppletStack => ({ id: `${PUBLISHER}:napplets`, identifier: 'napplets', title: 'Rocket Stack', description: '', publisher: PUBLISHER, members, publishedAt: 1_790_000_000 });

describe('isStackPointer', () => {
  test('a set address names a stack, whatever the address carries', () => {
    expect(isStackPointer(stackPointer)).toBe(true);
  });

  test('an applet’s address, a pinned event and a built-in are not stacks', () => {
    expect(isStackPointer(appletAddress)).toBe(false);
    expect(isStackPointer(rootedApplet)).toBe(false);
    expect(isStackPointer(eventPointer)).toBe(false);
    expect(isStackPointer(builtin)).toBe(false);
  });
});

describe('stackPointerOf', () => {
  test('hands the publisher, the d and the link’s relay hints to the stacks module', () => {
    expect(stackPointerOf({ kind: 'address', pubkey: PUBLISHER, identifier: 'napplets', eventKind: 30267, relays: ['wss://one.test'] })).toEqual({
      pubkey: PUBLISHER,
      identifier: 'napplets',
      relays: ['wss://one.test'],
    });
  });
});

describe('entryPointsOf', () => {
  test('opens the applets its publisher marked to start, in the stack’s order', () => {
    const marked = [member('toy-rocket', true), member('grid', false), member('notes', true)];
    expect(entryPointsOf(stack(marked)).map((entry) => entry.identifier)).toEqual(['toy-rocket', 'notes']);
  });

  test('opens every member when the publisher marked none', () => {
    const plain = [member('toy-rocket', false), member('notes', false)];
    expect(entryPointsOf(stack(plain)).map((entry) => entry.identifier)).toEqual(['toy-rocket', 'notes']);
  });

  test('a stack with no applet in it opens nothing', () => {
    expect(entryPointsOf(stack([]))).toEqual([]);
  });
});

describe('stackAddress', () => {
  test('is the kind a stack is published under and the stack’s own id', () => {
    expect(stackAddress(stack([]))).toBe(`30267:${PUBLISHER}:napplets`);
  });
});

describe('stackLink', () => {
  test('is the shell’s app page with the address in `?open=`, ready to paste', () => {
    expect(stackLink(stack([]), 'https://kernl.run')).toBe(`https://kernl.run/app/?open=30267%3A${PUBLISHER}%3Anapplets`);
  });

  test('a `d` holding anything still makes a link that reads back as the same address', () => {
    const odd: AppletStack = { ...stack([]), id: `${PUBLISHER}:rocket & co/notes`, identifier: 'rocket & co/notes' };
    const link = new URL(stackLink(odd, 'https://kernl.run'));
    expect(link.pathname).toBe('/app/');
    expect(link.searchParams.get('open')).toBe(stackAddress(odd));
  });
});
