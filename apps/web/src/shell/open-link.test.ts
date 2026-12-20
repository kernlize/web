import { describe, expect, test } from 'vitest';
import type { AppletPointer } from './contract';
import { openLinkName, openLinkTarget, readOpenLink, relayHintWords, stackMemberWords } from './open-link';

const PUBLISHER = 'a'.repeat(64);

describe('openLinkTarget', () => {
  test('reads an applet address, a stack address, a pinned event and a built-in', () => {
    expect(openLinkTarget({ kind: 'address', pubkey: PUBLISHER, identifier: 'chat', eventKind: 35129, relays: ['wss://relay.example.org'] })).toEqual({
      kind: 'applet',
      pointer: { kind: 'address', pubkey: PUBLISHER, identifier: 'chat', eventKind: 35129, relays: ['wss://relay.example.org'] },
      identifier: 'chat',
      publisher: PUBLISHER,
      relays: ['wss://relay.example.org'],
      pinned: false,
      builtin: false,
    });
    expect(openLinkTarget({ kind: 'address', pubkey: PUBLISHER, identifier: 'basics', eventKind: 30267, relays: [] })).toMatchObject({
      kind: 'stack',
      identifier: 'basics',
      publisher: PUBLISHER,
      pinned: false,
      builtin: false,
    });
    expect(openLinkTarget({ kind: 'event', id: 'c'.repeat(64), relays: [] })).toMatchObject({ kind: 'applet', identifier: '', publisher: undefined, pinned: true, builtin: false });
    expect(openLinkTarget({ kind: 'builtin', id: 'messages', relays: [] })).toMatchObject({ kind: 'applet', identifier: 'messages', publisher: undefined, pinned: false, builtin: true });
  });
});

describe('readOpenLink', () => {
  test('decodes an address and returns nothing for text that is not one', () => {
    const pointer: AppletPointer = { kind: 'address', pubkey: PUBLISHER, identifier: 'chat', eventKind: 35129, relays: [] };
    expect(readOpenLink('chat', () => pointer)?.identifier).toBe('chat');
    expect(readOpenLink('not an address', () => { throw new Error('invalid:pointer'); })).toBeUndefined();
  });
});

describe('openLinkName', () => {
  test('names the manifest, stack, pinned version, root applet and built-in', () => {
    const target = (pointer: AppletPointer) => openLinkTarget(pointer);
    expect(openLinkName(target({ kind: 'address', pubkey: PUBLISHER, identifier: 'chat', eventKind: 35129, relays: [] }))).toBe('chat');
    expect(openLinkName(target({ kind: 'address', pubkey: PUBLISHER, identifier: 'basics', eventKind: 30267, relays: [] }))).toBe('basics');
    expect(openLinkName(target({ kind: 'address', pubkey: PUBLISHER, identifier: '', eventKind: 30267, relays: [] }))).toBe('Stack');
    expect(openLinkName(target({ kind: 'event', id: 'c'.repeat(64), relays: [] }))).toBe('Pinned applet');
    expect(openLinkName(target({ kind: 'address', pubkey: PUBLISHER, identifier: '', eventKind: 15129, relays: [] }))).toBe('Root applet');
    expect(openLinkName(target({ kind: 'builtin', id: 'messages', relays: [] }))).toBe('messages');
  });
});

describe('relayHintWords', () => {
  test('shows each hinted relay by host and nothing when there are none', () => {
    expect(relayHintWords(['wss://relay.example.org', 'wss://two.example.org:8443/path'])).toBe('relay.example.org, two.example.org:8443');
    expect(relayHintWords([])).toBeUndefined();
  });
});

describe('stackMemberWords', () => {
  test('prefers the verified title, then the d, then the short publisher of a root applet', () => {
    expect(stackMemberWords({ identifier: 'chat', pubkey: PUBLISHER }, 'Notes')).toBe('Notes');
    expect(stackMemberWords({ identifier: 'chat', pubkey: PUBLISHER })).toBe('chat');
    expect(stackMemberWords({ identifier: '', pubkey: PUBLISHER })).toBe(`${PUBLISHER.slice(0, 8)}…${PUBLISHER.slice(-4)}`);
  });
});
