import type { Page } from '@playwright/test';
import { nip19 } from 'nostr-tools';
import shipped from '../../applets/samples/shipped/samples.json' with { type: 'json' };
import { expect, restoreMinimised, test } from './fixtures';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

async function openStore(page: Page): Promise<void> {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await expect(page.getByRole('list', { name: 'Applets' }).getByRole('listitem')).toHaveCount(3);
}

test('the store searches loosely, filters by topic and still opens a pasted address', async ({ page }) => {
  await openStore(page);
  const results = page.getByRole('list', { name: 'Applets' }).getByRole('listitem');

  await page.getByRole('searchbox', { name: 'Find an applet' }).fill('profle');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText('Profiles');
  await expect(results.first()).toContainText('Takes requests to open a profile.');

  await page.getByRole('searchbox', { name: 'Find an applet' }).fill('');
  const topics = page.getByRole('group', { name: 'Topics' });
  await topics.getByRole('button', { name: /^social/ }).click();
  await expect(topics.getByRole('button', { name: /^social/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(results).toHaveCount(3);
  await topics.getByRole('button', { name: /^people/ }).click();
  await expect(results).toHaveCount(1);
  await topics.getByRole('button', { name: /^people/ }).click();
  await topics.getByRole('button', { name: /^social/ }).click();
  await expect(results).toHaveCount(3);

  // The preview's store reads the signed sample manifests; the same Pulse opens from its address.
  const pulse = shipped.samples.find((sample) => sample.name === 'pulse')!.manifest;
  const address = nip19.naddrEncode({ kind: pulse.kind, pubkey: pulse.pubkey, identifier: 'pulse' });
  await page.getByRole('searchbox', { name: 'Find an applet' }).fill(address);
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('region', { name: 'Applets window' }).getByRole('heading', { name: 'Pulse' })).toBeVisible();
});

test('in the preview, the store names the samples publisher, whose name shows their applets and a way to their profile, and Info lists the one version it has without reaching the network', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    // The site's own web fonts are the only page asset from elsewhere; nothing the shell does may be.
    const fonts = ['fonts.googleapis.com', 'fonts.gstatic.com'];
    if (/^https?:$/.test(url.protocol) && ![...fonts, '127.0.0.1', 'localhost', base ? new URL(base).hostname : ''].includes(url.hostname)) outside.push(url.href);
  });
  await openStore(page);
  const notes = page.getByRole('list', { name: 'Applets' }).getByRole('listitem').filter({ hasText: 'Notes' });
  await expect(notes).toContainText('by kernl samples');
  // The publisher's name shows their page: a short profile and their applets. View profile asks for it, and
  // the preview's Profiles sample, picked from the store, takes it.
  await notes.getByRole('button', { name: 'kernl samples' }).click();
  const author = page.getByRole('region', { name: 'Author' });
  await expect(author.getByRole('heading', { name: 'kernl samples' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Applets window' }).getByRole('list', { name: 'Applets' }).getByRole('listitem')).toHaveCount(3);
  await author.getByRole('button', { name: 'View profile' }).click();
  const chooser = page.getByRole('dialog', { name: 'Choose an applet' });
  await expect(chooser).toContainText('Open a profile with which applet?');
  await chooser.getByRole('listitem').filter({ hasText: 'Profiles' }).getByRole('button', { name: 'Open' }).click();
  await chooser.getByRole('button', { name: 'Use this applet' }).click();
  await expect(chooser).toHaveCount(0);
  await expect(page.frameLocator('iframe[data-window-id]').first().getByText(/^Another applet asked this applet to open a profile for [0-9a-f]{8}….$/)).toBeVisible();

  // Profiles now sits over the store in Stacked; bring the store window back before using its buttons.
  await page.getByRole('list', { name: 'Open windows' }).getByRole('button', { name: 'Applets', exact: true }).click();
  await page.getByRole('region', { name: 'Applets window' }).getByRole('button', { name: 'Open Notes' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Run' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Info for Notes' }).click();
  const info = page.getByRole('dialog', { name: 'About Notes' });
  await expect(info.getByRole('button', { name: 'kernl samples' })).toBeVisible();
  const versions = info.getByRole('region', { name: 'Versions' });
  await expect(versions.getByRole('listitem')).toHaveCount(1);
  await expect(versions.getByRole('listitem')).toContainText('Running');
  await expect(versions.getByRole('status')).toHaveCount(0, { timeout: 35_000 });
  expect(outside).toEqual([]);
});

test('an applet asks for a profile, the user picks a handler from the store, and it receives the request', async ({ page }) => {
  await openStore(page);
  await page.getByRole('listitem').filter({ hasText: 'Notes' }).getByRole('button', { name: 'Open' }).click();
  // Opening other applets is a grant; Notes requires it, so its first run starts with it on.
  await expect(page.getByRole('checkbox', { name: /opening other applets/ })).toBeChecked();
  await page.getByRole('button', { name: 'Run' }).click();

  const notes = page.frameLocator('iframe[data-window-id]').first();
  await notes.getByRole('button', { name: 'Open a profile' }).click();

  const chooser = page.getByRole('dialog', { name: 'Choose an applet' });
  await expect(chooser).toContainText('Notes wants to open a profile.');
  await expect(chooser).toContainText('None of your applets can do this yet.');
  await chooser.getByRole('checkbox', { name: 'Always use it to open a profile' }).check();
  await chooser.getByRole('listitem').filter({ hasText: 'Profiles' }).getByRole('button', { name: 'Open' }).click();
  // A handler is offered the receiving grant, switched on, so the request can reach it.
  await expect(chooser.getByRole('checkbox', { name: /opening other applets/ })).toBeChecked();
  await chooser.getByRole('button', { name: 'Use this applet' }).click();
  await expect(chooser).toHaveCount(0);

  const profiles = page.frameLocator('iframe[data-window-id]').nth(1);
  await expect(profiles.locator('#granted')).toHaveText(/^Granted:/);
  await expect(profiles.getByText('Another applet asked this applet to open a profile for decade00….')).toBeVisible();
  // Profiles is in front in Stacked; bring Notes back to read its answer and ask again.
  await page.getByRole('list', { name: 'Open windows' }).getByRole('button', { name: 'Notes', exact: true }).click();
  await expect(notes.getByText('Profiles is taking it.')).toBeVisible();

  // The choice was remembered: asking again goes straight to the open Profiles window, no chooser.
  await notes.getByRole('button', { name: 'Open a profile' }).dispatchEvent('click');
  await expect(profiles.getByText('Another applet asked this applet to open a profile for decade00….')).toHaveCount(2);
  await expect(page.getByRole('dialog', { name: 'Choose an applet' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Yours' }).click();
  await expect(page.getByRole('combobox', { name: 'Profiles' })).toHaveValue(/profiles$/);
});

test('the store is a window like any other: inside the desktop, scrolled to its last applet, moved, minimised and brought back', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 520 });
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  const store = page.getByRole('region', { name: 'Applets window' });
  await expect(store.getByRole('list', { name: 'Applets' }).getByRole('listitem')).toHaveCount(3);
  // Moving a window is Floating's: the default Stacked fills the desktop.
  await page.getByRole('button', { name: /^Layout: stacked\./ }).click();
  const desk = (await page.locator('.desk').boundingBox())!;
  const box = (await store.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(desk.x);
  expect(box.y).toBeGreaterThanOrEqual(desk.y);
  expect(box.x + box.width).toBeLessThanOrEqual(desk.x + desk.width);
  expect(box.y + box.height).toBeLessThanOrEqual(desk.y + desk.height + 1);
  // More than fits: the window's own body scrolls, and the last applet comes into view inside it.
  const last = store.getByRole('list', { name: 'Applets' }).getByRole('listitem').last();
  await last.scrollIntoViewIfNeeded();
  const lastBox = (await last.boundingBox())!;
  expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(box.y + box.height + 1);
  expect(lastBox.x).toBeGreaterThanOrEqual(box.x);

  await store.getByRole('toolbar', { name: 'Applets window controls' }).focus();
  await page.keyboard.press('ArrowRight');
  expect((await store.boundingBox())!.x).toBeGreaterThan(box.x);

  await store.getByRole('button', { name: 'Minimise Applets' }).click();
  await expect(store).toBeHidden();
  await restoreMinimised(page, 'Applets');
  await expect(store).toBeVisible();
  await store.getByRole('button', { name: 'Close Applets' }).click();
  await expect(store).toHaveCount(0);
});

test('the stacks tab lists the stacks people published and opens only the applets marked to start', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();

  const stacks = page.getByRole('list', { name: 'Stacks' }).getByRole('listitem');
  await expect(stacks).toHaveCount(2);
  await expect(stacks.first()).toContainText('Basics');
  await expect(stacks.first()).toContainText('2 applets');

  // The disclosure lists every applet with a tick; the publisher's entry point is ticked already.
  await stacks.first().getByRole('button', { name: 'Show applets' }).click();
  const listed = stacks.first().getByRole('list', { name: 'Applets in Basics' }).getByRole('listitem');
  await expect(listed).toHaveCount(2);
  await expect(listed.first().getByRole('checkbox')).toBeChecked();
  await expect(listed.last().getByRole('checkbox')).not.toBeChecked();
  await expect(stacks.first().getByRole('button', { name: 'Open 1 of the 2 in Basics, installing the other 1' })).toHaveText('Open 1 · install 1');
  await expect(stacks.first().getByRole('button', { name: 'Install all 2 applets in Basics without opening any' })).toHaveText('Install all 2');

  await stacks.first().getByRole('button', { name: 'Open 1 of the 2 in Basics, installing the other 1' }).click();

  // One table for the whole stack: a row per permission, each listing the applets that asked for it.
  const review = page.getByRole('article');
  await expect(review).toContainText('1 applet in Basics');
  const relay = review.getByRole('group', { name: 'Required' }).getByRole('list', { name: 'Asked for by' }).first();
  await expect(relay.getByRole('listitem')).toHaveText(['Notes needed']);
  const notify = review.getByRole('group', { name: 'Optional' }).getByRole('list', { name: 'Asked for by' }).first();
  await expect(notify.getByRole('listitem')).toHaveText(['Notes']);
  await review.getByRole('button', { name: 'Open this applet' }).click();
  await expect(page.getByRole('region', { name: 'Applets window' })).toHaveCount(0);
  await expect(page.locator('iframe[data-window-id]')).toHaveCount(1);
  await expect(page.frameLocator('iframe[title="Notes applet"]').locator('#granted')).toHaveText(/^Granted:/);

  const tabs = page.getByRole('list', { name: 'Open windows' });
  const group = tabs.getByRole('button', { name: /Basics/ });
  await expect(group).toContainText('Notes');
  await group.click();
  const members = page.getByRole('list', { name: 'Open applets in Basics' });
  await expect(members.getByRole('button', { name: 'Notes', exact: true })).toBeVisible();
  await expect(members.getByRole('button', { name: 'Profiles', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Profiles is installed with Basics, but opening it separately must not add it to the stack tab.
  await page.getByRole('button', { name: 'Open an applet' }).click();
  const library = page.getByRole('list', { name: 'Applets' });
  await library.getByRole('listitem').filter({ hasText: 'Profiles' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(tabs.getByRole('button', { name: 'Profiles', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(group).toContainText('Notes');
});

test('a stack hands over its address and a link that opens it, both on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  const stack = page.getByRole('list', { name: 'Stacks' }).getByRole('listitem').first();
  const clipboard = (): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

  // The address stays off the page (D-006), so the button says only that it went.
  await stack.getByRole('button', { name: 'Info for Basics' }).click();
  await expect(stack.getByRole('button', { name: 'Copy the address of Basics' })).toHaveText('Copy address');
  await stack.getByRole('button', { name: 'Copy the address of Basics' }).click();
  await expect(stack.getByRole('button', { name: 'Copy the address of Basics' })).toHaveText('Copied');
  const address = await clipboard();
  expect(address).toMatch(/^30267:[0-9a-f]{64}:[^:]+$/);

  // Both hands-over stay on screen where the bar folds, with the panel open (D-084).
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ['Copy the address of Basics', 'Copy a link to Basics']) await expect(stack.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 720 });

  // The link is the whole point of the address: it is the query URL, ready to paste.
  await stack.getByRole('button', { name: 'Copy a link to Basics' }).click();
  await expect(stack.getByRole('button', { name: 'Copy a link to Basics' })).toHaveText('Copied');
  const link = await clipboard();
  expect(link).toBe(`${new URL(base || page.url()).origin}/app/?open=${encodeURIComponent(address)}`);

  // Following it opens the stack, not a malformed applet, and the address is consumed. The preview
  // rides along, because a link copied from the preview names the preview's own stacks.
  await page.goto(`${link}&preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await expect(page.getByRole('article')).toContainText('Basics');
  await expect(page).toHaveURL(/\/app\/(\?preview=1)?$/);
});

test('only the stack being opened says it is opening', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  const buttons = page.getByRole('list', { name: 'Stacks' }).locator('button.primary');
  await expect(buttons).toHaveText(['Open 1 · install 1', 'Open it']);

  // A stack is looked up applet by applet, so its button says it is opening for a moment. Read the
  // words one frame after the click, inside the page, while that look-up is still running: they
  // belong to the stack the person picked, never to the whole list.
  const words = await page.evaluate(async () => {
    const list = document.querySelector('ul[aria-label="Stacks"]');
    const opened = [...(list?.querySelectorAll<HTMLButtonElement>('button.primary') ?? [])];
    opened[1]?.click();
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    return opened.map((button) => button.textContent?.trim());
  });
  expect(words).toEqual(['Open 1 · install 1', 'Opening…']);

  // The stack the person picked is the one the review names, and going back leaves no button saying it is opening.
  const review = page.getByRole('article');
  await expect(review).toContainText('1 applet in Live');
  await review.getByRole('button', { name: 'Back' }).click();
  await expect(buttons).toHaveText(['Open 1 · install 1', 'Open it']);
});

for (const untick of [false, true]) {
  test(`installing a whole stack ${untick ? 'with nothing ticked' : 'with the separate button'} never says it is opening or opens a window`, async ({ page }) => {
    await page.goto(`${base}/app/?preview=1`);
    await page.getByRole('button', { name: 'Try the preview' }).click();
    await page.getByRole('button', { name: 'Open an applet' }).click();
    await page.getByRole('tab', { name: 'Stacks' }).click();

    const stacks = page.getByRole('list', { name: 'Stacks' });
    const basics = stacks.getByRole('listitem').first();
    if (untick) {
      await basics.getByRole('button', { name: 'Show applets' }).click();
      await basics.getByRole('checkbox', { name: /^notes/ }).uncheck();
    }
    const install = basics.getByRole('button', { name: 'Install all 2 applets in Basics without opening any' });
    const words = [untick ? 'Install all 2' : 'Open 1 · install 1', 'Open it'];
    await expect(stacks.locator('button.primary')).toHaveText(words);
    await expect(install).toBeEnabled();

    // The preview can finish its lookup before the next frame, so also read the words as soon
    // as the clicked action is disabled. Neither read should say that anything is opening.
    const shown = await install.evaluate(async (button: HTMLButtonElement) => {
      const primary = document.querySelectorAll('ul[aria-label="Stacks"] button.primary');
      const wordsOf = () => [...primary].map((item) => item.textContent?.trim());
      let duringLookup: ReturnType<typeof wordsOf> | undefined;
      const observer = new MutationObserver(() => {
        if (button.disabled) duringLookup = wordsOf();
      });
      observer.observe(button, { attributes: true, attributeFilter: ['disabled'] });
      button.click();
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
      observer.disconnect();
      return { duringLookup, afterFrame: wordsOf() };
    });
    expect(shown).toEqual({ duringLookup: words, afterFrame: words });
    await expect(page.getByText('2 applets are installed. Open one from Yours, or let another applet ask for it.')).toBeVisible();
    await expect(page.locator('iframe[data-window-id]')).toHaveCount(0);

    // Both applets wait in Yours, unopened, until the person or another applet asks for one.
    await page.getByRole('tab', { name: 'Yours' }).click();
    const yours = page.locator('section.shell-section', { has: page.getByRole('heading', { name: 'Installed' }) });
    await expect(yours).toContainText('Notes');
    await expect(yours).toContainText('Profiles');
  });
}

test('an applet in a stack can be installed on its own, opening nothing', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();

  const basics = page.getByRole('list', { name: 'Stacks' }).getByRole('listitem').first();
  await basics.getByRole('button', { name: 'Show applets' }).click();
  await basics.getByRole('button', { name: 'Install profiles without opening it' }).click();
  await expect(page.getByText('Profiles is installed. Open it from Yours, or let another applet ask for it.')).toBeVisible();
  await expect(page.locator('iframe[data-window-id]')).toHaveCount(0);
});

test('a stack reuses an equivalent window and replaces it for widened or temporarily narrowed grants', async ({ page }) => {
  await openStore(page);
  const notes = page.frameLocator('iframe[data-window-id]').getByRole('button', { name: 'Send a notification' });
  const frames = page.locator('iframe[data-window-id]');
  const run = async (notify: boolean, remember: boolean): Promise<string> => {
    await page.getByRole('tab', { name: 'Stacks' }).click();
    await page.getByRole('button', { name: 'Open 1 of the 2 in Basics, installing the other 1' }).click();
    await page.getByRole('checkbox', { name: /notifications NOTIFY/i }).setChecked(notify);
    await page.getByRole('checkbox', { name: 'Remember grants' }).setChecked(remember);
    await page.getByRole('button', { name: 'Open this applet' }).click();
    await expect(page.getByRole('region', { name: 'Applets window' })).toHaveCount(0);
    await expect(frames).toHaveCount(1);
    if (notify) await expect(notes).not.toHaveAttribute('data-missing', '1');
    else await expect(notes).toHaveAttribute('data-missing', '1');
    return (await frames.getAttribute('data-window-id'))!;
  };
  const launcher = page.getByRole('button', { name: 'Open an applet' });
  const initial = await run(false, true);
  await launcher.click();
  expect(await run(false, true)).toBe(initial);
  await launcher.click();
  const widened = await run(true, true);
  expect(widened).not.toBe(initial);
  await launcher.click();
  expect(await run(false, false)).not.toBe(widened);
  await expect(page.getByRole('region', { name: 'Notes window' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Close Notes' }).click();
  await launcher.click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  await page.getByRole('button', { name: 'Open 1 of the 2 in Basics, installing the other 1' }).click();
  await expect(page.getByRole('checkbox', { name: /notifications NOTIFY/i })).toBeChecked();
});

test('at phone width the store tabs scroll within the window, and Authors lists the preview publisher', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await openStore(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const authors = page.getByRole('tab', { name: 'Authors' });
  await authors.click();
  await expect(authors).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('list', { name: 'Authors' }).getByRole('listitem')).toHaveText([/kernl samples\s*3 applets/]);
  const yours = page.getByRole('tab', { name: 'Yours' });
  await yours.scrollIntoViewIfNeeded();
  await expect(yours).toBeInViewport();
  if (process.env.KERNL_PROOFS_DIR) await page.screenshot({ path: `${process.env.KERNL_PROOFS_DIR}/authors-phone-light.png` });
});
