import type { AppletSource, Ask, AskAnswer, AskSignal, NoticeKind } from '@kernlize/kernel';
import type { PreferenceStore, SourcePreference } from './preferences.js';

/** What the permission asker needs from the kernel. */
export interface PermissionAskerOptions {
  readonly preferences: PreferenceStore;
  ask(ask: Ask<'notify.permission'>): Promise<AskAnswer<'notify.permission'>>;
  canAsk(): boolean;
  kind(source: AppletSource, kindId: string | undefined): NoticeKind | undefined;
}

/** Answers an applet's `notify.permission.request`. */
export type PermissionAsker = (source: AppletSource, kindId: string | undefined, signal?: AskSignal) => Promise<boolean>;

const EMPTY_SOURCE: SourcePreference = { enabled: true, kinds: {} };

/**
 * Answer applets that ask to notify (D-080). Allow is kept for the exact code that asked, Never for
 * the applet across versions, and Not now (or no answer) for this visit, in which the applet is not
 * asked about again. One question per applet at a time: a second request waits for the first.
 *
 * @param options - The preferences, the kernel's ask, and how to name a kind.
 * @returns The asker.
 * @example
 * ```ts
 * const askPermission = createPermissionAsker({ preferences, ask: context.ask, canAsk: () => context.canAsk('notify.permission'), kind: () => undefined });
 * await askPermission(source, 'reminders'); // true once the person allows it
 * ```
 */
export function createPermissionAsker(options: PermissionAskerOptions): PermissionAsker {
  const later = new Set<string>();
  const pending = new Map<string, Promise<boolean>>();

  const record = (source: AppletSource, answer: AskAnswer<'notify.permission'>): boolean => {
    const { key, hash, title } = source.applet;
    if (answer !== 'allow' && answer !== 'never') {
      later.add(key);
      return false;
    }
    options.preferences.update((current) => {
      const previous = current.sources[key] ?? EMPTY_SOURCE;
      const base: SourcePreference = { enabled: previous.enabled, kinds: previous.kinds, label: title, ...(previous.kindLabels ? { kindLabels: previous.kindLabels } : {}) };
      const next: SourcePreference = answer === 'allow' ? { ...base, enabled: true, allowedHash: hash } : { ...base, denied: true };
      return { ...current, sources: { ...current.sources, [key]: next } };
    });
    return answer === 'allow';
  };

  const ask = async (source: AppletSource, kindId: string | undefined, signal?: AskSignal): Promise<boolean> => {
    const kind = options.kind(source, kindId);
    const answer = await options.ask({
      kind: 'notify.permission',
      windowId: source.windowId,
      applet: { dTag: source.applet.dTag, hash: source.applet.hash },
      facts: kind ? { kind } : {},
      defaultText: { title: `${source.applet.title} wants to notify you`, body: 'Allow lets it reach you outside kernl too.' },
      ...(signal ? { signal } : {}),
    });
    // The firewall's deadline passed while the person was deciding: the applet has its answer, and this one is late.
    if (signal?.aborted) return false;
    return record(source, answer);
  };

  return (source, kindId, signal) => {
    const { key, hash } = source.applet;
    const stored = options.preferences.get().sources[key];
    if (stored?.denied) return Promise.resolve(false);
    if (stored?.allowedHash === hash) return Promise.resolve(true);
    if (later.has(key) || !options.canAsk()) return Promise.resolve(false);
    const open = pending.get(key) ?? ask(source, kindId, signal).finally(() => pending.delete(key));
    pending.set(key, open);
    return open;
  };
}
