import type { Page } from '@playwright/test';
import { nip19 } from 'nostr-tools';
import { expect, test } from './fixtures';
import { fakeNetwork, generalRelays, installSignerExtension, signApplet } from './live-network';

const proofs = process.env.KERNL_PROOFS_DIR;

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

/**
 * The live shell, not the preview: the real core, relay pool, blob fetcher and verifier, against
 * a network that exists only in this browser. The preview specs cannot see a failure in any of
 * those, which is how an address that every other shell opened could fail here unnoticed.
 */

async function signInFresh(page: Page): Promise<void> {
  await page.goto(`${base}/app/`);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByLabel(/^Password/).fill('correct horse battery');
  await page.getByLabel('Repeat the password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create and sign in' }).click();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
}

async function lookUp(page: Page, typed: string): Promise<void> {
  await page.getByRole('button', { name: 'Open an applet' }).click();
  // The store's search takes an address as well as words, and offers to look it up.
  await page.getByRole('searchbox', { name: 'Find an applet' }).fill(typed);
  await page.getByRole('button', { name: 'Look up' }).click();
}

test.describe('with one relay and one blob server down', () => {
  // Each engine reports the refused blob server in its own words.
  test.use({ expectedConsoleError: /ERR_CONNECTION_REFUSED|down\.blobs\.test.*CORS request did not succeed/ });

  test('the live shell looks an address up, shows what it asks for and runs it', async ({ page }) => {
    const applet = signApplet({ servers: ['https://down.blobs.test', 'https://blobs.test/'] });
    const network = await fakeNetwork(page, applet, { 'catalogue.test': 'holds', 'general.test': 'empty' }, { 'down.blobs.test': 'down', 'blobs.test': 'has' });
    await signInFresh(page);

    // Pasted the way addresses are shared: inside a link, hinting a dead relay, a relay without it and one with it.
    await lookUp(page, `https://applets.example/n/${applet.address(['wss://dead.test', 'wss://general.test', 'wss://catalogue.test'])}?ref=share`);

    const dialog = page.getByRole('region', { name: 'Applets window' });
    await expect(dialog.getByRole('heading', { name: 'Feed applet' })).toBeVisible();
    expect(network.dialled).toEqual(expect.arrayContaining(['dead.test', 'general.test', 'catalogue.test']));
    expect(network.blobRequests).toEqual([`https://down.blobs.test/${applet.hash}`, `https://blobs.test/${applet.hash}`]);
    // The search that took the address is gone once the applet is found, so it is never echoed back (D-006).
    await expect(dialog.getByRole('searchbox', { name: 'Find an applet' })).toHaveCount(0);

    // Required and offered: on and fixed, whatever it is (D-060). Optional ones start off and are the person's to switch on.
    await expect(dialog.getByRole('group', { name: 'Required' }).getByRole('checkbox')).toHaveCount(2);
    for (const name of [/your identity/, /posting to your network/]) {
      const required = dialog.getByRole('checkbox', { name });
      await expect(required).toBeChecked();
      await expect(required).toBeDisabled();
    }
    // Settings are offered now the shell draws their form (D-036); optional, so off until the person says so.
    const settings = dialog.getByRole('checkbox', { name: /its settings/ });
    await expect(settings).toBeEnabled();
    await expect(settings).not.toBeChecked();
    // Remote tools are offered now (D-041); optional, so off until the person says so.
    const tools = dialog.getByRole('checkbox', { name: /remote tools/ });
    await expect(tools).toBeEnabled();
    await expect(tools).not.toBeChecked();
    await expect(dialog.getByText('not available in this shell')).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Run' }).click();

    const frame = page.locator('iframe[data-window-id]');
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    expect(await frame.getAttribute('src')).toBeNull();
    await expect(page.frameLocator('iframe[data-window-id]').getByRole('heading', { name: 'Feed applet' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // A second look-up of a running applet, from the recent list, still resolves.
    await page.getByRole('button', { name: 'Open an applet' }).click();
    await page.getByRole('tab', { name: 'Recent' }).click();
    await page.getByRole('region', { name: 'Applets window' }).getByRole('listitem').filter({ hasText: 'Feed applet' }).getByRole('button', { name: 'Open' }).click();
    await expect(page.getByRole('region', { name: 'Applets window' }).getByRole('checkbox', { name: /posting to your network/ })).toBeChecked();
  });

  test('an applet whose file no server will give is found but not opened', async ({ page }) => {
    const applet = signApplet({ servers: ['https://down.blobs.test'] });
    await fakeNetwork(page, applet, { 'catalogue.test': 'holds' }, { 'down.blobs.test': 'down' });
    await signInFresh(page);
    await lookUp(page, applet.address(['wss://catalogue.test']));
    await expect(page.getByRole('alert')).toHaveText('The applet was found, but its file could not be downloaded right now. Try again later.');
  });
});

test('reopening a named applet from Recent keeps an exact event pointer pinned', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, { 'catalogue.test': 'holds', ...generalRelays('empty') }, { 'blobs.test': 'has' });
  await signInFresh(page);

  const pinned = nip19.neventEncode({ id: applet.event.id, relays: ['wss://catalogue.test'] });
  const entered = `nostr:${pinned}`;
  await lookUp(page, entered);
  const launcher = page.getByRole('region', { name: 'Applets window' });
  await launcher.getByRole('button', { name: 'Run' }).click();
  await expect(page.frameLocator('iframe[data-window-id]').getByRole('heading', { name: 'Feed applet' })).toBeVisible();
  const recent = await page.evaluate(() => JSON.parse(localStorage.getItem('kernl:recent:v1') ?? '[]'));
  expect(recent).toMatchObject([{ address: entered, title: 'Feed applet' }]);

  await page.getByRole('button', { name: 'Open an applet' }).click();
  await launcher.getByRole('tab', { name: 'Recent' }).click();
  await launcher.getByRole('listitem').filter({ hasText: 'Feed applet' }).getByRole('button', { name: 'Open' }).click();
  await expect(launcher.getByRole('heading', { name: 'Feed applet' })).toBeVisible();
});

test('an account held by a signing extension looks an applet up and runs it', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, { 'catalogue.test': 'holds', ...generalRelays('empty') }, { 'blobs.test': 'has' });
  const extension = await installSignerExtension(page);
  await page.goto(`${base}/app/`);
  await page.getByRole('button', { name: /^Browser extension/ }).click();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
  expect(extension.calls.getPublicKey).toBeGreaterThan(0);

  await lookUp(page, applet.address(['wss://catalogue.test']));
  const dialog = page.getByRole('region', { name: 'Applets window' });
  await expect(dialog.getByRole('heading', { name: 'Feed applet' })).toBeVisible();
  await dialog.getByRole('checkbox', { name: /posting to your network/ }).check();
  await dialog.getByRole('button', { name: 'Run' }).click();

  // The extension's window messages reach the shell's handler in the page and in the applet's frame; neither disturbs the applet.
  await expect(page.frameLocator('iframe[data-window-id]').getByRole('heading', { name: 'Feed applet' })).toBeVisible();
  await expect(page.locator('section.window')).toHaveAttribute('data-status', 'running');
  await expect(page.getByRole('button', { name: /^Guard/ })).toContainText('· 0');
});

test('a relay that never answers does not stop an applet another relay has', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, { 'silent.test': 'silent', 'catalogue.test': 'holds' }, { 'blobs.test': 'has' });
  await signInFresh(page);
  await lookUp(page, applet.address(['wss://silent.test', 'wss://catalogue.test']));
  await expect(page.getByRole('region', { name: 'Applets window' }).getByRole('heading', { name: 'Feed applet' })).toBeVisible({ timeout: 8000 });
});

test('relays that answer without the applet say there is none at that address', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  // The shell's built-in catalogues and its general relays answer too, so every relay asked has said it holds nothing.
  await fakeNetwork(page, applet, { 'general.test': 'empty', 'relay.napplet.soy': 'empty', 'relay.ditto.pub': 'empty', 'relay.nostr.com': 'empty', ...generalRelays('empty') }, { 'blobs.test': 'has' });
  await signInFresh(page);
  const address = applet.address(['wss://general.test']);
  await lookUp(page, address);
  await expect(page.getByRole('alert')).toHaveText('No applet was found at that address. Check it and try again.');
  // What was typed stays in the field so it can be corrected.
  await expect(page.getByRole('searchbox', { name: 'Find an applet' })).toHaveValue(address);
});

test('an applet its own relays do not have is found on the general relays', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  const network = await fakeNetwork(page, applet, { 'catalogue.test': 'empty', 'relay.napplet.soy': 'empty', 'relay.ditto.pub': 'empty', 'relay.nostr.com': 'empty', ...generalRelays('empty'), 'nos.lol': 'holds' }, { 'blobs.test': 'has' });
  await signInFresh(page);
  await lookUp(page, applet.address(['wss://catalogue.test']));
  await expect(page.getByRole('region', { name: 'Applets window' }).getByRole('heading', { name: 'Feed applet' })).toBeVisible();
  // The general relays are asked for the applet only after the address's own relays came up empty.
  // The store lists the general relays' applets as soon as it opens, so connection order says nothing,
  // and a lookup sent over a socket the store already opened is not always seen by the fake relay.
  const own = network.lookups.indexOf('catalogue.test');
  expect(own).toBeGreaterThanOrEqual(0);
  expect(network.lookups.slice(0, own)).not.toEqual(expect.arrayContaining(['nos.lol']));
});

test('an applet is found on the general relays when its own relays hang up', async ({ page }) => {
  test.setTimeout(45_000);
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, { ...generalRelays('down'), 'relay.primal.net': 'holds' }, { 'blobs.test': 'has' });
  await signInFresh(page);
  await lookUp(page, applet.address(['wss://dead.test', 'wss://gone.test']));
  await expect(page.getByRole('region', { name: 'Applets window' }).getByRole('heading', { name: 'Feed applet' })).toBeVisible({ timeout: 20_000 });
});

test('relays that are down are said as nothing to connect to, on this side, never as a mystery (D-039)', async ({ page }) => {
  test.setTimeout(60_000);
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  const applet = signApplet({ servers: ['https://blobs.test'] });
  // Hosts the fake network does not name are down: the socket closes before it opens, so no relay connects.
  await fakeNetwork(page, applet, {}, { 'blobs.test': 'has' });
  await signInFresh(page);
  await lookUp(page, applet.address(['wss://dead.test', 'wss://gone.test']));
  await expect(page.getByRole('alert')).toHaveText(/^The shell could not connect to any relay\./, { timeout: 30_000 });
  // The shell had words for this, so nothing was left in the console as unexpected.
  expect(warnings.filter((text) => text.includes('unexpected reason'))).toEqual([]);
});

test('relays that hold the connection and say nothing are said as not answering in time (D-039)', async ({ page }) => {
  test.setTimeout(60_000);
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, { 'dead.test': 'silent', 'gone.test': 'silent' }, { 'blobs.test': 'has' });
  await signInFresh(page);
  await lookUp(page, applet.address(['wss://dead.test', 'wss://gone.test']));
  await expect(page.getByRole('alert')).toHaveText('The applet relays did not answer in time. Try again in a moment.', { timeout: 40_000 });
});

test('text that is not an address is searched for, never looked up', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  const network = await fakeNetwork(page, applet, { 'catalogue.test': 'holds' }, { 'blobs.test': 'has' });
  await signInFresh(page);
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('searchbox', { name: 'Find an applet' }).fill('https://applets.example/about');
  await expect(page.getByRole('status').filter({ hasText: 'No applets match.' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Look up' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(network.lookups).toEqual([]);
});

test('the store hides an applet this shell cannot fully run until asked, then says what it needs', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'], requires: ['mesh'] });
  await fakeNetwork(page, applet, generalRelays('holds'), { 'blobs.test': 'has' });
  await signInFresh(page);
  await page.getByRole('button', { name: 'Open an applet' }).click();
  const listed = page.getByRole('list', { name: 'Applets' }).getByRole('listitem').filter({ hasText: 'Feed applet' });
  const toggle = page.getByRole('checkbox', { name: 'Show incompatible (1)' });
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  await expect(toggle).not.toBeChecked();
  await expect(listed).toHaveCount(0);
  if (proofs) {
    await page.screenshot({ path: `${proofs}/01-store-hidden-light.png`, animations: 'disabled' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: `${proofs}/01-store-hidden.png`, animations: 'disabled' });
    await page.emulateMedia({ colorScheme: 'light' });
  }
  await toggle.check();
  await expect(listed).toBeVisible();
  await expect(listed).toContainText('which this shell does not offer');
  if (proofs) {
    await page.screenshot({ path: `${proofs}/02-store-shown-light.png`, animations: 'disabled' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: `${proofs}/02-store-shown.png`, animations: 'disabled' });
    await page.emulateMedia({ colorScheme: 'light' });
  }
});

test('looking around needs no sign-in: a throwaway identity sees the real store and is gone on reload (D-044)', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, generalRelays('holds'), { 'blobs.test': 'has' });
  await page.goto(`${base}/app/`);
  await page.getByRole('button', { name: 'Just look around' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(page.getByRole('list', { name: 'Applets' }).getByRole('listitem').filter({ hasText: 'Feed applet' })).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('throwaway');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Who is at the keyboard?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Remembered/ })).toHaveCount(0);
});

test('what the live shell ran is not listed in the preview, which never reaches the network to open it', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, generalRelays('holds'), { 'blobs.test': 'has' });
  await page.goto(`${base}/app/`);
  await page.getByRole('button', { name: 'Just look around' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('button', { name: 'Open Feed applet' }).click({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('section.window')).toHaveAttribute('data-status', 'running');
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(page.getByRole('tab', { name: 'Recent' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Yours' }).click();
  await expect(page.getByText('Feed applet')).toHaveCount(0);
});

test('the person turns the guard off, and the live shell still has it off after a reload (D-086)', async ({ page }) => {
  const applet = signApplet({ servers: ['https://blobs.test'] });
  await fakeNetwork(page, applet, generalRelays('holds'), { 'blobs.test': 'has' });
  await signInFresh(page);
  const guard = page.getByRole('button', { name: /^Guard/ });
  await expect(guard).toHaveText('Guard · balanced · 0');
  await guard.click();
  await page.getByRole('radio', { name: /^off/ }).check();
  await expect(guard).toHaveText('Guard · off');
  expect(await page.evaluate(() => localStorage.getItem('kernl:guard:v1'))).toBe('{"profile":"off"}');
  await page.reload();
  await page.getByRole('button', { name: 'Just look around' }).click();
  await expect(page.getByRole('button', { name: /^Guard/ })).toHaveText('Guard · off');
});
