import type { KernlHost } from '../types.js';
import type { NotificationSink } from './types.js';

/**
 * The sink a shell without a notifications module uses: every notification is drawn by
 * `KernlHost.notify`, an applet's as `info` and the shell's own as `warning`, as before D-081.
 * Nothing is kept, so withdrawing, badges and kinds do nothing, and no applet is granted permission.
 *
 * @param host - The host whose `notify` draws them.
 * @returns The sink.
 * @example
 * ```ts
 * const sink = createHostSink({ notify: (notice) => console.log(notice.title) });
 * ```
 */
export function createHostSink(host: Pick<KernlHost, 'notify'>): NotificationSink {
  return {
    present(notification) {
      const { source, title, body } = notification;
      host.notify({
        title,
        ...(body === undefined ? {} : { body }),
        ...(source.windowId === undefined ? {} : { windowId: source.windowId }),
        tone: source.origin === 'applet' ? 'info' : 'warning',
      });
    },
    withdraw: () => undefined,
    badge: () => undefined,
    registerKind: () => undefined,
    requestPermission: () => Promise.resolve(false),
    release: () => undefined,
  };
}
