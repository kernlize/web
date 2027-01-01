import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fakeNetwork, generalRelays, installSignerExtension, signApplet } from './live-network';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

/**
 * The sign-in list puts the remote signer first, then the signing extension (disabled when the
 * page has none), then any wallet that is ready, a passkey, a new local identity, looking around
 * and a read-only identity (D-098). A wallet that cannot be used waits behind "Other sign-in
 * options" with a link to get it. The wallets here are stand-ins injected into the page the way
 * the real ones inject themselves; OneKey's is the test signer under OneKey's own name, so
 * signing in with it runs the real path.
 *
 * Every test runs through each signer module the shell can sign in through (D-089), chosen by
 * the page's `?signer=`: what a person sees and does is the same whichever one a build picks.
 */

const BLANK = '<!doctype html><html><head><meta charset="utf-8"><title>Blank</title></head><body></body></html>';

async function live(page: Page): Promise<void> {
  const applet = signApplet({ servers: ['https://blobs.test'], requires: [], optional: [], html: BLANK });
  await fakeNetwork(page, applet, { 'catalogue.test': 'holds', ...generalRelays('empty') }, { 'blobs.test': 'has' });
}

/** OneKey puts one provider both under its own name and where a signing extension goes. */
async function installOneKey(page: Page): Promise<string> {
  const signer = await installSignerExtension(page);
  await page.addInitScript(() => {
    const win = window as unknown as { nostr?: unknown; $onekey?: { nostr?: unknown } };
    win.$onekey = { nostr: win.nostr };
  });
  return signer.pubkey;
}

/** MetaMask announcing itself (EIP-6963), with Snaps. */
async function installMetaMask(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const provider = { request: async ({ method }: { method: string }) => (method === 'wallet_getSnaps' ? {} : null) };
    window.addEventListener('eip6963:requestProvider', () => {
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'test', icon: '' }, provider } }));
    });
  });
}

async function passkeys(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
  });
}

/**
 * sigport's panel names its list after the screen's title and draws "Remembered identities" as no
 * heading (sigport/sigport#31, 1 and 3), so these find them by place; the test that finds them by name
 * is the one that waits on that issue.
 */
const PANEL = 'sigport-panel';
const list = (page: Page, signer: string) => (signer === PANEL ? page.locator('sigport-signin [part~="list"]') : page.getByRole('list', { name: 'Ways to sign in' }));
const remembered = (page: Page, signer: string) => (signer === PANEL ? page.getByText('Remembered identities', { exact: true }) : page.getByRole('heading', { name: 'Remembered identities' }));

/** Each row's way in: kernl's screen names it `data-method`, sigport's panel `data-adapter` with its own ids for two of them. */
const rows = (page: Page, signer: string) => list(page, signer).locator(':scope > li > button:is([data-method], [data-adapter])');
const methods = async (page: Page, signer: string): Promise<string[]> =>
  rows(page, signer).evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-method') ?? ({ local: 'create', guest: 'look' } as Record<string, string>)[button.getAttribute('data-adapter') ?? ''] ?? button.getAttribute('data-adapter') ?? ''));
/** The first row is the one the browser's setup puts first. */
const first = (page: Page, signer: string, method: string) => expect.poll(async () => (await methods(page, signer))[0]).toBe(method);

/** WebAuthn refuses an IP address as the site a passkey belongs to, so the shell is opened by name. */
function byName(baseURL: string | undefined, signer: string): string {
  const url = new URL(`${base}/app/?signer=${signer}`, baseURL);
  if (url.hostname === '127.0.0.1') url.hostname = 'localhost';
  return url.href;
}

for (const signer of (process.env.SIGNERS?.split(',') ?? ['kernl', 'sigport', 'sigport-panel']) as const) {
  test.describe(`through the ${signer} signer`, () => {
    test('names its list and its remembered identities for whoever reads the page aloud', async ({ page }) => {
      test.fail(signer === PANEL, "sigport/sigport#31, 1 and 3: the panel's list is named after the title, and its remembered identities have no heading");
      await live(page);
      await page.goto(`${base}/app/?signer=${signer}`);
      await expect(page.getByRole('list', { name: 'Ways to sign in' })).toBeVisible();
      await page.getByRole('button', { name: /^Create a local identity/ }).click();
      await page.getByLabel(/^Password/).fill('correct horse battery');
      await page.getByLabel('Repeat the password').fill('correct horse battery');
      await page.getByRole('button', { name: 'Create and sign in' }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Remembered identities' })).toBeVisible();
    });
    test('the preview offers itself and pairs with nobody', async ({ page }) => {
      await page.goto(`${base}/app/?preview=1&signer=${signer}`);
      await expect(page.locator('section.signin')).toHaveAttribute('data-signer', signer);
      await expect(page.getByRole('button', { name: /^Try the preview/ })).toBeVisible();
      await page.getByRole('button', { name: /^Remote signer/ }).click();
      await page.getByRole('button', { name: 'Scan the QR code (Amber)' }).click();
      await expect(page.getByRole('img', { name: 'Pairing code as a QR code' })).toBeVisible();
      await expect(page.getByText('The preview never reaches the network, so no signer can answer here.')).toBeVisible();
      await page.getByRole('button', { name: 'Back' }).click();
      await page.getByRole('button', { name: /^Try the preview/ }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
    });

    test('the remote signer leads, and the signing extension follows it', async ({ page }) => {
      await live(page);
      await installSignerExtension(page);
      await page.goto(`${base}/app/?signer=${signer}`);
      await expect(page.locator('section.signin')).toHaveAttribute('data-signer', signer);
      await first(page, signer, 'remote');
      expect(await methods(page, signer)).toEqual(['remote', 'extension', 'passkey', 'create', 'look', 'readonly']);
      await expect(rows(page, signer).first()).toHaveClass(/top/);
    });

    test('a wallet that can sign follows the extension, and one that cannot waits behind the other options', async ({ page }) => {
      await live(page);
      const pubkey = await installOneKey(page);
      await installMetaMask(page);
      await page.goto(`${base}/app/?signer=${signer}`);
      await first(page, signer, 'remote');
      expect(await methods(page, signer)).toEqual(['remote', 'extension', 'onekey', 'passkey', 'create', 'look', 'readonly']);
      await expect(page.getByRole('button', { name: /^Browser extension/ })).toBeDisabled();
      await expect(page.getByRole('link', { name: 'About Browser extension' })).toHaveAttribute('href', /07\.md$/);

      await page.getByRole('button', { name: /Other sign-in options \(2\)/ }).click();
      await expect(page.getByRole('button', { name: /^MetaMask Not ready yet/ })).toBeDisabled();
      await expect(page.getByRole('link', { name: 'Get OKX Wallet' })).toHaveAttribute('href', 'https://web3.okx.com/download');

      await page.getByRole('button', { name: /^OneKey/ }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kernl:accounts:v1') ?? '[]'))).toEqual([expect.objectContaining({ type: 'onekey', pubkey })]);
    });

    test('a passkey signs in, and brings the same identity back after a reload', async ({ page, baseURL }) => {
      await live(page);
      await passkeys(page);
      await page.goto(byName(baseURL, signer));
      await first(page, signer, 'remote');
      expect(await methods(page, signer)).toEqual(['remote', 'extension', 'passkey', 'create', 'look', 'readonly']);

      await page.getByRole('button', { name: /^Passkey/ }).click();
      await page.getByRole('button', { name: 'Make a new passkey' }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('kernl:accounts:v1') ?? '[]') as Array<{ type: string; pubkey: string; signer: unknown }>);
      expect(stored).toEqual([expect.objectContaining({ type: 'passkey', signer: { credentialId: expect.any(String) } })]);

      await page.reload();
      await expect(remembered(page, signer)).toBeVisible();
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
      const after = await page.evaluate(() => JSON.parse(localStorage.getItem('kernl:accounts:v1') ?? '[]') as Array<{ pubkey: string }>);
      expect(after.map((entry) => entry.pubkey)).toEqual([stored[0]!.pubkey]);

      // Using the passkey again from its row, not from the remembered identity, still leaves one identity.
      await page.reload();
      await page.getByRole('button', { name: /^Passkey/ }).click();
      await page.getByRole('button', { name: 'Use my passkey' }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
      const again = await page.evaluate(() => JSON.parse(localStorage.getItem('kernl:accounts:v1') ?? '[]') as Array<{ pubkey: string }>);
      expect(again.map((entry) => entry.pubkey)).toEqual([stored[0]!.pubkey]);
    });

    test('a password identity restored on reload waits for its password instead of opening a desktop that cannot sign', async ({ page }) => {
      await live(page);
      await page.goto(`${base}/app/?signer=${signer}`);
      await page.getByRole('button', { name: /^Create a local identity/ }).click();
      await page.getByLabel(/^Password/).fill('correct horse battery');
      await page.getByLabel('Repeat the password').fill('correct horse battery');
      await page.getByRole('button', { name: 'Create and sign in' }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();

      await page.reload();
      await expect(remembered(page, signer)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.getByLabel('Password').fill('correct horse battery');
      await page.getByRole('button', { name: 'Unlock' }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
    });
  });
}
