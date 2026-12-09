import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fakeNetwork, signApplet, type SignedApplet } from './live-network';

/**
 * The live shell, the real core and kehto's bridge, against a network that exists only in this
 * browser. A page reload opens the applet windows the last page had open, in opening order, with
 * the same window focused (D-090); each is resolved, verified and admitted again, so it starts
 * fresh in a new frame.
 */

/** A titled applet page that counts clicks, so a restored window shows whether it started again. */
const counterPage = (heading: string): string => `<!doctype html><html><head><meta charset="utf-8"><title>${heading}</title></head><body><h1>${heading}</h1>
<button id="add" type="button">Add one</button>
<p id="count">0</p>
<script>
let count = 0;
document.getElementById('add').addEventListener('click', () => { count += 1; document.getElementById('count').textContent = String(count); });
</script></body></html>`;

// Every socket but the one catalogue relay is refused, which each engine reports in its own words.
test.use({ colorScheme: 'dark', viewport: { width: 1280, height: 800 }, expectedConsoleError: /WebSocket|ERR_CONNECTION|NS_ERROR|can.t establish a connection/i });

const windowNamed = (page: Page, title: string) => page.getByRole('region', { name: `${title} window` });
const shownTitles = (page: Page): Promise<string[]> => page.locator('section.window[aria-label$=" window"]').evaluateAll((nodes) => nodes.map((node) => (node.getAttribute('aria-label') ?? '').replace(/ window$/, '')));

/** A password identity, which is still there to be unlocked after a reload. */
async function signIn(page: Page): Promise<void> {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByLabel(/^Password/).fill('correct horse battery');
  await page.getByLabel('Repeat the password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create and sign in' }).click();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
}

/** The password a reloaded page asks for before its desktop, and therefore its windows, come back. */
async function unlock(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
}

/** Look an applet up by its address and run it, which is how the store opens one. */
async function run(page: Page, applet: SignedApplet): Promise<void> {
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('searchbox', { name: 'Find an applet' }).fill(applet.address(['wss://catalogue.test']));
  await page.getByRole('button', { name: 'Look up' }).click();
  await page.getByRole('region', { name: 'Applets window' }).getByRole('button', { name: 'Run' }).click();
}

/** A window's applet: the frame layer draws the iframe beside the chrome, matched by the window id it carries. */
async function frameOf(page: Page, title: string) {
  const id = await windowNamed(page, title).getAttribute('data-window-id');
  return page.frameLocator(`iframe[data-window-id="${id}"]`);
}

test('a refresh opens the applet windows the person left open, in order, with the one they were in focused', async ({ page }) => {
  const notes = signApplet({ servers: ['https://blobs.test'], title: 'Notes applet', html: counterPage('Notes') });
  const pulse = signApplet({ servers: ['https://blobs.test'], title: 'Pulse applet', html: counterPage('Pulse') });
  await fakeNetwork(page, [notes, pulse], { 'catalogue.test': 'holds' }, { 'blobs.test': 'has' });
  await signIn(page);
  await run(page, notes);
  await expect(windowNamed(page, 'Notes applet')).toHaveAttribute('data-status', 'running');
  // Clicking in the applet before the second window covers it, so the count is the old page's own.
  const notesFrame = await frameOf(page, 'Notes applet');
  await expect(notesFrame.locator('#count')).toHaveText('0');
  await notesFrame.getByRole('button', { name: 'Add one' }).click();
  await expect(notesFrame.locator('#count')).toHaveText('1');
  await run(page, pulse);
  await expect(windowNamed(page, 'Pulse applet')).toHaveAttribute('data-status', 'running');
  expect(await shownTitles(page)).toEqual(['Notes applet', 'Pulse applet']);
  await expect(windowNamed(page, 'Pulse applet')).toHaveClass(/focused/);

  await page.reload();
  await unlock(page);
  await expect(windowNamed(page, 'Notes applet')).toHaveAttribute('data-status', 'running');
  await expect(windowNamed(page, 'Pulse applet')).toHaveAttribute('data-status', 'running');
  expect(await shownTitles(page)).toEqual(['Notes applet', 'Pulse applet']);
  await expect(windowNamed(page, 'Pulse applet')).toHaveClass(/focused/);
  await expect(windowNamed(page, 'Notes applet')).not.toHaveClass(/focused/);
  // A new frame from the verified bytes, not the old one: the count starts again.
  await expect((await frameOf(page, 'Notes applet')).locator('#count')).toHaveText('0');
});

test('a window the person closed, and one whose applet was blocked, are not opened again', async ({ page }) => {
  const notes = signApplet({ servers: ['https://blobs.test'], title: 'Notes applet', html: counterPage('Notes') });
  const pulse = signApplet({ servers: ['https://blobs.test'], title: 'Pulse applet', html: counterPage('Pulse') });
  await fakeNetwork(page, [notes, pulse], { 'catalogue.test': 'holds' }, { 'blobs.test': 'has' });
  await signIn(page);
  await run(page, notes);
  await run(page, pulse);
  await expect(windowNamed(page, 'Pulse applet')).toHaveAttribute('data-status', 'running');

  await windowNamed(page, 'Notes applet').getByRole('button', { name: 'Close Notes applet' }).click();
  await page.reload();
  await unlock(page);
  await expect(windowNamed(page, 'Pulse applet')).toHaveAttribute('data-status', 'running');
  expect(await shownTitles(page)).toEqual(['Pulse applet']);

  // A blocked applet's window is not written down: a refresh leaves it closed, with nothing said.
  await windowNamed(page, 'Pulse applet').getByRole('button', { name: 'Grants for Pulse applet' }).click();
  await page.getByRole('button', { name: 'Block applet' }).click();
  await page.keyboard.press('Escape');
  await page.reload();
  await unlock(page);
  expect(await shownTitles(page)).toEqual([]);
  await expect(page.getByText(/were not opened again/)).toHaveCount(0);
});
