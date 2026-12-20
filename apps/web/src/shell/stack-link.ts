import { STACK_KIND, type StackPointer } from '@kernlize/modules/stacks';
import type { AppletPointer, AppletStack, StackMember } from './contract';

/** An address that names a stack: the one shape {@link isStackPointer} narrows to. */
export type StackAddress = Extract<AppletPointer, { kind: 'address' }> & { readonly eventKind: typeof STACK_KIND };

/**
 * Whether a decoded address names a stack rather than an applet.
 *
 * A stack is a NIP-51 app curation set, kind `30267`, so its address is a
 * coordinate like any other and `decodePointer` reads it without knowing what
 * it is. The kind is the only thing that tells the two apart: pasting a stack's
 * address must not look up a manifest at it (D-093).
 *
 * @param pointer - A decoded address.
 * @returns True when the address is a stack's.
 * @example
 * ```ts
 * isStackPointer({ kind: 'address', pubkey, identifier: 'napplets', eventKind: 30267, relays: [] }); // true
 * isStackPointer({ kind: 'address', pubkey, identifier: 'chat', eventKind: 35129, relays: [] }); // false
 * ```
 */
export function isStackPointer(pointer: AppletPointer): pointer is StackAddress {
  return pointer.kind === 'address' && pointer.eventKind === STACK_KIND;
}

/**
 * The address a stack link carries, in the shape the stacks module looks one up
 * by: its publisher, its `d`, and any relay hints the link named.
 *
 * @param pointer - An address {@link isStackPointer} accepted.
 * @returns The pointer the stacks module takes.
 * @example
 * ```ts
 * stackPointerOf(pointer); // { pubkey: '…', identifier: 'napplets', relays: ['wss://relay.napplet.soy'] }
 * ```
 */
export function stackPointerOf(pointer: StackAddress): StackPointer {
  return { pubkey: pointer.pubkey, identifier: pointer.identifier, relays: pointer.relays };
}

/**
 * The address a person can hand to someone else to open a stack: the kind a
 * stack is published under and the stack's own id, which is its publisher and
 * `d`.
 *
 * @param stack - The stack, resolved and signed.
 * @returns The address `/app/?open=` takes.
 * @example
 * ```ts
 * stackAddress(stack); // '30267:1b8b…:napplets'
 * ```
 */
export function stackAddress(stack: AppletStack): string {
  return `${STACK_KIND}:${stack.id}`;
}

/**
 * The link that opens a stack, whole and ready to paste, so nobody has to
 * assemble the query themselves. Encoded once, because a `d` may hold anything.
 *
 * @param stack - The stack, resolved and signed.
 * @param origin - The shell's origin, as `location.origin` gives it.
 * @returns The link, with the stack's address in `?open=`.
 * @example
 * ```ts
 * stackLink(stack, 'https://kernl.run'); // 'https://kernl.run/app/?open=30267%3A1b8b…%3Anapplets'
 * ```
 */
export function stackLink(stack: AppletStack, origin: string): string {
  return `${origin}/app/?open=${encodeURIComponent(stackAddress(stack))}`;
}

/**
 * The applets a stack opens by default: the ones its publisher marked with a
 * `start` tag, or every member when it marked none (D-073).
 *
 * One rule, called by the Stacks tab and by a stack's link, so a link cannot
 * tick an applet the tab would leave installed and dormant.
 *
 * @param stack - The stack, resolved and signed.
 * @returns The members to open, in the stack's order.
 * @example
 * ```ts
 * entryPointsOf(stack).map((member) => member.identifier); // ['toy-rocket']
 * ```
 */
export function entryPointsOf(stack: AppletStack): readonly StackMember[] {
  const marked = stack.members.filter((member) => member.start);
  return marked.length > 0 ? marked : stack.members;
}
