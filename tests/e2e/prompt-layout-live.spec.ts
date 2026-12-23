import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fakeNetwork, signApplet } from './live-network';

/**
 * The live shell, the real core and kehto's bridge, against a network that exists only in this
 * browser. Whatever an applet puts in a question, the consent and firewall dialogs keep their answers
 * on screen: text with no break opportunity wraps inside the dialog, and a long dialog scrolls its
 * body while the answers stay put.
 */

const proofs = process.env.KERNL_PROOFS_DIR;
const HEX = '3b0894383b91f4ebb68cc95fec6a283ca785507520cde83b6c238f61b4fb61c3';
const IDENTIFIER = `soy.app-data/1:${HEX}:games:639f156b0d7${HEX.slice(11)}`;

/** An applet that replaces a list whose current version the shell cannot load. */
const LIST_APPLET = `<!doctype html><html><head><meta charset="utf-8"><title>Lister</title></head><body><h1>Lister</h1>
<button id="save" type="button">Save the game</button>
<script>
document.getElementById('save').addEventListener('click', () => {
  window.napplet.relay.publish({
    kind: 30078,
    content: JSON.stringify({ schema: 'doodleduo.game', version: 1, title: 'a game', data: { room: ${JSON.stringify(HEX)}, status: 'open' } }),
    tags: [['d', ${JSON.stringify(IDENTIFIER)}], ['key', ${JSON.stringify(HEX)}], ['c', 'games'], ['L', 'soy.app-data/1'], ['l', 'name', 'soy.app-data/1']],
    created_at: Math.floor(Date.now() / 1000),
  }).catch(() => undefined);
});
</script></body></html>`;

/** An applet that publishes a routine note, whose consent dialog offers every timed answer. */
const NOTE_APPLET = `<!doctype html><html><head><meta charset="utf-8"><title>Writer</title></head><body><h1>Writer</h1>
<button id="note" type="button">Publish a note</button>
<script>
document.getElementById('note').addEventListener('click', () => {
  window.napplet.relay.publish({ kind: 1, content: 'hello from writer', tags: [], created_at: Math.floor(Date.now() / 1000) }).catch(() => undefined);
});
</script></body></html>`;

/** An applet that asks the shell to open a link whose path never breaks. */
const LINK = `https://docs.example.test/${HEX}${HEX}${HEX}`;
const LINKING_APPLET = `<!doctype html><html><head><meta charset="utf-8"><title>Reader</title></head><body><h1>Reader</h1>
<button id="go" type="button">Read the docs</button>
<script>
document.getElementById('go').addEventListener('click', () => window.napplet.link.open(${JSON.stringify(LINK)}).catch(() => undefined));
</script></body></html>`;

/** Sign in, look the applet up, switch on the optional grants whose labels match `grant`, and run it. */
async function run(page: Page, html: string, requires: string[], optional: string[], grant?: RegExp): Promise<void> {
  const applet = signApplet({ servers: ['https://blobs.test/'], requires, optional, html });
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
  if (grant) await store.getByRole('checkbox', { name: grant }).check();
  await store.getByRole('button', { name: 'Run' }).click();
}

async function ask(page: Page): Promise<Locator> {
  await run(page, LIST_APPLET, ['relay'], []);
  await page.frameLocator('iframe[data-window-id]').getByRole('button', { name: 'Save the game' }).click();
  const dialog = page.getByRole('dialog', { name: /^Change the list/ });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

async function proof(page: Page, name: string): Promise<void> {
  if (!proofs) return;
  await page.screenshot({ path: `${proofs}/${name}.png`, animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: `${proofs}/${name}-light.png`, animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'dark' });
}

/** Every answer sits wholly on screen and inside the dialog, and nothing in the dialog is wider than it. */
async function expectAnswersReachable(dialog: Locator, answers = ['Deny', 'Allow']): Promise<void> {
  const box = await dialog.boundingBox();
  for (const name of answers) {
    const button = dialog.getByRole('button', { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    const own = await button.boundingBox();
    expect(box && own, name).toBeTruthy();
    expect(own!.x + own!.width, `${name} right edge`).toBeLessThanOrEqual(box!.x + box!.width);
    expect(own!.y + own!.height, `${name} bottom edge`).toBeLessThanOrEqual(box!.y + box!.height);
  }
  const overflow = await dialog.evaluate((node) => [...node.querySelectorAll('*')].filter((child) => child.getBoundingClientRect().right > node.getBoundingClientRect().right + 0.5).length);
  expect(overflow, 'elements wider than the dialog').toBe(0);
}

// Every socket but the one catalogue relay is refused, which each engine reports in its own words.
test.use({ colorScheme: 'dark', expectedConsoleError: /WebSocket|ERR_CONNECTION|NS_ERROR|can.t establish a connection/i });

test('an identifier with no break wraps inside the dialog and the answers stay on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const dialog = await ask(page);
  await expect(dialog.getByRole('heading')).toContainText(IDENTIFIER);
  await expectAnswersReachable(dialog);
  await dialog.getByText('Advanced: the exact record').click();
  await proof(page, 'consent-long-identifier');
  await expectAnswersReachable(dialog);
});

test('on a short screen the dialog scrolls its body and keeps the answers in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  const dialog = await ask(page);
  await dialog.getByText('Advanced: the exact record').click();
  await proof(page, 'consent-short-screen');
  await expectAnswersReachable(dialog);
  await dialog.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a routine publish keeps all six answers on screen on a small window', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 480 });
  await run(page, NOTE_APPLET, ['relay'], []);
  await page.frameLocator('iframe[data-window-id]').getByRole('button', { name: 'Publish a note' }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish a post' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog).toContainText('other routine writes');
  await proof(page, 'consent-timed-answers');
  await expectAnswersReachable(dialog, ['Deny', 'Allow', 'Allow for 5 minutes', 'Allow for 10 minutes', 'Allow for 1 hour', 'Allow for 1 day']);
});

test('a firewall question about a link with no break keeps its answers on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await run(page, LINKING_APPLET, [], ['link'], /opening links/);
  await page.frameLocator('iframe[data-window-id]').getByRole('button', { name: 'Read the docs' }).click();
  const question = page.getByRole('dialog', { name: 'Open a link outside kernl' });
  await expect(question).toContainText(LINK);
  await proof(page, 'firewall-long-link');
  await expectAnswersReachable(question, ['Don’t open', 'Open link']);
});
