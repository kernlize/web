import type { AppletPointer, StackMember } from './contract';
import { abbreviate } from './contract';
import { hostOf } from './servers';
import { isStackPointer } from './stack-link';

/** What a `?open=` link names, read before any lookup runs (D-096). */
export interface OpenLinkTarget {
  readonly kind: 'applet' | 'stack';
  readonly pointer: AppletPointer;
  /** The manifest's `d`, the stack's `d`, a built-in's id, or empty for a pinned version or a root applet. */
  readonly identifier: string;
  /** The publisher the link names, when it names one. */
  readonly publisher?: string | undefined;
  /** Relays the link hints; the shell's own relays follow. */
  readonly relays: readonly string[];
  /** A pinned event address rather than a mutable address. */
  readonly pinned: boolean;
  /** An applet that comes with the shell, fetched from nowhere. */
  readonly builtin: boolean;
}

/**
 * Read a decoded address into what the loading screen can show before the lookup answers.
 *
 * @param pointer - The address `kernl.decodePointer` read.
 * @returns The kind, name, publisher and relay hints the link carries.
 * @example
 * ```ts
 * openLinkTarget({ kind: 'address', pubkey, identifier: 'chat', eventKind: 35129, relays: [] });
 * // { kind: 'applet', identifier: 'chat', publisher: pubkey, relays: [], pinned: false, builtin: false, pointer }
 * ```
 */
export function openLinkTarget(pointer: AppletPointer): OpenLinkTarget {
  if (isStackPointer(pointer)) {
    return { kind: 'stack', pointer, identifier: pointer.identifier, publisher: pointer.pubkey, relays: pointer.relays, pinned: false, builtin: false };
  }
  if (pointer.kind === 'builtin') {
    return { kind: 'applet', pointer, identifier: pointer.id, publisher: undefined, relays: pointer.relays, pinned: false, builtin: true };
  }
  if (pointer.kind === 'event') {
    return { kind: 'applet', pointer, identifier: '', publisher: pointer.author, relays: pointer.relays, pinned: true, builtin: false };
  }
  return { kind: 'applet', pointer, identifier: pointer.identifier, publisher: pointer.pubkey, relays: pointer.relays, pinned: false, builtin: false };
}

/**
 * Decode an address for the loading screen, or nothing when it is not one.
 *
 * @param address - The text from `?open=` or an address field.
 * @param decode - The shell's pointer decoder.
 * @returns The target, or undefined when the text is not an applet or stack address.
 * @example
 * ```ts
 * readOpenLink('not an address', decodePointer); // undefined
 * ```
 */
export function readOpenLink(address: string, decode: (input: string) => AppletPointer): OpenLinkTarget | undefined {
  try {
    return openLinkTarget(decode(address));
  } catch {
    return undefined;
  }
}

/**
 * The name the loading screen gives the target: a manifest's `d`, a stack's `d`, a pinned version
 * or a root applet, or a built-in's id.
 *
 * @param target - What {@link openLinkTarget} read.
 * @returns The plain words for the target.
 * @example
 * ```ts
 * openLinkName(target); // 'chat', 'Pinned applet', 'Root applet' or 'Stack'
 * ```
 */
export function openLinkName(target: OpenLinkTarget): string {
  if (target.identifier !== '') return target.identifier;
  if (target.kind === 'stack') return 'Stack';
  if (target.pinned) return 'Pinned applet';
  return 'Root applet';
}

/**
 * The relay hints a link names, by host, or undefined when it names none.
 *
 * @param relays - Relay addresses from the decoded pointer.
 * @returns The hosts joined for one line, or undefined when there are none.
 * @example
 * ```ts
 * relayHintWords(['wss://relay.example.org']); // 'relay.example.org'
 * relayHintWords([]); // undefined
 * ```
 */
export function relayHintWords(relays: readonly string[]): string | undefined {
  return relays.length === 0 ? undefined : relays.map(hostOf).join(', ');
}

/**
 * What one applet in a stack is called while it is checked: the title once it has been found,
 * otherwise its manifest's `d`, or the short publisher for a root applet.
 *
 * @param member - The stack member.
 * @param title - The verified applet's title, once its lookup answered.
 * @returns The name for the loading screen's member list.
 * @example
 * ```ts
 * stackMemberWords(member, 'Notes'); // 'Notes'
 * stackMemberWords(member); // 'chat' or 'abcd1234…wxyz'
 * ```
 */
export function stackMemberWords(member: Pick<StackMember, 'identifier' | 'pubkey'>, title?: string): string {
  if (title !== undefined) return title;
  return member.identifier === '' ? abbreviate(member.pubkey) : member.identifier;
}
