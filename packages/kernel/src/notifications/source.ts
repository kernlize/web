import type { MountedApplet } from '../applets/mount.js';
import { MESSAGES_DOMAIN } from '../grants/message-isolation.js';
import type { AppletSource } from './types.js';

/**
 * The applet a window runs, as a notification's source: the kernel's word for it, never the
 * applet's (D-081). Its key follows the applet across versions; its hash is the exact code.
 *
 * @param windowId - The window.
 * @param handle - What the window runs, or undefined when it runs nothing.
 * @returns The source, or undefined.
 * @example
 * ```ts
 * appletSourceOf('w1', handles.get('w1'))?.applet.key; // '<publisher>:<dTag>'
 * ```
 */
export function appletSourceOf(windowId: string, handle: Pick<MountedApplet, 'summary' | 'domains'> | undefined): AppletSource | undefined {
  if (!handle) return undefined;
  const { summary } = handle;
  const key = summary.builtin ? `builtin:${summary.identity.dTag}` : `${summary.publisher}:${summary.identity.dTag}`;
  return { origin: 'applet', windowId, applet: { key, title: summary.title, dTag: summary.identity.dTag, hash: summary.identity.hash }, sealed: handle.domains.includes(MESSAGES_DOMAIN) };
}
