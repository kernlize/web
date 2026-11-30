import type { Page } from '@playwright/test';
import { matchFilters, type Filter } from 'nostr-tools';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { expect, test } from './fixtures';
import { installSignerExtension, signApplet } from './live-network';

const RELAY = 'wss://relay.napplet.soy';
const BLOBS = 'https://blobs.test';
const proofs = process.env.KERNL_PROOFS_DIR;

async function proof(page: Page, name: string): Promise<void> {
  if (!proofs) return;
  await page.screenshot({ path: `${proofs}/${name}-light.png`, animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: `${proofs}/${name}.png`, animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'light' });
}

// Seventeen distinct manifests for the same small artifact exceed the core's cap on waiting plans.
test('a live stack larger than the admission queue opens every selected applet', async ({ page }) => {
  const applets = Array.from({ length: 17 }, () => signApplet({ servers: [BLOBS], requires: [], optional: [] }));
  const stack = finalizeEvent({
    kind: 30267,
    created_at: 1_790_000_000,
    content: '',
    tags: [['d', 'large'], ['title', 'Large stack'], ...applets.map(({ pubkey }) => ['a', `35129:${pubkey}:feed`, RELAY])],
  }, generateSecretKey());
  const events = [stack, ...applets.map(({ event }) => event)];
  await page.routeWebSocket(/^wss:\/\//, (socket) => {
    socket.onMessage((raw) => {
      const [verb, id, ...filters] = JSON.parse(String(raw)) as [string, string, ...Filter[]];
      if (verb !== 'REQ') return;
      if (new URL(socket.url()).hostname === new URL(RELAY).hostname) {
        for (const event of events) if (matchFilters(filters, event)) socket.send(JSON.stringify(['EVENT', id, event]));
      }
      socket.send(JSON.stringify(['EOSE', id]));
    });
  });
  await page.route(`${BLOBS}/**`, (route) => route.fulfill({ body: applets[0]!.html, headers: { 'access-control-allow-origin': '*' } }));
  await installSignerExtension(page);
  await page.goto('/app/');
  await page.getByRole('button', { name: /^Browser extension/ }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  await page.getByRole('button', { name: 'Open 17 of the 17 in Large stack, installing the rest' }).click();
  await page.getByRole('button', { name: 'Open all 17' }).click();
  await expect(page.locator('section.window[data-status="running"]')).toHaveCount(17);
  await expect(page.locator('iframe[data-window-id]')).toHaveCount(17);
  await expect(page.getByRole('region', { name: 'Applets window' })).toHaveCount(0);
});

// The relay holds back the applets' manifests until the test lets them through, so the stack stays
// "Opening…" for as long as the assertions take, the way a slow relay leaves it for seconds.
test('only the live stack being opened says it is opening, and the others keep their words', async ({ page }) => {
  const applets = Array.from({ length: 3 }, () => signApplet({ servers: [BLOBS], requires: [], optional: [] }));
  const publisher = generateSecretKey();
  const stackOf = (d: string, title: string, members: typeof applets) => finalizeEvent({
    kind: 30267,
    created_at: 1_790_000_000,
    content: '',
    tags: [['d', d], ['title', title], ...members.map(({ pubkey }) => ['a', `35129:${pubkey}:feed`, RELAY])],
  }, publisher);
  const stacks = [stackOf('alpha', 'Alpha', applets.slice(0, 1)), stackOf('beta', 'Beta', applets.slice(1))];
  const manifests = applets.map(({ event }) => event);
  let release!: () => void;
  const released = new Promise<void>((done) => (release = done));
  await page.routeWebSocket(/^wss:\/\//, (socket) => {
    socket.onMessage((raw) => {
      const [verb, id, ...filters] = JSON.parse(String(raw)) as [string, string, ...Filter[]];
      if (verb !== 'REQ') return;
      const onRelay = new URL(socket.url()).hostname === new URL(RELAY).hostname;
      const reply = (events: readonly (typeof stacks)[number][]): void => {
        if (onRelay) for (const event of events) if (matchFilters(filters, event)) socket.send(JSON.stringify(['EVENT', id, event]));
        socket.send(JSON.stringify(['EOSE', id]));
      };
      if (filters.some((filter) => filter.kinds?.includes(35129))) void released.then(() => reply(manifests));
      else reply(stacks);
    });
  });
  await page.route(`${BLOBS}/**`, (route) => route.fulfill({ body: applets[0]!.html, headers: { 'access-control-allow-origin': '*' } }));
  await installSignerExtension(page);
  await page.goto('/app/');
  await page.getByRole('button', { name: /^Browser extension/ }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  const alpha = page.getByRole('button', { name: 'Open 1 of the 1 in Alpha, installing the rest' });
  const beta = page.getByRole('button', { name: 'Open 2 of the 2 in Beta, installing the rest' });
  await expect(alpha).toHaveText('Open all');
  await expect(beta).toHaveText('Open all');

  await beta.click();
  await expect(beta).toHaveText('Opening…');
  await expect(alpha).toHaveText('Open all');
  await expect(alpha).toBeDisabled();
  await proof(page, '01-one-stack-opening');

  release();
  const review = page.getByRole('article');
  await expect(review).toContainText('Beta');
  await review.getByRole('button', { name: 'Back' }).click();
  await expect(alpha).toHaveText('Open all');
  await expect(beta).toHaveText('Open all');
  await expect(beta).toBeEnabled();
});
