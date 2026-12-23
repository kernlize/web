import { createAskRenderers, type AskQueue } from '@kernlize/ui-model';
import type { Ask, AskAnswer, AskRenderer, AskRenderers, KernlHost, StorageLike } from './contract';
import type { AppletLinkQueue } from './applet-link-queue.svelte';
import type { ConsentKind, ConsentQueue } from './consent-queue.svelte';
import type { FirewallQueue } from './firewall-queue.svelte';
import type { HandlerQueue } from './handler-queue.svelte';
import type { NoticeStore } from './notice-store.svelte';
import type { NotifyPermissionQueue } from './notify-queue.svelte';
import type { FilePickQueue } from './file-pick-queue.svelte';
import type { ShellNotifier } from './shell-notices';
import type { ReplyQueue } from './reply-queue.svelte';
import type { SettingsQueue } from './settings-queue.svelte';
import type { ShortcutRunner } from './shortcuts';
import { describeStop } from './stop-words';
import type { WindowStore } from './window-store.svelte';

interface HostDeps {
  readonly storage: StorageLike;
  readonly consent: Pick<ConsentQueue, 'model'>;
  readonly appletLinks: Pick<AppletLinkQueue, 'model'>;
  readonly firewall: Pick<FirewallQueue, 'model'>;
  readonly settings: Pick<SettingsQueue, 'model'>;
  readonly notices: NoticeStore;
  readonly windows: WindowStore;
  readonly handlers: Pick<HandlerQueue, 'model'>;
  readonly replies: Pick<ReplyQueue, 'model'>;
  readonly permissions: Pick<NotifyPermissionQueue, 'model'>;
  readonly picks: Pick<FilePickQueue, 'model'>;
  /** Where the shell's own notices go once the kernel is up (D-081). */
  readonly notifier: ShellNotifier;
  readonly opener: AppletOpener;
  readonly shortcuts: ShortcutRunner;
}

/**
 * How the core asks the desktop to open an applet for a request another applet made. The desktop
 * fills `open` once it is on screen; until then nothing opens and the request is reported as failed.
 */
export interface AppletOpener {
  open?: NonNullable<KernlHost['openApplet']>;
}

/** `localStorage` when the browser allows it, otherwise a page-lifetime map. */
export function pickStorage(): StorageLike {
  try {
    const probe = '__kernl_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => void memory.set(key, value),
      removeItem: (key) => void memory.delete(key),
    };
  }
}

/**
 * A view of `storage` whose keys all carry `prefix`. The preview keeps its state under its
 * own prefix, so the applets a person ran or kept in the live shell never show up in the preview,
 * which cannot open them, and what they try in the preview never follows them into the live shell.
 */
export function scopedStorage(storage: StorageLike, prefix: string): StorageLike {
  return {
    getItem: (key) => storage.getItem(prefix + key),
    setItem: (key, value) => storage.setItem(prefix + key, value),
    removeItem: (key) => storage.removeItem(prefix + key),
  };
}

/** The prefix the preview keeps its state under. */
export const PREVIEW_STORAGE_PREFIX = 'preview:';

/**
 * One renderer over the consent queue, for one of the kinds it holds.
 *
 * The four consent kinds share one queue and one dialog (#74), so the queue is typed over all four
 * while each renderer is handed the single kind it draws. The cast is the seam: the dialog answers
 * the question in front with that question's kind (D-092), which is the only one the queue hands out.
 */
function consentRenderer<K extends ConsentKind>(consent: AskQueue<ConsentKind>): AskRenderer<K> {
  return ((ask: Ask<K>) => consent.enqueue(ask as Ask<ConsentKind>) as Promise<AskAnswer<K>>) as AskRenderer<K>;
}

/** Every question the kernel puts to the person, each kind waiting in its dialog's queue (D-067, #74). */
function asksFor(deps: HostDeps): AskRenderers {
  const consent = deps.consent.model;
  const queued = createAskRenderers({
    'firewall.approve': deps.firewall.model,
    'link.open-applet': deps.appletLinks.model,
    'intent.choose-handler': deps.handlers.model,
    'messaging.choose-reply': deps.replies.model,
    'settings.present': deps.settings.model,
    'notify.permission': deps.permissions.model,
    'fs.pick': deps.picks.model,
  });
  const renderers = {
    'sign.replace': consentRenderer<'sign.replace'>(consent),
    'upload.file': consentRenderer<'upload.file'>(consent),
    'download.add': consentRenderer<'download.add'>(consent),
    'connection.direct': consentRenderer<'connection.direct'>(consent),
  };
  return { ...queued, ...renderers };
}

/** The UI's side of the contract: dialogs, firewall questions, applet settings, the handler chooser, the reply question, the notify question, toasts when no module draws notifications, link confirmation, opening and focusing windows. */
export function createHost(deps: HostDeps): KernlHost {
  return {
    storage: deps.storage,
    asks: asksFor(deps),
    notify: (notice) => void deps.notices.push(notice),
    openLink(url, options) {
      // The firewall already put this link to the person, or a rule of theirs let it through; anything else is asked about here.
      if (!options?.approved && !window.confirm(`Leave kernl and open this link?\n\n${url}`)) return;
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    getVisibility: (windowId) => deps.windows.visibilityOf(windowId),
    openApplet: async (address, options) => deps.opener.open?.(address, options),
    focusApplet: (windowId) => deps.windows.focus(windowId),
    onShortcut: (key) => deps.shortcuts.run?.(key),
    onRevoked(windowId, reason, details) {
      const title = deps.windows.get(windowId)?.plan.summary.title ?? 'An applet';
      const report = describeStop(reason, details, Date.now());
      deps.windows.markRevoked(windowId, report);
      // A stopped applet's questions go with it, each answered with its refusal (#74).
      for (const queue of [deps.consent, deps.firewall, deps.appletLinks, deps.handlers, deps.replies, deps.settings, deps.permissions, deps.picks]) queue.model.dismissWindow(windowId);
      deps.notifier.raise('shell.applet-stopped', { title: `${title} was stopped`, body: report.words, windowId });
    },
  };
}
