import type { Page } from '@playwright/test';
import { expect, openSettings, test } from './fixtures';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';
const proofs = process.env.KERNL_PROOFS_DIR;

/** Light and dark proofs of what is on screen, when `KERNL_PROOFS_DIR` asks for them. */
async function proof(page: Page, name: string): Promise<void> {
  if (!proofs) return;
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${proofs}/${name}-${scheme}.png`, animations: 'disabled' });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

async function openStore(page: Page): Promise<void> {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(page.getByRole('list', { name: 'Applets' }).getByRole('listitem')).toHaveCount(3);
}

const applets = (page: Page) => page.getByRole('list', { name: 'Applets' }).getByRole('listitem');
const scrolls = (page: Page) => page.getByRole('list', { name: 'Scrolls' }).getByRole('listitem');

test('the store names its scroll, shows the requests it made, and swaps to another and back', async ({ page }) => {
  await openStore(page);
  const chip = page.getByRole('button', { name: /Listed by kernl store · built-in/ });
  await expect(chip).toBeVisible();
  await proof(page, 'm1-store-built-in');

  await chip.click();
  const menu = page.getByRole('group', { name: 'The store’s scroll' });
  await expect(menu.getByRole('heading', { name: 'kernl store' })).toBeVisible();
  await expect(menu).toContainText('sha256');
  await proof(page, 'm2-chip-menu');

  await menu.getByRole('button', { name: 'Requests' }).click();
  await expect(menu).toContainText('{"kinds":[35129,15129],"limit":500}');
  await expect(menu).toContainText('{"kinds":[5],"#k":["35129","15129"],"limit":500}');
  await expect(menu).toContainText('3 listed');
  await proof(page, 'm3-requests');

  await page.getByRole('tab', { name: 'Scrolls' }).click();
  await expect(scrolls(page)).toHaveCount(3);
  await expect(scrolls(page).first()).toContainText('kernl store');
  await expect(scrolls(page).first()).toContainText('in use');
  await expect(page.getByRole('note')).toContainText('Scrolls shows the built-in and two samples');
  await proof(page, 'm4-m12-scrolls-tab-preview');

  await page.getByRole('searchbox', { name: 'Find a scroll' }).fill('writ');
  await expect(scrolls(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'View Writing' }).click();
  await expect(page.getByRole('heading', { name: 'Writing' })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('the store: 500');
  await proof(page, 'm7-scroll-detail');

  await page.getByRole('button', { name: 'Use for the store' }).click();
  await expect(page.getByRole('heading', { name: 'List the store with Writing?' })).toBeVisible();
  await expect(page.getByText('{"kinds":[35129,15129],"#t":["writing"],"limit":500}', { exact: false })).toBeVisible();
  await proof(page, 'm8-confirm-swap');

  await page.getByRole('button', { name: 'Use it' }).click();
  await expect(page.getByRole('button', { name: /Listed by Writing/ })).toBeVisible();
  await expect(applets(page)).toHaveCount(1);
  await expect(applets(page).first()).toContainText('Notes');
  await proof(page, 'm9-store-after-swap');

  // The choice survives a reload: it is a saved pointer, not a session setting (D-078).
  await page.reload();
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(page.getByRole('button', { name: /Listed by Writing/ })).toBeVisible();
  await expect(applets(page)).toHaveCount(1);

  await page.getByRole('button', { name: /Listed by Writing/ }).click();
  await page.getByRole('group', { name: 'The store’s scroll' }).getByRole('button', { name: 'Use built-in' }).click();
  await expect(page.getByRole('button', { name: /Listed by kernl store · built-in/ })).toBeVisible();
  await expect(applets(page)).toHaveCount(3);
});

test('a chosen scroll no relay has fails in the store, and the built-in is one click away', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.evaluate(() => localStorage.setItem('preview:kernl:scrolls:slots:v1', JSON.stringify({ store: { kind: 'event', id: 'f'.repeat(64), pubkey: 'e'.repeat(64), relays: [], name: 'Gone' } })));
  await page.reload();
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(page.getByRole('alert')).toHaveText('Gone could not be found on your scroll relays.');
  await expect(applets(page)).toHaveCount(0);
  await proof(page, 'm11-scroll-not-found');

  await page.getByRole('button', { name: 'Use built-in' }).click();
  await expect(applets(page)).toHaveCount(3);
});

test('a pasted scroll address that no relay has says so', async ({ page }) => {
  await openStore(page);
  await page.getByRole('tab', { name: 'Scrolls' }).click();
  await page.getByRole('searchbox', { name: 'Find a scroll' }).fill('a'.repeat(64));
  await expect(page.getByRole('heading', { name: 'Open this scroll' })).toBeVisible();
  await proof(page, 'm6-pasted-address');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('alert')).toHaveText('That scroll could not be found on your scroll relays.');
});

test('Settings → Servers lists the scroll relays and the outbox switch, and both persist', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const panel = await openSettings(page, 'Servers');
  const card = panel.locator('[data-tier="scrolls"]');
  await expect(card.getByRole('heading', { name: 'Scroll relays' })).toBeVisible();
  await expect(card.locator('li[data-address]')).toHaveCount(3);
  const outbox = card.getByRole('checkbox', { name: "Also ask the publisher's outbox" });
  await expect(outbox).toBeChecked();
  await card.getByRole('textbox', { name: 'Add a scroll relay' }).fill('relay.example.com');
  await card.getByRole('button', { name: 'Add' }).click();
  await expect(card.locator('li[data-address="wss://relay.example.com"]')).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await proof(page, 'm13-scroll-relays');
  await outbox.uncheck();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('preview:kernl:scrolls:lookup:v1') ?? '{}'));
  expect(stored).toMatchObject({ outbox: false, relays: expect.arrayContaining(['wss://relay.example.com']) });
});
