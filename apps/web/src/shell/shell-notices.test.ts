import { describe, expect, it, vi } from 'vitest';
import { SHELL_NOTICE_KINDS, createShellNotifier } from './shell-notices';

describe('the shell notifier', () => {
  it('declares only shell kinds', () => {
    expect(SHELL_NOTICE_KINDS.every((kind) => kind.id.startsWith('shell.'))).toBe(true);
  });

  it('toasts before the shell is up, and goes through the shell once it is', () => {
    const push = vi.fn();
    const notifier = createShellNotifier({ push });
    notifier.raise('shell.problem', { title: 'Could not open' });
    notifier.raise('shell.applet-stopped', { title: 'Notes was stopped', body: 'It sent too much.', windowId: 'w1' });
    expect(push.mock.calls.map(([notice]) => notice)).toEqual([
      { title: 'Could not open', tone: 'warning' },
      { title: 'Notes was stopped', body: 'It sent too much.', windowId: 'w1', tone: 'warning' },
    ]);
    const notify = vi.fn();
    notifier.attach({ notify });
    notifier.raise('shell.sign-in-failed', { title: 'Could not sign in', body: 'locked' });
    expect(notify).toHaveBeenCalledWith({ kind: 'shell.sign-in-failed', title: 'Could not sign in', body: 'locked' });
    expect(push).toHaveBeenCalledTimes(2);
  });
});
