import type { Page } from '@playwright/test';
import { matchFilters, type Filter } from 'nostr-tools';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { expect, test } from './fixtures';
import { fakeNetwork, generalRelays, installSignerExtension, signApplet } from './live-network';

const RELAY = 'wss://relay.napplet.soy';
const RELAY_HOST = new URL(RELAY).hostname;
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
  const applets = Array.from({ length: 17 }, (_, index) => signApplet({ servers: [BLOBS], title: `Feed ${index + 1}`, requires: [], optional: [] }));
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
  await page.getByRole('button', { name: 'Open all 17 applets in Large stack' }).click();
  await page.getByRole('button', { name: 'Open all 17' }).click();
  await expect(page.locator('section.window[data-status="running"]')).toHaveCount(17);
  await expect(page.locator('iframe[data-window-id]')).toHaveCount(17);
  await expect(page.getByRole('region', { name: 'Applets window' })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 480 });
  const tab = page.getByRole('list', { name: 'Open windows' }).getByRole('button', { name: /Large stack/ });
  await tab.press('Enter');
  const members = page.getByRole('list', { name: 'Open applets in Large stack' }).getByRole('button');
  await expect(members).toHaveCount(17);
  await expect(members.last()).not.toBeInViewport();
  await members.first().hover();
  await page.mouse.wheel(0, 1000);
  await expect(members.last()).toBeInViewport({ ratio: 1 });
  await members.last().press('Enter');
  await expect(tab).toHaveAttribute('aria-expanded', 'false');
  await expect(tab).toContainText('Feed 17');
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
  const alpha = page.getByRole('button', { name: 'Open the applet in Alpha' });
  const beta = page.getByRole('button', { name: 'Open all 2 applets in Beta' });
  await expect(alpha).toHaveText('Open it');
  await expect(beta).toHaveText('Open all 2');

  await beta.click();
  await expect(beta).toHaveText('Opening…');
  await expect(alpha).toHaveText('Open it');
  await expect(alpha).toBeDisabled();
  await proof(page, '01-one-stack-opening');

  release();
  const review = page.getByRole('article');
  await expect(review).toContainText('Beta');
  await review.getByRole('button', { name: 'Back' }).click();
  await expect(alpha).toHaveText('Open it');
  await expect(beta).toHaveText('Open all 2');
  await expect(beta).toBeEnabled();
});

async function openInstallableStack(page: Page) {
  const notes = signApplet({ servers: [BLOBS], title: 'Notes', requires: [], optional: [] });
  const profiles = signApplet({ servers: [BLOBS], title: 'Profiles', requires: [], optional: [], html: '<!doctype html><title>Profiles</title>' });
  const members = [notes, profiles].map(({ pubkey }) => `35129:${pubkey}:feed`);
  const stack = finalizeEvent({
    kind: 30267,
    created_at: 1_790_000_000,
    content: '',
    tags: [['d', 'basics'], ['title', 'Basics'], ...members.map((address) => ['a', address, RELAY]), ['start', members[0]!]],
  }, generateSecretKey());
  const relays = { ...generalRelays('empty'), [RELAY_HOST]: 'holds', 'relay.ditto.pub': 'empty', 'relay.nostr.com': 'empty' } as const;
  const network = await fakeNetwork(page, [notes, profiles], relays, { [new URL(BLOBS).hostname]: 'has' }, [stack]);
  await installSignerExtension(page);
  await page.goto('/app/');
  await page.getByRole('button', { name: /^Browser extension/ }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  return { notes, profiles, network };
}

async function installedInYours(page: Page) {
  await page.getByRole('tab', { name: 'Yours' }).click();
  return page.locator('section.shell-section', { has: page.getByRole('heading', { name: 'Installed' }) }).getByRole('heading', { level: 4 });
}

test('installing a live stack puts every member in Yours without opening a window', async ({ page }) => {
  const { notes, profiles, network } = await openInstallableStack(page);
  await page.getByRole('button', { name: 'Install all 2 applets in Basics without opening any' }).click();
  await expect(page.getByRole('status')).toContainText('2 applets are installed.');
  expect(network.lookups).toContain(RELAY_HOST);
  expect([...network.blobRequests].sort()).toEqual([`${BLOBS}/${notes.hash}`, `${BLOBS}/${profiles.hash}`].sort());
  await expect(await installedInYours(page)).toHaveText(['Notes', 'Profiles']);
  await expect(page.locator('section.window[data-status]')).toHaveCount(0);
});

test('installing one live stack member puts only that member in Yours without opening a window', async ({ page }) => {
  const { profiles, network } = await openInstallableStack(page);
  await page.getByRole('button', { name: 'Show applets' }).click();
  const members = page.getByRole('list', { name: 'Applets in Basics' });
  const support = members.getByRole('listitem').filter({ has: page.getByRole('checkbox', { checked: false }) });
  await support.getByRole('button', { name: 'Install feed without opening it' }).click();
  await expect(page.getByRole('status')).toContainText('Profiles is installed.');
  expect(network.lookups).toContain(RELAY_HOST);
  expect(network.blobRequests).toEqual([`${BLOBS}/${profiles.hash}`]);
  await expect(await installedInYours(page)).toHaveText(['Profiles']);
  await expect(page.locator('section.window[data-status]')).toHaveCount(0);
});

// A stack shared as a link: `/app/?open=<30267 coordinate>` is the same lookup the Stacks tab does,
// so it lands on the same review, ticked by the same rule, and opens nothing the tab would not.
test('a stack’s address opens the stack itself, with only its publisher’s entry point ticked', async ({ page }) => {
  const notes = signApplet({ servers: [BLOBS], title: 'Notes', requires: [], optional: [] });
  const profiles = signApplet({ servers: [BLOBS], title: 'Profiles', requires: [], optional: [], html: '<!doctype html><title>Profiles</title>' });
  const members = [notes, profiles].map(({ pubkey }) => `35129:${pubkey}:feed`);
  const stack = finalizeEvent({
    kind: 30267,
    created_at: 1_790_000_000,
    content: '',
    tags: [['d', 'basics'], ['title', 'Basics'], ...members.map((address) => ['a', address, RELAY]), ['start', members[0]!]],
  }, generateSecretKey());
  const relays = { ...generalRelays('empty'), [RELAY_HOST]: 'holds', 'relay.ditto.pub': 'empty', 'relay.nostr.com': 'empty' } as const;
  const network = await fakeNetwork(page, [notes, profiles], relays, { [new URL(BLOBS).hostname]: 'has' }, [stack]);
  await installSignerExtension(page);
  await page.goto(`/app/?open=${encodeURIComponent(`30267:${stack.pubkey}:basics`)}`);
  await page.getByRole('button', { name: /^Browser extension/ }).click();

  const review = page.getByRole('article');
  await expect(review).toContainText('1 applet in Basics: Notes.');
  // The address is taken out of the URL before the stack is opened, so a reload starts at the shell.
  await expect(page).toHaveURL(/\/app\/$/);
  expect(network.lookups).toContain(RELAY_HOST);
  await proof(page, '01-stack-address-review');

  await review.getByRole('button', { name: 'Open this applet' }).click();
  await expect(page.locator('section.window[data-status="running"]')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Applets window' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(await installedInYours(page)).toHaveText(['Notes', 'Profiles']);
});

// A stack's link shows what is being looked up before its review lands: the stack, its count, and each
// applet as its lookup settles, while the relay holds the manifests back.
test('a stack’s link shows a detailed loading screen as its applets are checked, then its review', async ({ page }) => {
  const notes = signApplet({ servers: [BLOBS], title: 'Notes', requires: [], optional: [] });
  const profiles = signApplet({ servers: [BLOBS], title: 'Profiles', requires: [], optional: [], html: '<!doctype html><title>Profiles</title>' });
  const members = [notes, profiles].map(({ pubkey }) => `35129:${pubkey}:feed`);
  const stack = finalizeEvent({
    kind: 30267,
    created_at: 1_790_000_000,
    content: '',
    tags: [['d', 'basics'], ['title', 'Basics'], ['description', 'A starter set.'], ...members.map((address) => ['a', address, RELAY]), ['start', members[0]!]],
  }, generateSecretKey());
  const manifests = [notes.event, profiles.event];
  const pending: (() => void)[] = [];
  await page.routeWebSocket(/^wss:\/\//, (socket) => {
    socket.onMessage((raw) => {
      const [verb, id, ...filters] = JSON.parse(String(raw)) as [string, string, ...Filter[]];
      if (verb !== 'REQ') return;
      const onRelay = new URL(socket.url()).hostname === RELAY_HOST;
      const reply = (events: readonly (typeof manifests)[number][]): void => {
        if (onRelay) for (const event of events) if (matchFilters(filters, event)) socket.send(JSON.stringify(['EVENT', id, event]));
        socket.send(JSON.stringify(['EOSE', id]));
      };
      if (filters.some((filter) => filter.kinds?.includes(35129))) {
        if (onRelay) pending.push(() => reply(manifests));
        else reply([]);
        return;
      }
      reply(filters.some((filter) => filter.kinds?.includes(30267)) ? [stack] : []);
    });
  });
  await page.route(`${BLOBS}/**`, (route) => {
    const wanted = [notes, profiles].find(({ hash }) => route.request().url().endsWith(`/${hash}`)) ?? notes;
    return route.fulfill({ body: wanted.html, headers: { 'access-control-allow-origin': '*' } });
  });
  const releaseNext = async (): Promise<void> => {
    await expect.poll(() => pending.length).toBeGreaterThan(0);
    pending.shift()?.();
  };
  await installSignerExtension(page);
  await page.goto(`/app/?open=${encodeURIComponent(`30267:${stack.pubkey}:basics`)}`);
  await page.getByRole('button', { name: /^Browser extension/ }).click();

  const opening = page.getByRole('region', { name: 'Opening from a link' });
  const bar = opening.getByRole('progressbar', { name: "Checking the stack's applets" });
  await expect(opening).toBeVisible();
  await expect(opening).toContainText('Looking up the applets in Basics');
  await expect(opening).toContainText('A starter set.');
  await expect(opening).toContainText('2 applets · 1 opens · 0 of 2 checked');
  await expect(opening.getByRole('list', { name: 'Applets in Basics' }).getByRole('listitem')).toHaveCount(2);
  await expect(opening).toContainText('Checking applet 1 of 2…');
  await expect(bar).toHaveAttribute('aria-valuenow', '0');

  await releaseNext();
  await expect(bar).toHaveAttribute('aria-valuenow', '1');
  await expect(opening).toContainText('Notes');
  await expect(opening).toContainText('1 of 2 checked');
  await expect(opening).toContainText('Checking applet 2 of 2…');

  await releaseNext();
  await expect(page.getByRole('article')).toContainText('1 applet in Basics: Notes.');
  await expect(opening).toHaveCount(0);
});

// A link is not consent: following one resolves the stack and shows its review, and backing out leaves
// Yours, and the intent handlers, exactly as they were.
test('backing out of a stack’s address installs nothing', async ({ page }) => {
  const notes = signApplet({ servers: [BLOBS], title: 'Notes', requires: [], optional: [] });
  const profiles = signApplet({ servers: [BLOBS], title: 'Profiles', requires: [], optional: [], html: '<!doctype html><title>Profiles</title>' });
  const members = [notes, profiles].map(({ pubkey }) => `35129:${pubkey}:feed`);
  const stack = finalizeEvent({
    kind: 30267,
    created_at: 1_790_000_000,
    content: '',
    tags: [['d', 'basics'], ['title', 'Basics'], ...members.map((address) => ['a', address, RELAY]), ['start', members[0]!]],
  }, generateSecretKey());
  const relays = { ...generalRelays('empty'), [RELAY_HOST]: 'holds', 'relay.ditto.pub': 'empty', 'relay.nostr.com': 'empty' } as const;
  await fakeNetwork(page, [notes, profiles], relays, { [new URL(BLOBS).hostname]: 'has' }, [stack]);
  await installSignerExtension(page);
  await page.goto(`/app/?open=${encodeURIComponent(`30267:${stack.pubkey}:basics`)}`);
  await page.getByRole('button', { name: /^Browser extension/ }).click();

  const review = page.getByRole('article');
  await expect(review).toContainText('1 applet in Basics: Notes.');
  // What the link would install behind the applet that opens is said before the person answers.
  await expect(review).toContainText('One more applet is installed when you confirm, without a window.');
  await review.getByRole('button', { name: 'Back' }).click();

  await expect(await installedInYours(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.locator('section.window[data-status]')).toHaveCount(0);
});
