import type { NoticeKind, NotificationPriority, ShellNotice } from '@kernlize/kernel';
import type { NoticeStore } from './notice-store.svelte';

/** The notices kernl.run's shell raises itself, declared to the kernel so the person can choose where each shows (D-081). */
export const SHELL_NOTICE_KINDS: readonly NoticeKind[] = Object.freeze([
  Object.freeze({ id: 'shell.applet-stopped', label: 'Stopped applets', defaultPriority: 'high' as NotificationPriority }),
  Object.freeze({ id: 'shell.sign-in-failed', label: 'Sign-in problems' }),
  Object.freeze({ id: 'shell.problem', label: 'Things that could not be done' }),
  Object.freeze({ id: 'shell.file-ready', label: 'Files ready to save' }),
]);

/** One of the shell's own notice kinds. */
export type ShellNoticeKind = 'shell.applet-stopped' | 'shell.sign-in-failed' | 'shell.problem' | 'shell.file-ready';

/** Where the shell's own notices go: the kernel once it is up, the toasts before. */
export interface ShellNotifier {
  /** Send notices through this shell from now on. */
  attach(kernl: { notify(notice: ShellNotice): unknown } | undefined): void;
  raise(kind: ShellNoticeKind, notice: Omit<ShellNotice, 'kind'>): void;
}

/**
 * The one path the shell's own notices take (D-081): through `kernl.notify`, so the person's
 * notification settings apply, or as a toast while no shell is up, such as a failed start.
 *
 * @param notices - The toasts for the time before the shell is up.
 * @returns The notifier.
 */
export function createShellNotifier(notices: Pick<NoticeStore, 'push'>): ShellNotifier {
  let kernl: { notify(notice: ShellNotice): unknown } | undefined;
  return {
    attach(next) {
      kernl = next;
    },
    raise(kind, notice) {
      if (kernl) {
        kernl.notify({ ...notice, kind });
        return;
      }
      notices.push({ title: notice.title, ...(notice.body === undefined ? {} : { body: notice.body }), ...(notice.windowId === undefined ? {} : { windowId: notice.windowId }), tone: 'warning' });
    },
  };
}
