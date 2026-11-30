import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fakeNetwork, signApplet } from './live-network';

/**
 * Notifications on the live shell (D-080): the real kernel, the notifications module and the web
 * notifier, against a network that exists only in this browser. The browser's `Notification` is
 * replaced by a recorder whose permission each test sets, so what reaches the system is checked
 * without the host machine's settings.
 */

const NOTIFYING_APPLET = `<!doctype html><html><head><meta charset="utf-8"><title>Feed</title></head><body><h1>Feed</h1>
<button id="send" type="button">Send</button>
<button id="later" type="button">Remind later</button>
<button id="ask" type="button">Ask</button>
<button id="badge" type="button">Badge</button>
<p id="out">idle</p><script>
const out = (text) => (document.getElementById('out').textContent = text);
const notify = window.napplet.notify;
notify.registerChannel({ channelId: 'reminders', label: 'Reminders', defaultPriority: 'normal' });
notify.onClicked(() => out('clicked'));
notify.onAction((_id, action) => out('action ' + action));
notify.onDismissed(() => out('dismissed'));
const send = (message) => notify.send(message).then(() => out('sent'), (error) => out('refused: ' + error.message));
document.getElementById('send').addEventListener('click', () => send({ title: 'Lunch?', body: 'at noon' }));
document.getElementById('later').addEventListener('click', () => {
  out('waiting');
  setTimeout(() => send({ title: 'Stretch', body: 'Time to stand up.', channel: 'reminders', actions: [{ id: 'snooze', label: 'Snooze' }] }), 1500);
});
document.getElementById('ask').addEventListener('click', () => notify.requestPermission('reminders').then((result) => out('granted ' + result.granted)));
document.getElementById('badge').addEventListener('click', () => { notify.badge(3); out('badge'); });
</script></body></html>`;

/** Replace the browser's Notification with a recorder; `permission` is what the browser says, `answer` what it says when asked. */
async function recordNotifications(page: Page, permission: string, answer = permission): Promise<void> {
  await page.addInitScript(({ permission, answer }) => {
    const shown: Array<{ title: string; body?: string }> = [];
    let state = permission;
    class Recorded {
      static get permission(): string {
        return state;
      }
      static async requestPermission(): Promise<string> {
        state = answer;
        return state;
      }
      onclick: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor(title: string, options: { body?: string }) {
        shown.push({ title, ...(options.body === undefined ? {} : { body: options.body }) });
      }
      close(): void {}
    }
    Object.defineProperty(window, 'Notification', { value: Recorded, configurable: true });
    Object.defineProperty(window, '__shown', { value: shown });
    // The page counts as hidden while the test says so, as when the person is in another tab.
    Object.defineProperty(document, 'visibilityState', { get: () => ((window as { __hidden?: boolean }).__hidden ? 'hidden' : 'visible'), configurable: true });
  }, { permission, answer });
}

async function runApplet(page: Page): Promise<void> {
  const applet = signApplet({ servers: ['https://blobs.test/'], requires: [], optional: ['notify'], html: NOTIFYING_APPLET });
  await fakeNetwork(page, applet, { 'catalogue.test': 'holds' }, { 'blobs.test': 'has' });
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByLabel(/^Password/).fill('correct horse battery');
  await page.getByLabel('Repeat the password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create and sign in' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('searchbox', { name: 'Find an applet' }).fill(applet.address(['wss://catalogue.test']));
  await page.getByRole('button', { name: 'Look up' }).click();
  const store = page.getByRole('region', { name: 'Applets window' });
  await store.getByRole('checkbox', { name: /notifications/ }).check();
  await store.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('section.window')).toHaveAttribute('data-status', 'running');
}

const applet = (page: Page) => page.frameLocator('iframe[data-window-id]');
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const panel = (page: Page) => page.getByRole('region', { name: 'Notifications' });
const popups = (page: Page) => page.locator('.notice.popup');

/** Ask for a reminder, then leave the applet's window so it pops up. */
async function remindWhileAway(page: Page): Promise<void> {
  await applet(page).getByRole('button', { name: 'Remind later' }).click();
  await expect(applet(page).locator('#out')).toHaveText('waiting');
  await page.locator('.wallpaper').click({ position: { x: 5, y: 5 }, force: true });
}

test.use({ expectedConsoleError: /WebSocket|ERR_CONNECTION|NS_ERROR|can.t establish a connection/i });

test("an applet's notification pops up, fills the bell's list, and opening it tells the applet", async ({ page }) => {
  await recordNotifications(page, 'denied');
  await runApplet(page);
  await remindWhileAway(page);
  const popup = popups(page).filter({ hasText: 'Stretch' });
  await expect(popup).toContainText('Feed applet · Reminders');
  await expect(bell(page)).toHaveAccessibleName('Notifications, 1 new');
  await expect(applet(page).locator('#out')).toHaveText('sent');

  await popup.getByRole('button', { name: 'Snooze' }).click();
  await expect(applet(page).locator('#out')).toHaveText('action snooze');
  await expect(popup).toHaveCount(0);

  await bell(page).click();
  await expect(panel(page).getByRole('note')).toContainText('Your browser blocks');
  await expect(panel(page).getByRole('heading', { name: /Feed applet/ })).toBeVisible();
  await panel(page).getByRole('button', { name: /^Stretch/ }).click();
  await expect(applet(page).locator('#out')).toHaveText('clicked');
  await expect(panel(page)).toHaveCount(0);
  await expect(bell(page)).toHaveAccessibleName('Notifications');

  await bell(page).click();
  await panel(page).getByRole('button', { name: 'Remove Stretch' }).click();
  await expect(applet(page).locator('#out')).toHaveText('dismissed');
});

test('muting the applet in the list refuses its next notification, and Settings shows the same switch', async ({ page }) => {
  await recordNotifications(page, 'denied');
  await runApplet(page);
  await applet(page).getByRole('button', { name: 'Send' }).click();
  await expect(applet(page).locator('#out')).toHaveText('sent');
  await bell(page).click();
  await panel(page).getByRole('button', { name: 'Notification settings' }).click();
  await panel(page).getByRole('checkbox', { name: 'Notifications from Feed applet' }).uncheck();
  await panel(page).getByRole('button', { name: /All notification settings/ }).click();
  const settings = page.getByRole('tabpanel', { name: 'Notifications' });
  await expect(settings.getByRole('checkbox', { name: 'Notifications from Feed applet' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Close Settings' }).click();
  await applet(page).getByRole('button', { name: 'Send' }).click();
  await expect(applet(page).locator('#out')).toHaveText('refused: permission denied');
});

test('the banner asks the browser once and goes; an allowed applet then reaches the system while the page is hidden', async ({ page }) => {
  await recordNotifications(page, 'default', 'granted');
  await runApplet(page);
  await bell(page).click();
  const banner = panel(page).getByRole('note');
  await expect(banner).toHaveText(/Show notifications outside kernl\?/);
  await banner.getByRole('button', { name: 'Turn on' }).click();
  await expect(banner).toHaveCount(0);
  await bell(page).click();

  await applet(page).getByRole('button', { name: 'Ask' }).click();
  const question = page.getByRole('dialog', { name: 'Feed applet wants to notify you' });
  await expect(question).toContainText('Reminders');
  await question.getByRole('button', { name: 'Allow' }).click();
  await expect(applet(page).locator('#out')).toHaveText('granted true');

  await remindWhileAway(page);
  await page.evaluate(() => Object.assign(window, { __hidden: true }));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shown: unknown[] }).__shown)).toEqual([{ title: 'Feed applet: Stretch', body: 'Time to stand up.' }]);
});

test('Never mutes the applet, and a badge shows on its window', async ({ page }) => {
  await recordNotifications(page, 'denied');
  await runApplet(page);
  await applet(page).getByRole('button', { name: 'Badge' }).click();
  await expect(page.locator('section.window .badge')).toHaveText('3');
  await applet(page).getByRole('button', { name: 'Ask' }).click();
  await page.getByRole('dialog', { name: 'Feed applet wants to notify you' }).getByRole('button', { name: 'Never' }).click();
  await expect(applet(page).locator('#out')).toHaveText('granted false');
  await applet(page).getByRole('button', { name: 'Send' }).click();
  await expect(applet(page).locator('#out')).toHaveText('refused: permission denied');
});

test("muting from the group's header refuses the next one, and switching pop-ups off keeps them in the list", async ({ page }) => {
  await recordNotifications(page, 'denied');
  await runApplet(page);
  await page.locator('.wallpaper').click({ position: { x: 5, y: 5 }, force: true });
  await bell(page).click();
  await panel(page).getByRole('button', { name: 'Notification settings' }).click();
  await panel(page).getByRole('checkbox', { name: 'Pop-ups in kernl' }).uncheck();
  await bell(page).click();
  await remindWhileAway(page);
  await expect(applet(page).locator('#out')).toHaveText('sent');
  await expect(popups(page)).toHaveCount(0);
  await expect(bell(page)).toHaveAccessibleName('Notifications, 1 new');
  await bell(page).click();
  await panel(page).getByRole('button', { name: 'Mute Feed applet' }).click();
  await applet(page).getByRole('button', { name: 'Send' }).click();
  await expect(applet(page).locator('#out')).toHaveText('refused: permission denied');
});

test('on a narrow screen the list is a drawer that keeps the keyboard and gives it back to the bell on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await recordNotifications(page, 'denied');
  await runApplet(page);
  await applet(page).getByRole('button', { name: 'Send' }).click();
  await page.getByRole('button', { name: 'Minimise Feed applet' }).click();
  await bell(page).click();
  const drawer = panel(page);
  await expect(drawer).toHaveClass(/drawer/);
  const box = (await drawer.boundingBox())!;
  expect(Math.round(box.width)).toBe(390);
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('Tab');
  expect(await drawer.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(bell(page)).toBeFocused();
});
