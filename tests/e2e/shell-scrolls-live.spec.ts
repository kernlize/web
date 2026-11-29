import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, type VerifiedEvent } from 'nostr-tools';
import wabtInit from 'wabt';
import { expect, test } from './fixtures';
import { fakeNetwork, generalRelays, signApplet } from './live-network';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';
const proofs = process.env.KERNL_PROOFS_DIR;
const READER = getPublicKey(generateSecretKey());
const SCROLL_RELAYS = { 'relay.napplet.soy': 'holds', ...generalRelays('holds') } as const;

// A scroll whose run never returns: only a shell that can stop the thread it runs on survives it.
const LOOP_WAT = `(module
  (memory (export "memory") 1)
  (func (export "alloc") (param i32) (result i32) (i32.const 1024))
  (func (export "run") (param i32) (loop $forever (br $forever)))
  (func (export "on_event") (param i32 i32 i32))
  (func (export "on_eose") (param i32)))`;

async function loopScroll(): Promise<VerifiedEvent> {
  const wabt = await wabtInit();
  const bytes = wabt.parseWat('loop.wat', LOOP_WAT).toBinary({}).buffer;
  return finalizeEvent({ kind: 1227, created_at: Math.floor(Date.now() / 1000), content: Buffer.from(bytes).toString('base64'), tags: [['name', 'Spin'], ['description', 'Never finishes.']] }, generateSecretKey());
}

// A published scroll that needs a note, so it does not fit the store (nostr-protocol/nips#2281's resonate example).
const published = JSON.parse(readFileSync(new URL('../../packages/modules/src/scrolls/fixtures/published.json', import.meta.url), 'utf8')) as { resonate: VerifiedEvent };

async function proof(page: Page, name: string): Promise<void> {
  if (!proofs) return;
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${proofs}/${name}-${scheme}.png`, animations: 'disabled' });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

async function signInReadOnly(page: Page): Promise<void> {
  await page.goto(`${base}/app/`);
  await page.getByRole('listitem').filter({ hasText: 'Read-only' }).getByRole('button', { name: 'Choose' }).click();
  await page.getByRole('textbox', { name: 'Identity' }).fill(READER);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('[data-phase="desktop"]')).toBeVisible();
}

test('a scroll that never returns is stopped in its worker, and the store offers the built-in', async ({ page }) => {
  const spin = await loopScroll();
  await fakeNetwork(page, signApplet({ servers: [] }), SCROLL_RELAYS, {}, [spin]);
  await page.addInitScript((choice) => localStorage.setItem('kernl:scrolls:slots:v1', choice), JSON.stringify({ store: { kind: 'event', id: spin.id, pubkey: spin.pubkey, relays: ['wss://relay.napplet.soy'], name: 'Spin' } }));
  await signInReadOnly(page);
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(page.getByRole('button', { name: /Listed by Spin/ })).toBeVisible();
  // The watchdog gives one call 5 s; the page must still answer while the worker spins.
  await expect(page.getByRole('alert')).toHaveText('Spin stopped: it worked past 5 s.', { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await proof(page, 'm10-scroll-ran-too-long');
  await page.getByRole('button', { name: 'Use built-in' }).click();
  await expect(page.getByRole('button', { name: /Listed by kernl store · built-in/ })).toBeVisible();
});

test('a published scroll that needs a note is listed only when asked, and says why it does not fit', async ({ page }) => {
  await fakeNetwork(page, signApplet({ servers: [] }), SCROLL_RELAYS, {}, [published.resonate]);
  await signInReadOnly(page);
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Scrolls' }).click();
  const scrolls = page.getByRole('list', { name: 'Scrolls' }).getByRole('listitem');
  await expect(scrolls).toHaveCount(1);
  await page.getByRole('checkbox', { name: /Show all/ }).check();
  await expect(scrolls).toHaveCount(2);
  const resonate = scrolls.filter({ hasText: 'resonate' });
  await expect(resonate).toContainText('Needs a note to run, which the store cannot give.');
  await proof(page, 'm5-does-not-fit');
  await resonate.getByRole('button', { name: 'View resonate' }).click();
  await expect(page.getByRole('button', { name: 'Use for the store' })).toBeDisabled();
});

test('with no scrolls on the scroll relays, the Scrolls tab says so and opens where they are set', async ({ page }) => {
  await fakeNetwork(page, signApplet({ servers: [] }), SCROLL_RELAYS, {});
  await signInReadOnly(page);
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Scrolls' }).click();
  await expect(page.getByText('No scrolls on your scroll relays yet.')).toBeVisible({ timeout: 40_000 });
  await proof(page, 'm6-no-scrolls-yet');
  await page.getByRole('button', { name: 'Scroll relays…' }).click();
  const settings = page.getByRole('region', { name: 'Settings window' });
  await expect(settings.getByRole('tab', { name: 'Servers', selected: true })).toBeVisible();
  await expect(settings.getByRole('heading', { name: 'Scroll relays' })).toBeVisible();
});
