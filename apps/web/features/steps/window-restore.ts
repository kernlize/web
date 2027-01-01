import { expect } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import type { AppletPointer, AppletSummary, MountPlan, StorageLike } from '../../src/shell/contract.ts';
import { PREVIEW_STORAGE_PREFIX, scopedStorage } from '../../src/shell/host.ts';
import { MAX_REMEMBERED_WINDOWS, forgetWindowSession, readWindowSession, rememberedWindows, reopeningWords, restoreWindows, writeWindowSession, type RememberedWindow, type RestoreDeps, type SessionWindow } from '../../src/shell/window-restore.ts';

/** How an applet answers when the shell tries to open it again. */
type Outcome = 'opens' | 'unreachable' | 'refused';

interface FakeApplet {
  readonly address: string;
  readonly title: string;
  readonly outcome: Outcome;
  readonly blocked: boolean;
}

interface RestoreScratch {
  readonly items: Map<string, string>;
  readonly applets: Map<string, FakeApplet>;
  readonly opened: Array<{ id: string; title: string }>;
  readonly minimised: Set<string>;
  readonly problems: Array<{ title: string; body: string }>;
  readonly warnings: unknown[];
  /** What the restore said was still to reopen, one entry per call, the last one empty. */
  readonly pending: Array<readonly string[]>;
  /** Whether the person had already gone somewhere of their own while the restore ran. */
  elsewhere: boolean;
  focused: string | null;
  report: { opened: readonly string[]; failed: readonly string[] } | null;
}

interface RestoreWorld {
  restore?: RestoreScratch;
}

function scratchOf(world: RestoreWorld): RestoreScratch {
  if (world.restore) return world.restore;
  const scratch: RestoreScratch = { items: new Map(), applets: new Map(), opened: [], minimised: new Set(), problems: [], warnings: [], pending: [], elsewhere: false, focused: null, report: null };
  world.restore = scratch;
  return scratch;
}

function storageOf(world: RestoreWorld): StorageLike {
  const { items } = scratchOf(world);
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** Say how an applet answers, keeping what was already said about it. */
function describe(world: RestoreWorld, name: string, change: Partial<FakeApplet> = {}): FakeApplet {
  const scratch = scratchOf(world);
  const applet = { ...(scratch.applets.get(name) ?? { address: `naddr1${name}`, title: name, outcome: 'opens' as const, blocked: false }), ...change };
  scratch.applets.set(name, applet);
  return applet;
}

/** Only the address, the title and the identity are read; the rest of a summary never reaches the restore. */
const summaryOf = (applet: FakeApplet): AppletSummary => Object.assign(Object.create(null), { address: applet.address, title: applet.title, identity: { dTag: applet.address, hash: 'h' } });

/** Only the window id and the summary are read by the window store's fakes. */
const planFor = (summary: AppletSummary, windowId: string): MountPlan => Object.assign(Object.create(null), { windowId, summary });

/** A kernel that answers from the world's own applets: the only parts of it a restore touches. */
function fakeKernl(world: RestoreWorld, nextWindow: () => string): RestoreDeps['kernl'] {
  const appletAt = (address: string): FakeApplet => {
    const applet = [...scratchOf(world).applets.values()].find((entry) => entry.address === address);
    if (!applet) throw new Error('invalid:pointer');
    return applet;
  };
  return {
    decodePointer: (input: string): AppletPointer => ({ kind: 'address', pubkey: '0'.repeat(64), identifier: input, eventKind: 35129, relays: [] }),
    resolve: async (pointer) => {
      const applet = appletAt(pointer.identifier);
      if (applet.outcome === 'unreachable') throw new Error('unavailable:manifest');
      return summaryOf(applet);
    },
    plan: async (summary) => {
      if (appletAt(summary.address).outcome === 'refused') throw new Error('denied:firewall');
      return planFor(summary, nextWindow());
    },
    grants: { get: (identity) => (appletAt(identity.dTag).blocked ? { blocked: true } : undefined) },
  };
}

Given('an empty shell storage for the window session', (world: RestoreWorld) => void scratchOf(world));

Given('the shell storage holds {string} under the window session key', (world: RestoreWorld, value: string) => void scratchOf(world).items.set('kernl:windows:v1', value));

Given('an applet window the live shell wrote down', (world: RestoreWorld) => {
  writeWindowSession(storageOf(world), [{ address: 'naddr1notes', title: 'notes', minimised: false, focused: true }]);
});

When('the person signs out', (world: RestoreWorld) => forgetWindowSession(storageOf(world)));

Then('a reload opens no window', (world: RestoreWorld) => expect(readWindowSession(storageOf(world))).toEqual([]));

Given('the applet {string} can be opened again', (world: RestoreWorld, name: string) => void describe(world, name));

Given('the applet {string} is blocked', (world: RestoreWorld, name: string) => void describe(world, name, { blocked: true }));

Given('the applet {string} cannot be reached again', (world: RestoreWorld, name: string) => void describe(world, name, { outcome: 'unreachable' }));

Given('the applet {string} cannot be opened again', (world: RestoreWorld, name: string) => void describe(world, name, { outcome: 'refused' }));

Given('fourteen applets open in turn', (world: RestoreWorld) => {
  const windows: SessionWindow[] = [];
  for (let index = 0; index < 14; index += 1) {
    const name = `applet ${index}`;
    describe(world, name);
    windows.push({ plan: { summary: { address: `naddr1${name}`, title: name } }, minimised: false, focused: index === 13, status: 'running' });
  }
  writeWindowSession(storageOf(world), rememberedWindows(windows));
});

/** `notes focused, pulse, profiles stopped`: a name, then how the window sat. */
function parseWindows(list: string): readonly { readonly name: string; readonly minimised: boolean; readonly focused: boolean; readonly stopped: boolean }[] {
  return list
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map((entry) => {
      const [name = '', ...marks] = entry.split(/\s+/);
      return { name, minimised: marks.includes('minimised'), focused: marks.includes('focused'), stopped: marks.includes('stopped') };
    });
}

Given('the shell last left the windows {string}', (world: RestoreWorld, list: string) => {
  const session: RememberedWindow[] = parseWindows(list).map(({ name, minimised, focused }) => ({ address: `naddr1${name}`, title: name, minimised, focused }));
  writeWindowSession(storageOf(world), session);
});

Given('the person is already in a window of their own', (world: RestoreWorld) => void (scratchOf(world).elsewhere = true));

When('the shell writes down its windows {string}', (world: RestoreWorld, list: string) => {
  const session: SessionWindow[] = parseWindows(list).map(({ name, minimised, focused, stopped }) => ({
    plan: { summary: { address: `naddr1${name}`, title: name } },
    minimised,
    focused,
    status: stopped ? 'revoked' : 'running',
  }));
  writeWindowSession(storageOf(world), rememberedWindows(session));
});

async function restore(world: RestoreWorld, catching: boolean): Promise<void> {
  const scratch = scratchOf(world);
  let next = 0;
  const deps = {
    kernl: fakeKernl(world, () => `w${(next += 1)}`),
    storage: storageOf(world),
    windows: {
      open: (plan: MountPlan, options?: { readonly focus?: boolean }) => {
        scratch.opened.push({ id: plan.windowId, title: plan.summary.title });
        if (options?.focus !== false) scratch.focused = plan.windowId;
      },
      minimise: (id: string) => void scratch.minimised.add(id),
      focus: (id: string) => void (scratch.focused = id),
    },
    onproblem: (title: string, body: string) => void scratch.problems.push({ title, body }),
    attended: () => scratch.elsewhere,
    onprogress: (pending: readonly string[]) => void scratch.pending.push([...pending]),
    ...(catching ? { warn: (_message: string, reason: unknown) => void scratch.warnings.push(reason) } : {}),
  };
  scratch.report = await restoreWindows(readWindowSession(storageOf(world)), deps);
}

When('the shell restores its windows', (world: RestoreWorld) => restore(world, true));

When('the shell restores its windows, catching nothing', async (world: RestoreWorld) => {
  const { warnings } = scratchOf(world);
  const consoleWarn = console.warn;
  console.warn = (...reason: unknown[]) => void warnings.push(reason);
  try {
    await restore(world, false);
  } finally {
    console.warn = consoleWarn;
  }
});

Then('the reason was left in the console', (world: RestoreWorld) => expect(scratchOf(world).warnings).toHaveLength(1));

Then('the shell opened the applets {string}', (world: RestoreWorld, list: string) => {
  const wanted = list === '' ? [] : list.split(',').map((entry) => entry.trim());
  expect(scratchOf(world).report?.opened).toEqual(wanted);
});

Then('the applet {string} has the person\'s attention', (world: RestoreWorld, name: string) => {
  const scratch = scratchOf(world);
  const window = scratch.opened.find((entry) => entry.title === name);
  expect(window).toBeDefined();
  expect(scratch.focused).toBe(window?.id);
});

Then('no window has the person\'s attention', (world: RestoreWorld) => expect(scratchOf(world).focused).toBeNull());

Then('the applet {string} is minimised', (world: RestoreWorld, name: string) => {
  const scratch = scratchOf(world);
  const window = scratch.opened.find((entry) => entry.title === name);
  expect(window).toBeDefined();
  expect(scratch.minimised.has(window?.id ?? '')).toBe(true);
});

/** The words the desktop showed while it restored, in order. */
function reopeningSaid(world: RestoreWorld): readonly string[] {
  return scratchOf(world).pending.map((titles) => reopeningWords(titles)).filter((words): words is string => words !== undefined);
}

Then('the desktop said {string} while it restored', (world: RestoreWorld, words: string) => expect(reopeningSaid(world)).toContain(words));

Then('the desktop said nothing while it restored', (world: RestoreWorld) => expect(reopeningSaid(world)).toEqual([]));

Then('the desktop stopped saying it was reopening', (world: RestoreWorld) => {
  const { pending } = scratchOf(world);
  expect(pending[pending.length - 1]).toEqual([]);
});

Then('the person was told nothing about the restore', (world: RestoreWorld) => expect(scratchOf(world).problems).toEqual([]));

Then('the person was told once that {string} were not opened again', (world: RestoreWorld, names: string) => {
  const { problems } = scratchOf(world);
  expect(problems).toHaveLength(1);
  expect(problems[0]?.title).toBe('Some applets were not opened again');
  expect(problems[0]?.body).toContain(`${names} did not open again`);
});

Then('the shell has no window session stored', (world: RestoreWorld) => expect(scratchOf(world).items.has('kernl:windows:v1')).toBe(false));

Then('the shell has written down the windows {string}', (world: RestoreWorld, list: string) => {
  const wanted = list === '' ? [] : list.split(',').map((entry) => entry.trim());
  expect(readWindowSession(storageOf(world)).map((win) => win.title)).toEqual(wanted);
});

Then('the shell has written down {int} windows', (world: RestoreWorld, count: number) => expect(readWindowSession(storageOf(world))).toHaveLength(count));

Then('the shell has written down the most recently opened windows', (world: RestoreWorld) => {
  const titles = readWindowSession(storageOf(world)).map((win) => win.title);
  const expected = Array.from({ length: MAX_REMEMBERED_WINDOWS }, (_, index) => `applet ${index + 14 - MAX_REMEMBERED_WINDOWS}`);
  expect(titles).toEqual(expected);
});

Then('the preview\'s view of the window session holds nothing', (world: RestoreWorld) => {
  expect(readWindowSession(scopedStorage(storageOf(world), PREVIEW_STORAGE_PREFIX))).toEqual([]);
});
