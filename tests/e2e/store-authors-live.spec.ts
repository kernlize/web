import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { nip19 } from 'nostr-tools';
import { finalizeEvent, generateSecretKey, getPublicKey, type VerifiedEvent } from 'nostr-tools/pure';
import { expect, test } from './fixtures';
import { expectClean } from './vocabulary';
import { APPLET_HTML, fakeNetwork, generalRelays, type SignedApplet } from './live-network';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';
const proofs = process.env.KERNL_PROOFS_DIR;
const READER = getPublicKey(generateSecretKey());
const RELAYS = { 'relay.napplet.soy': 'holds', 'purplepag.es': 'holds', 'relay.nos.social': 'holds', ...generalRelays('holds') } as const;
const PICTURE = 'https://pics.example/ada.png';
const BLOBS = 'blobs.example';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
/** Long enough that the store's short profile cuts it off. */
const ABOUT = 'Writes small applets for reading. '.repeat(3) + 'Mostly feeds and readers, all free.\nLives near the sea, reads on the train, and answers mail on Sundays. '.repeat(3);

/** A small two-tone PNG, so the avatar has something to show. */
function picture(): Buffer {
  const size = 48;
  const crc = (bytes: Buffer): number => {
    let value = ~0;
    for (const byte of bytes) {
      value ^= byte;
      for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
    }
    return ~value >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows: number[] = [];
  for (let y = 0; y < size; y += 1) {
    rows.push(0);
    for (let x = 0; x < size; x += 1) rows.push(...(x + y < size ? [233, 120, 82] : [62, 92, 168]));
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}

interface Published {
  readonly applet: SignedApplet;
  readonly extra: readonly VerifiedEvent[];
  /** The bytes of the earlier versions and of the profile applet, by hash. */
  readonly blobs: ReadonlyMap<string, string>;
}

/** Another publisher's applet that opens profiles, and writes down each one it is asked for. */
const PEOPLE_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>People</title></head><body><h1>People</h1><ol id="asked"></ol><script>
window.napplet.intent.onDelivery((delivery) => {
  const item = document.createElement('li');
  item.textContent = 'Asked to open the profile of ' + delivery.payload.pubkey;
  document.getElementById('asked').append(item);
});
</script></body></html>`;

function profileApplet(): VerifiedEvent {
  return finalizeEvent({
    kind: 35129,
    created_at: 1_790_000_000,
    content: 'Who someone is.',
    tags: [['d', 'people'], ['x', sha256(PEOPLE_HTML)], ['title', 'People'], ['R', 'intent'], ['z', 'profile'], ['i', 'napplet:profile/open', 'pubkey'], ['server', `https://${BLOBS}`]],
  }, generateSecretKey());
}

const earlierHtml = (n: number): string => APPLET_HTML.replace('it runs', `it runs, version ${n}`);
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** An applet by a person with a profile, published three times before: two pinned versions, and one from a stranger that is not counted. */
function publish(): Published {
  const secret = generateSecretKey();
  const pubkey = getPublicKey(secret);
  const hash = sha256(APPLET_HTML);
  const coordinate = `35129:${pubkey}:feed`;
  const manifest = (kind: number, at: number, tags: string[][], key = secret, bytes = hash): VerifiedEvent =>
    finalizeEvent({ kind, created_at: at, content: 'A feed of the people you follow, newest first.', tags: [['x', bytes], ['title', 'Feed applet'], ['R', 'identity'], ['server', `https://${BLOBS}`], ['t', 'social'], ...tags] }, key);
  const event = manifest(35129, 1_790_000_000, [['d', 'feed']]);
  const earlier = new Map([1, 2].map((n) => [sha256(earlierHtml(n)), earlierHtml(n)]));
  const blobs = new Map([...earlier, [sha256(PEOPLE_HTML), PEOPLE_HTML]]);
  const [second = '', first = ''] = [...earlier.keys()].reverse();
  const pinned = manifest(5129, 1_789_000_000, [['a', coordinate], ['source', 'https://git.example/feed'], ['source-commit', COMMIT]], secret, second);
  const older = manifest(5129, 1_788_000_000, [['a', coordinate]], secret, first);
  const stranger = manifest(5129, 1_789_500_000, [['a', coordinate]], generateSecretKey());
  const profile = finalizeEvent({ kind: 0, created_at: 1_790_000_000, tags: [], content: JSON.stringify({ name: 'Ada Lovelace', picture: PICTURE, nip05: 'ada@example.com', about: ABOUT }) }, secret);
  const applet: SignedApplet = { event, html: APPLET_HTML, hash, pubkey, address: (relays) => nip19.naddrEncode({ kind: 35129, pubkey, identifier: 'feed', relays: [...relays] }) };
  return { applet, extra: [pinned, older, stranger, profile, profileApplet()], blobs };
}

async function proof(page: Page, name: string): Promise<void> {
  if (!proofs) return;
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${proofs}/${name}-${scheme}.png`, animations: 'disabled' });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

const clipboard = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

async function start(page: Page): Promise<Published> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const published = publish();
  await fakeNetwork(page, published.applet, RELAYS, { [BLOBS]: 'has' }, published.extra);
  // Registered after the fake network's, so it is asked first and hands the rest back.
  await page.route(`https://${BLOBS}/**`, (route) => {
    const html = published.blobs.get(route.request().url().split('/').pop() ?? '');
    return html ? route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: html }) : route.fallback();
  });
  // Ada's NIP-05 address: her domain names her key.
  await page.route('https://example.com/.well-known/nostr.json?name=ada', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ names: { ada: published.applet.pubkey } }) }),
  );
  await page.route(PICTURE, (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: picture() }));
  await page.goto(`${base}/app/`);
  await page.getByRole('button', { name: /^Read-only/ }).click();
  await page.getByRole('textbox', { name: 'Identity' }).fill(READER);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('[data-phase="desktop"]')).toBeVisible();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  return published;
}

const avatarLoaded = (locator: ReturnType<Page['locator']>) => expect.poll(() => locator.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

test("an author's name in the store shows their profile and applets, and Authors lists everyone who publishes", async ({ page }) => {
  const { applet } = await start(page);
  const row = page.getByRole('list', { name: 'Applets' }).getByRole('listitem').filter({ hasText: 'Feed applet' });
  const author = row.getByRole('button', { name: 'Ada Lovelace' });
  await expect(author).toBeVisible();
  await expect(row).toContainText('by Ada Lovelace');
  await avatarLoaded(author.locator('img'));
  await proof(page, 'store-list-author');

  // Their name opens their page in the store: a short profile, then the applets they published.
  await author.click();
  const store = page.getByRole('region', { name: 'Applets window' });
  const profile = store.getByRole('region', { name: 'Author' });
  await expect(profile.getByRole('heading', { name: 'Ada Lovelace' })).toBeVisible();
  await expect(profile).toContainText('ada@example.com');
  await expect(profile.getByRole('status')).toHaveText('valid');
  const about = profile.locator('.description');
  await expect(about).toContainText('Writes small applets for reading.');
  // The description is cut off after a few lines.
  expect(await about.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await avatarLoaded(profile.locator('.avatar img'));
  const theirs = store.getByRole('list', { name: 'Applets' }).getByRole('listitem');
  await expect(theirs).toHaveCount(1);
  await expect(theirs).toContainText('Feed applet');
  await expectClean(page, 'author');
  await proof(page, 'author');

  // Authors lists everyone behind the listed applets; each opens the same page.
  await store.getByRole('button', { name: '← Back' }).click();
  await store.getByRole('tab', { name: 'Authors' }).click();
  const authors = store.getByRole('list', { name: 'Authors' }).getByRole('listitem');
  await expect(authors).toHaveCount(2);
  await expect(authors.filter({ hasText: 'Ada Lovelace' })).toContainText('1 applet');
  await avatarLoaded(authors.filter({ hasText: 'Ada Lovelace' }).locator('img'));
  await expectClean(page, 'authors');
  await proof(page, 'authors');
  await authors.filter({ hasText: 'Ada Lovelace' }).getByRole('button').click();
  await expect(profile.getByRole('heading', { name: 'Ada Lovelace' })).toBeVisible();

  // View profile asks for their profile: with no profile applet yet, the shell asks which one, from the store.
  await profile.getByRole('button', { name: 'View profile' }).click();
  const chooser = page.getByRole('dialog', { name: 'Choose an applet' });
  await expect(chooser).toContainText('Open a profile with which applet?');
  const people = chooser.getByRole('listitem').filter({ hasText: 'People' });
  await expect(people).toBeVisible();
  await expectClean(page, 'profile chooser');
  await proof(page, 'profile-chooser');
  await chooser.getByRole('checkbox', { name: 'Always use it to open a profile' }).check();
  await people.getByRole('button', { name: 'Open' }).click();
  await expect(chooser.getByRole('checkbox', { name: /opening other applets/ })).toBeChecked();
  await chooser.getByRole('button', { name: 'Use this applet' }).click();
  await expect(chooser).toHaveCount(0);

  // The applet the person picked opens the author's profile: the request carries their key.
  const handler = page.frameLocator('iframe[data-window-id]').first();
  const asked = handler.locator('#asked li');
  await expect(asked).toHaveText([`Asked to open the profile of ${applet.pubkey}`]);
  await proof(page, 'profile');

  // People is in front in Stacked; bring the store window back to continue where it was.
  await page.getByRole('list', { name: 'Open windows' }).getByRole('button', { name: 'Applets', exact: true }).click();
  // In the review, where grants are chosen, the byline asks for the profile directly, now with no question.
  await theirs.getByRole('button', { name: 'Open Feed applet' }).dispatchEvent('click');
  await expect(store.getByRole('button', { name: 'Run' })).toBeVisible();
  await expect(store.getByRole('heading', { name: 'Feed applet', level: 3 })).toBeVisible();
  const byline = store.getByRole('button', { name: 'Ada Lovelace' });
  await avatarLoaded(byline.locator('img'));
  await proof(page, 'review-author');
  await byline.dispatchEvent('click');
  await expect(asked).toHaveCount(2);
  await expect(page.getByRole('dialog', { name: 'Choose an applet' })).toHaveCount(0);
});

test("an applet window's Info shows its author, description, address and every version its author published", async ({ page }) => {
  const { applet } = await start(page);
  await page.getByRole('list', { name: 'Applets' }).getByRole('listitem').filter({ hasText: 'Feed applet' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.frameLocator('iframe[data-window-id]').first().locator('#ok')).toHaveText('it runs');

  const chrome = page.getByRole('toolbar', { name: 'Feed applet window controls' });
  await expect(chrome.getByRole('button', { name: 'Info for Feed applet' })).toHaveText('Info');
  if (proofs) {
    await chrome.screenshot({ path: `${proofs}/info-button-light.png` });
    // At phone width the bar is compact; Info still fits beside the other buttons.
    await page.setViewportSize({ width: 390, height: 760 });
    await expect(chrome.getByRole('button', { name: 'Info for Feed applet' })).toBeInViewport();
    await chrome.screenshot({ path: `${proofs}/info-button-compact-light.png` });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await chrome.getByRole('button', { name: 'Info for Feed applet' }).click();
  const info = page.getByRole('dialog', { name: 'About Feed applet' });
  await expect(info).toContainText('A feed of the people you follow, newest first.');
  await expect(info.getByRole('button', { name: 'Ada Lovelace' })).toBeVisible();
  const versions = info.getByRole('region', { name: 'Versions' }).getByRole('listitem');
  // Its own manifest and its two pinned versions; the stranger's is not one of them.
  await expect(versions).toHaveCount(3);
  await expect(versions.nth(0)).toContainText('Latest');
  await expect(versions.nth(0)).toContainText('Running');
  await expect(versions.nth(1)).toContainText(`Pinned · ${COMMIT.slice(0, 7)}`);
  await expect(versions.nth(1)).not.toContainText('Running');
  await expect(versions.nth(2)).toContainText('Pinned');
  await avatarLoaded(info.locator('img'));
  await expectClean(page, 'applet info');
  await proof(page, 'info');
  // The address goes to the clipboard, never the page (D-006).
  await info.getByRole('button', { name: 'Copy address' }).click();
  await expect(info.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(nip19.decode(await clipboard(page))).toMatchObject({ type: 'naddr', data: { kind: 35129, pubkey: applet.pubkey, identifier: 'feed' } });

  // A pinned version opens in the store, to run beside this one.
  await versions.nth(1).getByRole('button', { name: /^Open the version/ }).click();
  await expect(page.getByRole('dialog', { name: 'About Feed applet' })).toHaveCount(0);
  const review = page.getByRole('region', { name: 'Applets window' });
  await review.getByRole('button', { name: 'Run' }).click();
  await expect(page.frameLocator('iframe[data-window-id]').nth(1).locator('#ok')).toHaveText('it runs, version 2');

  // Its author's name in Info asks for their profile too, and Info steps aside for the answer.
  await page.getByRole('button', { name: 'Info for Feed applet' }).last().click();
  await page.getByRole('dialog', { name: 'About Feed applet' }).getByRole('button', { name: 'Ada Lovelace' }).click();
  await expect(page.getByRole('dialog', { name: 'About Feed applet' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Choose an applet' })).toContainText('Open a profile with which applet?');
});
