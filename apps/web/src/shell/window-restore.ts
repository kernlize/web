import { WINDOW_SESSION_KEY, type AppletIdentity, type AppletPointer, type AppletStatus, type AppletSummary, type MountPlan, type StorageLike } from './contract';

/**
 * How many applet windows a refresh opens again: the twelve most recently opened. A desktop fuller
 * than that is rare, and the launcher still lists every applet the person ran.
 */
export const MAX_REMEMBERED_WINDOWS = 12;

/** One window as the shell writes it down: which applet, what it was called, and how it sat on the desktop. */
export interface RememberedWindow {
  /** The applet's shareable address, as its summary carries it: an `naddr1…` for the applet, or `kernl:<id>` for one the shell ships. */
  readonly address: string;
  /** The title the window showed, so a window that cannot be opened again can be named when it is not. */
  readonly title: string;
  readonly minimised: boolean;
  readonly focused: boolean;
}

/** What the window store knows of a window that a window session is written from. */
export interface SessionWindow {
  readonly plan: { readonly summary: Pick<AppletSummary, 'address' | 'title'> };
  readonly minimised: boolean;
  readonly focused: boolean;
  readonly status: AppletStatus;
}

/**
 * The windows to write down: every applet window that is not stopped. A stopped window is left out
 * on purpose, because its applet was revoked and reopening it would meet the same reason again
 * (NIP-5D: a revoked frame is never re-bound).
 *
 * @param windows - The shell's applet windows, in opening order.
 * @returns What a later boot needs to open them again.
 * @example
 * ```ts
 * writeWindowSession(storage, rememberedWindows(windows.windows));
 * ```
 */
export function rememberedWindows(windows: readonly SessionWindow[]): readonly RememberedWindow[] {
  return windows
    .filter((win) => win.status !== 'revoked')
    .map(({ plan, minimised, focused }) => ({ address: plan.summary.address, title: plan.summary.title, minimised, focused }));
}

function isRemembered(value: unknown): value is RememberedWindow {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.address === 'string' && row.address !== '' && typeof row.title === 'string' && typeof row.minimised === 'boolean' && typeof row.focused === 'boolean';
}

/**
 * The windows the last page left open, in the order they were opened. A damaged or absent value
 * reads as none, so a bad write cannot stop the shell from starting.
 *
 * @param storage - The shell's storage; the preview's is scoped away from the live shell's.
 * @returns The remembered windows, oldest first.
 * @example
 * ```ts
 * restoreWindows(readWindowSession(storage), { kernl, windows, onproblem });
 * ```
 */
export function readWindowSession(storage: StorageLike): readonly RememberedWindow[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(WINDOW_SESSION_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRemembered).slice(0, MAX_REMEMBERED_WINDOWS);
  } catch {
    return [];
  }
}

/**
 * Write down the windows to open again. With none to keep the key is removed, so a person who
 * closed everything, and one who never opened anything, have the same session: nothing.
 *
 * @param storage - The shell's storage.
 * @param windows - The windows, in opening order; only the last {@link MAX_REMEMBERED_WINDOWS} are kept.
 * @example
 * ```ts
 * writeWindowSession(storage, []); // a refresh opens nothing
 * ```
 */
export function writeWindowSession(storage: StorageLike, windows: readonly RememberedWindow[]): void {
  const kept = windows.slice(-MAX_REMEMBERED_WINDOWS);
  if (kept.length === 0) {
    storage.removeItem(WINDOW_SESSION_KEY);
    return;
  }
  storage.setItem(WINDOW_SESSION_KEY, JSON.stringify(kept));
}

/**
 * Forget the windows. Signing out is the person leaving the desktop, not closing a window: the next
 * identity to sign in on this browser starts with an empty one, rather than with applets someone
 * else opened.
 *
 * @param storage - The shell's storage.
 * @example
 * ```ts
 * forgetWindowSession(storage); // a reload after this opens nothing
 * ```
 */
export function forgetWindowSession(storage: StorageLike): void {
  storage.removeItem(WINDOW_SESSION_KEY);
}

/** What a restore touches. Windows are opened, minimised and focused; nothing is closed. */
export interface RestoreDeps {
  /** The kernel, as far as a restore reads it: an address becomes a pointer, a pointer a summary, a summary a plan, and a blocked applet stays shut. */
  readonly kernl: {
    decodePointer(input: string): AppletPointer;
    resolve(pointer: AppletPointer): Promise<AppletSummary>;
    plan(summary: AppletSummary): Promise<MountPlan>;
    readonly grants: { get(identity: AppletIdentity): { readonly blocked: boolean } | undefined };
  };
  /** The shell's storage: a window that did not open is written out of the session once the person is told about it. */
  readonly storage: StorageLike;
  readonly windows: {
    open(plan: MountPlan, options?: { readonly focus?: boolean }): void;
    minimise(id: string): void;
    focus(id: string): void;
  };
  /** Say which windows are still to be tried, before the first attempt and after each one, so the desktop can say it is reopening them. */
  readonly onprogress?: (pending: readonly string[]) => void;
  /**
   * Whether the person has already taken the desktop themselves while the windows were coming back —
   * opened the launcher, focused a window — so no remembered window is brought in front of what they
   * are doing. Read last, before the focus is applied.
   */
  readonly attended?: () => boolean;
  /** Say once, in one notice, which applets did not come back. */
  readonly onproblem: (title: string, body: string) => void;
  /** Where a reason the person cannot act on is left; the console by default. */
  readonly warn?: (message: string, reason: unknown) => void;
}

/** What a restore did, in the words the person saw. */
export interface RestoreReport {
  /** The titles of the windows that opened again, in opening order. */
  readonly opened: readonly string[];
  /** The titles of the windows that did not, as they were remembered. */
  readonly failed: readonly string[];
}

/** `a`, `a and b`, or `a, b and c`. */
function nameList(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * What the desktop says while it is opening remembered windows again, so an empty desktop is not
 * mistaken for an empty session. Up to two windows are named; past that they are counted.
 *
 * @param titles - The titles of the windows still to be tried, in opening order.
 * @returns The status line, or undefined when nothing is left to reopen.
 * @example
 * ```ts
 * reopeningWords(['Notes', 'Pulse']); // 'Reopening Notes and Pulse…'
 * reopeningWords([]); // undefined
 * ```
 */
export function reopeningWords(titles: readonly string[]): string | undefined {
  if (titles.length === 0) return undefined;
  if (titles.length > 2) return `Reopening ${titles.length} applets…`;
  return `Reopening ${nameList(titles)}…`;
}

/**
 * Open the applet windows a previous page had open. Each address is resolved and planned again, so
 * a window comes back only when its applet can be fetched, its admission stands and its grants are
 * not withdrawn: the person's own start again, with the same questions they would be asked for it.
 * A blocked applet is left out silently, since the person asked for that. A window that could not
 * be opened is named in one notice and written out of the session, so the person is told once
 * rather than on every reload. One restore runs one window at a time, so the questions a plan
 * raises are asked one after another.
 *
 * @param remembered - The windows to open, oldest first.
 * @param deps - The shell, the windows, storage and where the account of a failure goes.
 * @returns Which windows opened again, and which did not.
 * @example
 * ```ts
 * const report = await restoreWindows(readWindowSession(storage), { kernl, windows, onproblem });
 * report.failed; // [] when every window came back
 * ```
 */
export async function restoreWindows(remembered: readonly RememberedWindow[], deps: RestoreDeps): Promise<RestoreReport> {
  const warn = deps.warn ?? console.warn;
  const opened: { readonly id: string; readonly title: string; readonly minimised: boolean; readonly focused: boolean }[] = [];
  const failed: string[] = [];
  const dropped = new Set<RememberedWindow>();
  const entries = remembered.slice(0, MAX_REMEMBERED_WINDOWS);
  const pendingTitles = (rest: readonly RememberedWindow[]): readonly string[] => rest.map((entry) => entry.title);
  deps.onprogress?.(pendingTitles(entries));
  for (const [index, entry] of entries.entries()) {
    try {
      const summary = await deps.kernl.resolve(deps.kernl.decodePointer(entry.address));
      if (!deps.kernl.grants.get(summary.identity)?.blocked) {
        const plan = await deps.kernl.plan(summary);
        deps.windows.open(plan, { focus: false });
        opened.push({ id: plan.windowId, title: summary.title, minimised: entry.minimised, focused: entry.focused });
      }
    } catch (reason) {
      warn(`kernl: ${entry.address} could not be opened again`, reason);
      failed.push(entry.title);
      dropped.add(entry);
    }
    deps.onprogress?.(pendingTitles(entries.slice(index + 1)));
  }
  // Minimised first, then focus: focusing shows a window, and one that was left minimised stays so.
  for (const win of opened) if (win.minimised) deps.windows.minimise(win.id);
  const front = opened.find((win) => win.focused && !win.minimised);
  // Opening one at a time means the person can be in the launcher before the last one comes back; a
  // remembered window then joins the desktop behind them rather than taking the front from them.
  if (front && !deps.attended?.()) deps.windows.focus(front.id);
  if (failed.length > 0) {
    writeWindowSession(deps.storage, remembered.filter((entry) => !dropped.has(entry)));
    deps.onproblem('Some applets were not opened again', `${nameList(failed)} did not open again. Open ${failed.length === 1 ? 'it' : 'them'} from Open an applet.`);
  }
  return { opened: opened.map((win) => win.title), failed };
}
