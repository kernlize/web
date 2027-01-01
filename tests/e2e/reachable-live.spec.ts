import type { Page } from '@playwright/test';
import { matchFilters, type Filter } from 'nostr-tools';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { expect, expectReachable, openSettings, SETTINGS_SECTIONS, test } from './fixtures';
import { requestProfile, startNotesFromStack } from './intent-review';
import { fakeNetwork, generalRelays, signApplet } from './live-network';

/**
 * The person at the keyboard can reach everything the shell shows them (SOUL.md, D-084). Each
 * surface is opened at windows that are short, narrow and both, and checked two ways: no box hides
 * what it holds past an edge nothing can scroll, and the far end of a long surface is reached the
 * way a person reaches it, with the wheel, not by a script scrolling a box the person cannot.
 * A new surface is added to this walk in the same PR that adds it.
 */

const WINDOWS = [
  { name: 'short laptop', width: 1280, height: 600 },
  { name: 'tall narrow window', width: 830, height: 1000 },
  { name: 'window just wide enough for the full bar', width: 730, height: 700 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'small and short', width: 360, height: 480 },
] as const;

const BLANK = '<!doctype html><html><head><meta charset="utf-8"><title>Blank</title></head><body></body></html>';

/** An applet that asks where to save, with every hint the picker shows. */
const SAVER = `<!doctype html><html><head><meta charset="utf-8"><title>Saver</title></head><body><button id="save">Save as…</button><script>
document.getElementById('save').onclick = () => window.napplet.fs.pickSaveFile({ suggestedName: 'a-long-name-for-an-export-of-everything.json', description: 'Where the export of every note, list and setting should go', accept: [{ extension: '.json' }, { mime: 'application/json' }] }).then((picked) => window.napplet.fs.write(picked.entries[0].path, btoa('{}'))).catch(() => undefined);
</script></body></html>`;

async function live(page: Page): Promise<void> {
  const applet = signApplet({ servers: ['https://blobs.test'], requires: [], optional: [], html: BLANK });
  await fakeNetwork(page, applet, { 'catalogue.test': 'holds', ...generalRelays('empty') }, { 'blobs.test': 'has' });
}

/** MetaMask announcing itself (EIP-6963) without Snaps, so it waits under "Other sign-in options". */
async function installMetaMask(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const provider = { request: async () => null };
    window.addEventListener('eip6963:requestProvider', () => {
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'test', icon: '' }, provider } }));
    });
  });
}

async function createIdentity(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Create a local identity/ }).click();
  await page.getByLabel(/^Password/).fill('correct horse battery');
  await page.getByLabel('Repeat the password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create and sign in' }).click();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
}

function fullyInView(locator: ReturnType<Page['locator']>): Promise<boolean> {
  return locator.evaluate((node) => new Promise<boolean>((resolve) => {
    const observer = new IntersectionObserver(([entry]) => {
      observer.disconnect();
      resolve(entry?.intersectionRatio === 1);
    }, { threshold: 1 });
    observer.observe(node);
  }));
}

/** Wheel to the far end and back, counting scrollport clipping as well as the viewport edge. */
async function wheelReaches(page: Page, first: ReturnType<Page['locator']>, last: ReturnType<Page['locator']>): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  for (let step = 0; step < 30 && !(await fullyInView(last)); step++) await page.mouse.wheel(0, 400);
  await expect(last, 'the last thing on the surface, reached by the wheel').toBeInViewport({ ratio: 1 });
  for (let step = 0; step < 30 && !(await fullyInView(first)); step++) await page.mouse.wheel(0, -400);
  await expect(first, 'the first thing on the surface, reached by the wheel').toBeInViewport({ ratio: 1 });
}

/**
 * The loading screen's status line is drawn where the person is looking, not pinned over the page:
 * the landing page's stylesheet gives any `.stage` element `position: fixed` and no opacity.
 */
async function expectStatusOnScreen(opening: ReturnType<Page['getByRole']>): Promise<void> {
  const status = opening.getByRole('status');
  await expect(status).toBeVisible();
  await expect(status, 'the status line is drawn, not left invisible over the page').toHaveCSS('opacity', '1');
}

/** A stack a relay answers while every applet lookup stays open, so the loading screen is the screen under test. */
async function holdStack(page: Page): Promise<{ readonly title: string; readonly description: string; readonly address: string }> {
  const relay = 'relay.napplet.soy';
  const blobs = 'https://blobs.test';
  const applets = Array.from({ length: 4 }, (_, index) => signApplet({ servers: [blobs], title: `Applet ${index + 1}`, requires: [], optional: [], html: BLANK }));
  const members = applets.map(({ pubkey }) => `35129:${pubkey}:feed`);
  const title = 'Walking Stack';
  const description = 'A stack for checking the loading screen at every window size.';
  const stack = finalizeEvent({
    kind: 30267,
    created_at: 1_790_000_000,
    content: '',
    tags: [['d', 'walk'], ['title', title], ['description', description], ...members.map((member) => ['a', member, `wss://${relay}`]), ['start', members[0]!]],
  }, generateSecretKey());
  await page.routeWebSocket(/^wss:\/\//, (socket) => {
    socket.onMessage((raw) => {
      const [verb, id, ...filters] = JSON.parse(String(raw)) as [string, string, ...Filter[]];
      if (verb !== 'REQ') return;
      // Hold every manifest request open: the loading screen stays while the walk checks it.
      if (filters.some((filter) => filter.kinds?.includes(35129))) return;
      const onRelay = new URL(socket.url()).hostname === relay;
      if (onRelay && matchFilters(filters, stack)) socket.send(JSON.stringify(['EVENT', id, stack]));
      socket.send(JSON.stringify(['EOSE', id]));
    });
  });
  return { title, description, address: `30267:${stack.pubkey}:walk` };
}

const proofs = process.env.KERNL_PROOFS_DIR;

/** With `KERNL_PROOFS_DIR` set, scroll the screen to its end the way a person would and save what they see. */
async function proof(page: Page, name: string): Promise<void> {
  if (!proofs) return;
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  for (let step = 0; step < 10; step++) await page.mouse.wheel(0, 600);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${proofs}/${name}.png`, animations: 'disabled' });
}

test.use({ expectedConsoleError: /WebSocket|ERR_CONNECTION/i });

for (const size of WINDOWS) {
  test.describe(`in a ${size.name} (${size.width}×${size.height})`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('every part of the sign-in screen is reachable, with remembered identities and every option showing', async ({ page }) => {
      await live(page);
      await installMetaMask(page);
      await page.goto('/app/');
      await expectReachable(page, 'sign-in, first visit');
      await createIdentity(page);
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Remembered identities' })).toBeVisible();
      await page.getByRole('button', { name: /Other sign-in options/ }).click();
      await proof(page, `sign-in-${size.width}x${size.height}`);
      await expectReachable(page, 'sign-in, remembered identity and other options');
      const options = page.getByRole('list', { name: 'Ways to sign in' }).locator(':scope > li');
      await wheelReaches(page, page.locator('.signin .label'), options.last());
      for (const method of [/^Remote signer/, /^Create a local identity/]) {
        await page.reload();
        await page.getByRole('button', { name: method }).click();
        await expectReachable(page, `sign-in, ${method.source} open`);
      }
    });

    test("every part of sigport's panel is reachable, with remembered identities and every option showing", async ({ page }) => {
      await live(page);
      await installMetaMask(page);
      await page.goto('/app/?signer=sigport-panel');
      await expect(page.locator('section.signin')).toHaveAttribute('data-signer', 'sigport-panel');
      await expect(page.getByRole('button', { name: /^Read-only/ })).toBeVisible();
      await expectReachable(page, 'panel, first visit');
      await createIdentity(page);
      await page.reload();
      // The panel's title for them is not a heading yet (sigport/sigport#31, 3).
      await expect(page.getByText('Remembered identities', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: /Other sign-in options/ }).click();
      await proof(page, `panel-${size.width}x${size.height}`);
      await expectReachable(page, 'panel, remembered identity and other options');
      const rows = page.locator('sigport-signin [part~="list"] > li');
      await wheelReaches(page, page.locator('sigport-signin [part~="header"] .label').first(), rows.last());
      for (const method of [/^Remote signer/, /^Create a local identity/]) {
        await page.reload();
        await page.getByRole('button', { name: method }).click();
        await expectReachable(page, `panel, ${method.source} open`);
      }
      await page.getByRole('button', { name: 'Back' }).click();
      await page.getByRole('button', { name: /^Remote signer/ }).click();
      await page.getByRole('button', { name: 'Or pair from the signer' }).click();
      await expectReachable(page, 'panel, pairing');
    });

    test('the desktop, the applets window and every Settings section are reachable', async ({ page }) => {
      await live(page);
      await page.goto('/app/');
      await createIdentity(page);
      await proof(page, `desktop-${size.width}x${size.height}`);
      await expectReachable(page, 'empty desktop');
      // The way to Settings and Sign out stays on screen: the identity menu, or the menu the bar folds into.
      const menu = page.getByRole('button', { name: /^Menu/ });
      await expect((await menu.isVisible()) ? menu : page.locator('details.account summary')).toBeInViewport({ ratio: 1 });
      await page.getByRole('button', { name: 'Open an applet' }).click();
      await expect(page.getByRole('region', { name: 'Applets window' })).toBeVisible();
      await expectReachable(page, 'applets window');
      const settings = await openSettings(page);
      await expect(settings).toBeVisible();
      const windows = page.getByRole('list', { name: 'Open windows' });
      const settingsTab = windows.getByRole('button', { name: 'Settings', exact: true });
      const appletsTab = windows.getByRole('button', { name: 'Applets', exact: true });
      await expect(settingsTab).toHaveAttribute('aria-current', 'true');
      await appletsTab.press('Enter');
      await expect(appletsTab).toHaveAttribute('aria-current', 'true');
      await settingsTab.press('Enter');
      await expectReachable(page, 'open window tabs');
      for (const section of SETTINGS_SECTIONS) {
        await settings.getByRole('tab', { name: section }).click();
        await expect(settings.getByRole('tabpanel', { name: section })).toBeVisible();
        await expectReachable(page, `Settings, ${section}`);
      }
    });

    test('the stack tab lists its open members and brings the chosen window forward', async ({ page }) => {
      await page.goto('/app/?preview=1');
      await page.getByRole('button', { name: 'Try the preview' }).click();
      await page.getByRole('button', { name: 'Open an applet' }).click();
      await page.getByRole('tab', { name: 'Stacks' }).click();
      const basics = page.getByRole('list', { name: 'Stacks' }).getByRole('listitem').filter({ hasText: 'Basics' });
      await basics.getByRole('button', { name: 'Show applets' }).click();
      await basics.getByRole('checkbox', { checked: false }).check();
      await basics.getByRole('button', { name: 'Open all 2 applets in Basics' }).click();
      await page.getByRole('article').getByRole('button', { name: 'Open all 2' }).click();

      const tabs = page.getByRole('list', { name: 'Open windows' });
      await expect(tabs.getByRole('button')).toHaveCount(1);
      const group = tabs.getByRole('button', { name: /Basics/ });
      await group.press('Enter');
      await expect(group).toHaveAttribute('aria-expanded', 'true');
      const members = page.getByRole('list', { name: 'Open applets in Basics' });
      for (const title of ['Profiles', 'Notes']) {
        const member = members.getByRole('button', { name: title, exact: true });
        await expect(member).toBeInViewport({ ratio: 1 });
        await expectReachable(page, `open stack dropdown with ${title}`);
        await member.click();
        await expect(group).toHaveAttribute('aria-expanded', 'false');
        await expect(group).toContainText(title);
        await expect(page.getByRole('region', { name: `${title} window` })).toHaveClass(/\bfocused\b/);
        await group.click();
      }
      await page.keyboard.press('Escape');
      await expect(group).toHaveAttribute('aria-expanded', 'false');
      await page.getByRole('button', { name: 'Close Notes' }).click();
      await expect(group).toContainText('Profiles');
      await group.click();
      await expect(members.getByRole('button', { name: 'Profiles', exact: true })).toBeVisible();
      await expect(members.getByRole('button', { name: 'Notes', exact: true })).toHaveCount(0);
    });

    test('the file picker is reachable in each of its states', async ({ page }) => {
      // No save picker, so saving to the device is the state with the most on screen: a name to type.
      await page.addInitScript(() => {
        delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
      });
      const applet = signApplet({ servers: ['https://blobs.test'], requires: ['fs'], optional: [], html: SAVER });
      await fakeNetwork(page, applet, { 'catalogue.test': 'holds', ...generalRelays('empty') }, { 'blobs.test': 'has' });
      await page.goto('/app/');
      await createIdentity(page);
      const settings = await openSettings(page, 'Files');
      await settings.getByRole('checkbox', { name: 'Keep shared files in this browser' }).check();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Open an applet' }).click();
      await page.getByRole('searchbox', { name: 'Find an applet' }).fill(applet.address(['wss://catalogue.test']));
      await page.getByRole('button', { name: 'Look up' }).click();
      await page.getByRole('region', { name: 'Applets window' }).getByRole('button', { name: 'Run' }).click();
      const frame = page.frameLocator('iframe[data-window-id]').last();
      await frame.locator('#save').click();
      const picker = page.getByRole('dialog', { name: 'Save a file' });
      const heading = picker.getByRole('heading', { name: 'Save a file' });
      await expect(picker.getByRole('group', { name: 'Save to' })).toBeVisible();
      await expectReachable(page, 'file picker, which place');
      await wheelReaches(page, heading, picker.getByRole('button', { name: 'Cancel' }));
      await proof(page, `file-picker-place-${size.width}x${size.height}`);
      await picker.getByRole('button', { name: 'Shared files' }).click();
      await expect(picker.getByRole('textbox', { name: 'Name' })).toBeVisible();
      await expectReachable(page, 'file picker, shared files');
      await wheelReaches(page, heading, picker.getByRole('button', { name: 'Save', exact: true }));
      await proof(page, `file-picker-shared-${size.width}x${size.height}`);
      await picker.getByRole('button', { name: 'Back' }).click();
      await picker.getByRole('button', { name: 'This device' }).click();
      await expect(picker.getByRole('textbox', { name: 'Name' })).toBeVisible();
      await expectReachable(page, 'file picker, name a file to save');
      await wheelReaches(page, heading, picker.getByRole('button', { name: 'Save', exact: true }));
      await proof(page, `file-picker-device-${size.width}x${size.height}`);
      // Files ready to save wait in one panel that never grows and never covers a question: four of them, each asked
      // for with the panel showing, and each one's Save is still a wheel away.
      const waiting = page.getByRole('complementary', { name: 'Ready to save' });
      const rows = waiting.getByRole('listitem');
      for (let made = 1; made <= 4; made += 1) {
        if (made > 1) await frame.locator('#save').click();
        if (made > 1) await picker.getByRole('button', { name: 'This device' }).click();
        await picker.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(rows).toHaveCount(made);
      }
      await expectReachable(page, 'files ready to save');
      const list = (await waiting.getByRole('list').boundingBox())!;
      await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2);
      const last = rows.last().getByRole('button', { name: /^Save / });
      for (let step = 0; step < 30 && !(await fullyInView(last)); step++) await page.mouse.wheel(0, 60);
      await expect(last, 'the last file ready to save, reached by the wheel').toBeInViewport({ ratio: 1 });
      expect(await waiting.getByRole('list').evaluate((node) => node.scrollHeight > node.clientHeight), 'the list is longer than its panel').toBe(true);
      await proof(page, `ready-to-save-${size.width}x${size.height}`);
    });

    test('the handler grant review and both grant controls are reachable', async ({ page }) => {
      await startNotesFromStack(page);
      await requestProfile(page);
      const review = page.getByRole('dialog', { name: 'Review handler grants' });
      const heading = review.getByRole('heading', { name: 'Notes wants to use Profiles' });
      await expect(review).toBeVisible();
      await review.getByRole('button', { name: 'Close Review handler grants' }).click({ trial: true });
      await expectReachable(page, 'handler grant review');
      await wheelReaches(page, heading, review.getByRole('button', { name: 'Open and deliver request' }));
      await wheelReaches(page, heading, review.getByRole('checkbox', { name: 'Remember grants' }));
      await proof(page, `handler-grants-${size.width}x${size.height}`);
    });

    test('the loading screen for a linked applet is reachable', async ({ page }) => {
      const applet = signApplet({ servers: ['https://blobs.test'], requires: [], optional: [], html: BLANK });
      await fakeNetwork(page, applet, { 'catalogue.test': 'silent', ...generalRelays('silent') }, { 'blobs.test': 'has' });
      await page.goto(`/app/?open=${encodeURIComponent(applet.address(['wss://catalogue.test']))}`);
      await createIdentity(page);
      const opening = page.getByRole('region', { name: 'Opening from a link' });
      await expect(opening).toBeVisible();
      await expect(opening).toContainText('Looking for the signed release and checking its identity…');
      await proof(page, `opening-applet-${size.width}x${size.height}`);
      await expectReachable(page, 'opening from a link: applet');
      await wheelReaches(page, opening.getByRole('heading'), opening.locator('.facts > div').last());
      await expectStatusOnScreen(opening);
    });

    test('the loading screen for a linked stack is reachable', async ({ page }) => {
      const { title, description, address } = await holdStack(page);
      await page.goto(`/app/?open=${encodeURIComponent(address)}`);
      await createIdentity(page);
      const opening = page.getByRole('region', { name: 'Opening from a link' });
      await expect(opening).toBeVisible();
      await expect(opening).toContainText(`Looking up the applets in ${title}`);
      await expect(opening).toContainText(description);
      await proof(page, `opening-stack-${size.width}x${size.height}`);
      await expectReachable(page, 'opening from a link: stack');
      await wheelReaches(page, opening.getByRole('heading'), opening.getByRole('list', { name: `Applets in ${title}` }).getByRole('listitem').last());
      await expectStatusOnScreen(opening);
    });
  });
}

/**
 * A crowded bar spends its words first: the wordmark and the launcher's label go, and every
 * control plus every tab stays whole. Only a bar that cannot hold the controls folds into Menu,
 * and the tabs stay on the bar when it does (D-084).
 */
test.describe('a crowded wide bar', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('drops words before a control or a tab, and folds only when the controls no longer fit', async ({ page }) => {
    await page.goto('/app/?preview=1');
    await page.getByRole('button', { name: 'Try the preview' }).click();
    for (const title of ['Pulse', 'Notes']) {
      await page.locator('.status-bar').getByRole('button', { name: 'Open an applet' }).click();
      await page.getByRole('listitem').filter({ hasText: title }).getByRole('button', { name: 'Open' }).click();
      await page.getByRole('button', { name: 'Run' }).click();
      await expect(page.getByRole('button', { name: `Close ${title}` })).toBeVisible();
    }

    const bar = page.locator('.status-bar');
    const tabs = bar.getByRole('list', { name: 'Open windows' });
    for (const title of ['Pulse', 'Notes']) await expect(tabs.getByRole('button', { name: title })).toBeInViewport({ ratio: 1 });
    // The words give way, never a control: the launcher keeps its name, the services stay on the bar.
    await expect(bar.locator('.shell-wordmark')).toBeHidden();
    await expect(bar.getByRole('button', { name: 'Open an applet' })).toBeInViewport({ ratio: 1 });
    for (const name of [/^Guard:/, /^Firewall$/, /^Messages, /, /^Downloads$/]) await expect(bar.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    await expect(bar.getByLabel('Workspace')).toContainText('2 windows');
    await expect(bar.getByRole('button', { name: /^Layout:/ })).toBeInViewport({ ratio: 1 });
    await expect(bar.getByRole('button', { name: /^Menu/ })).toHaveCount(0);
    await expectReachable(page, 'crowded wide bar with two tabs');

    // Past what the controls need, the bar folds them and the tabs stay where they were.
    await page.setViewportSize({ width: 1024, height: 720 });
    const menu = bar.getByRole('button', { name: /^Menu/ });
    await expect(menu).toBeVisible();
    for (const title of ['Pulse', 'Notes']) await expect(tabs.getByRole('button', { name: title })).toBeInViewport({ ratio: 1 });
    await expectReachable(page, 'folded bar on a narrow laptop');
    await menu.click();
    await expect(page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: /^Settings$/ })).toBeInViewport({ ratio: 1 });
  });
});
