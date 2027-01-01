import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import { getPublicKey, generateSecretKey, nip19 } from 'nostr-tools';
import { expect, test } from './fixtures';
import { UNAVAILABLE_WORDS, messagingError } from '../../apps/web/src/shell/messaging-reasons';
import { expectClean, expectCleanSettings } from './vocabulary';

/**
 * The live shell (no `?preview=1`), walked offline. Every socket the shell opens is answered by a
 * route that closes it at once, so nothing leaves the machine and the shell sees servers that are
 * down. Sign-in is read-only with a fresh key, which needs no signer. What is checked is what the
 * public-vocabulary spec checks for the preview, but against the real default servers from the
 * built core, whose names include words a person must never read (D-006).
 */

type Core = typeof import('@kernlize/core');
const core = (await import(pathToFileURL(resolve(import.meta.dirname, '../../packages/core/dist/index.js')).href)) as Core;
const ACCOUNT = getPublicKey(generateSecretKey());
const ADDRESS = nip19.naddrEncode({ kind: 35128, pubkey: ACCOUNT, identifier: 'probe', relays: ['wss://relay.example.org'] });

async function offline(page: Page, mode: 'close' | 'silent' = 'close'): Promise<void> {
  await page.routeWebSocket(/.*/, (socket) => {
    if (mode === 'close') socket.close();
    else socket.onMessage(() => undefined);
  });
}

async function signInReadOnly(page: Page, path = '/app/'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Who is at the keyboard?' })).toBeVisible();
  await page.getByRole('button', { name: /^Read-only/ }).click();
  await page.getByRole('textbox', { name: 'Identity' }).fill(ACCOUNT);
  await expectClean(page, 'read-only sign-in, filled');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('[data-phase="desktop"]')).toBeVisible();
}

test('the live sign-in names no protocol', async ({ page }) => {
  await offline(page);
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'Who is at the keyboard?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try the preview' })).toHaveCount(0);
  await expectClean(page, 'live sign-in');
  for (const item of ['Remote signer', 'Read-only', 'Create a local identity', 'Passkey']) {
    await page.getByRole('button', { name: new RegExp(`^${item}`) }).click();
    await expectClean(page, `live sign-in: ${item}`);
    await page.getByRole('button', { name: 'Back' }).click();
  }
  await page.getByRole('button', { name: /^Other sign-in options/ }).click();
  await expectClean(page, 'live sign-in: other options');
});

test('the live settings show every default relay and file server by its own host, in words that name no protocol', async ({ page }) => {
  await offline(page);
  await signInReadOnly(page);
  await expectClean(page, 'live desktop');
  // Every section is read once, which also draws it: the lists below are spread over Servers and Connections.
  const settings = await expectCleanSettings(page, 'live settings');
  // The shell's own relay lists, the file servers uploads use while the identity has chosen none (D-033),
  // the general relays again, which introduce people while the person has chosen none (D-043), and where scrolls are looked for (D-078).
  const defaults = [...Object.values(core.DEFAULT_RELAY_TIERS).flat(), ...core.DEFAULT_FILE_SERVERS, ...core.DEFAULT_RELAY_TIERS.super, ...core.DEFAULT_SCROLL_RELAYS];
  const shown = await page.locator('[data-address]').evaluateAll((items) => items.map((item) => item.getAttribute('data-address')));
  expect(shown.sort()).toEqual([...defaults].sort());
  // Every one is shown by its own host, nothing dropped and no nickname, even where the host holds a word the shell avoids (D-051).
  await settings.getByRole('tab', { name: 'Servers' }).click();
  for (const address of [...Object.values(core.DEFAULT_RELAY_TIERS).flat(), ...core.DEFAULT_FILE_SERVERS, ...core.DEFAULT_SCROLL_RELAYS]) {
    await expect(settings.locator(`[data-address="${address}"]`).first()).toContainText(new URL(address).host);
  }
  // It is both an applet relay and a scroll relay by default.
  await expect(page.getByText('relay.napplet.soy', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove relay.napplet.soy from Applet relays' })).toBeVisible();
  // A read-only account can neither sign nor decrypt, so private, legacy, ratchet and group messages all ask for a different account (D-016).
  await settings.getByRole('tab', { name: 'Messages' }).click();
  await expect(settings.getByText(UNAVAILABLE_WORDS['signer-cannot-encrypt'] as string).first()).toBeVisible();
  expect(await settings.getByText(UNAVAILABLE_WORDS['signer-cannot-encrypt'] as string).count()).toBeGreaterThanOrEqual(3);
  // Every provider is listed in the user's order, the group one included, and none is recommended.
  for (const name of ['Private messages', 'Legacy messages', 'Ratchet sessions', 'Group sessions']) await expect(settings.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // Messages is the applet the shell ships; with no provider that can run, it says so in its own frame.
  await page.getByRole('button', { name: /^Messages, \d+ unread$/ }).click();
  await expect(page.locator('section.window')).toHaveAttribute('data-status', 'running');
  await expect(page.frameLocator('iframe[data-window-id]').getByRole('button', { name: 'Retry' }).first()).toBeVisible();
  await expectClean(page, 'live messages');
  await page.getByRole('button', { name: /^Guard/ }).first().click();
  await expectClean(page, 'live guard');
});

test('a link shows what it is opening, and never shows the address it was asked to open', async ({ page }) => {
  await offline(page, 'silent');
  await signInReadOnly(page, `/app/?open=${encodeURIComponent(ADDRESS)}`);
  const opening = page.getByRole('region', { name: 'Opening from a link' });
  await expect(opening).toBeVisible();
  await expect(opening).toContainText('Looking for probe');
  await expect(opening).toContainText(`${ACCOUNT.slice(0, 8)}…${ACCOUNT.slice(-4)}`);
  await expect(opening).toContainText('relay.example.org');
  await expect(opening).toContainText('Looking for the signed release and checking its identity…');
  expect(await page.locator('body').innerText()).not.toContain(ADDRESS);
  expect(await page.locator('body').innerText()).not.toContain(encodeURIComponent(ADDRESS));
  await expectClean(page, 'opening from a link');
});

test('every reason the core gives for an unavailable provider has plain words', () => {
  for (const reason of Object.values(core.MESSAGING_UNAVAILABLE_REASONS)) {
    expect(UNAVAILABLE_WORDS[reason], reason).toBeDefined();
    expect(messagingError(new Error(`unavailable:${reason}`)), reason).toBe(UNAVAILABLE_WORDS[reason]);
  }
  expect(messagingError(new Error('something raw:with-a-code'))).toBe('That did not work. Try again.');
});

test('the sign-in choices are one list, with no headings that split it (D-080)', async ({ page }) => {
  await offline(page);
  await page.goto('/app/');
  await expect(page.getByRole('list', { name: 'Ways to sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Sign in another way' })).toHaveCount(0);
});
