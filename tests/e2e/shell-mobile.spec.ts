import type { Locator, Page } from '@playwright/test';
import { expect, expectReachable, openSettings, SETTINGS_SECTIONS, test } from './fixtures';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

test.use({ viewport: { width: 390, height: 844 } });

async function noHorizontalOverflow(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    const wide = [...document.querySelectorAll<HTMLElement>('.shell-root *')]
      .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).position !== 'fixed')
      .filter((element) => !element.closest('iframe, .shell-root .frames, .window-tabs li'))
      .filter((element) => element.getBoundingClientRect().right > innerWidth + 1)
      .map((element) => element.className || element.tagName);
    return { page: root.scrollWidth - innerWidth, wide: wide.slice(0, 5) };
  });
  expect(overflow.page, `${where}: page scrolls sideways`).toBeLessThanOrEqual(0);
  expect(overflow.wide, `${where}: elements past the right edge`).toEqual([]);
}

/** On a phone the tabs are one row across the top; each section is reached from it and stays inside the screen. */
async function everySettingsSectionFits(page: Page, settings: Locator): Promise<void> {
  await expect(settings.getByRole('tablist', { name: 'Settings sections' })).toHaveAttribute('aria-orientation', 'horizontal');
  for (const section of SETTINGS_SECTIONS) {
    const tab = settings.getByRole('tab', { name: section });
    await tab.click();
    await expect(tab).toBeInViewport({ ratio: 1 });
    await expect(settings.getByRole('tabpanel', { name: section })).toBeVisible();
    await noHorizontalOverflow(page, `Settings, ${section}`);
  }
}

test('at 390px the shell fits the screen and every panel is reachable', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const bar = page.locator('.status-bar');
  // An empty phone keeps its one big launcher in the middle; the bar leaves the row to it.
  const launch = page.locator('.empty').getByRole('button', { name: 'Open an applet' });
  await expect(launch).toHaveText('Open an applet');
  await expect(launch).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.empty p')).toBeHidden();
  await expect(bar.getByRole('button', { name: 'Open an applet' })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: /^Menu/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.status-bar').getByText('preview', { exact: true })).toBeInViewport({ ratio: 1 });
  await noHorizontalOverflow(page, 'empty desktop');

  await launch.click();
  await page.getByRole('listitem').filter({ hasText: 'Pulse' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('checkbox', { name: /network/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.frameLocator('iframe[data-window-id]').locator('#granted')).toHaveText(/^Granted:/);
  const frame = await page.locator('iframe[data-window-id]').boundingBox();
  expect(frame?.x).toBe(0);
  expect(frame?.width).toBe(390);
  await expect(page.getByRole('button', { name: 'Close Pulse' })).toBeInViewport({ ratio: 1 });
  // The launcher and its tabs stay on the wordmark's row, whatever the window size (D-084).
  const row = async () => Promise.all(['.shell-wordmark', '.launch-and-tabs', '.compact-right'].map(async (selector) => (await bar.locator(selector).boundingBox())?.y ?? -1));
  const [wordmarkY, launchY] = await row();
  expect(Math.abs(wordmarkY - launchY)).toBeLessThanOrEqual(12);
  expect((await bar.boundingBox())?.height).toBeLessThanOrEqual(64);

  await noHorizontalOverflow(page, 'applet window');

  // The guard is a sheet and Settings is a window; on a phone both take the whole width.
  const menu = page.getByRole('button', { name: /^Menu/ });
  const tabs = bar.getByRole('list', { name: 'Open windows' });
  const barLaunch = bar.getByRole('button', { name: 'Open an applet' });
  await expect(barLaunch).toBeVisible();
  const pulse = tabs.getByRole('button', { name: 'Pulse' });
  await expect(pulse).toHaveAttribute('aria-current', 'true');
  await barLaunch.click();
  await page.getByRole('listitem').filter({ hasText: 'Notes' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(tabs.getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-current', 'true');
  const pulseFrame = page.frameLocator('iframe[title="Pulse applet"]').locator('#granted');
  await pulseFrame.evaluate((node) => { node.dataset.tabSwitch = 'kept'; });
  await pulse.click();
  await expect(pulse).toHaveAttribute('aria-current', 'true');
  await expect(pulseFrame).toHaveAttribute('data-tab-switch', 'kept');
  await tabs.getByRole('button', { name: 'Notes' }).click();
  await page.getByRole('button', { name: 'Close Notes' }).click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  for (const [entry, heading, role, name] of [[/^Guard/, 'Guard', 'dialog', 'Guard'], [/^Settings$/, 'Settings', 'region', 'Settings window']] as const) {
    await menu.click();
    const item = page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: entry });
    await expect(item).toBeInViewport({ ratio: 1 });
    await item.click();
    const sheet = page.getByRole(role, { name });
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    expect(box?.width, `${heading} takes the full width`).toBe(390);
    await noHorizontalOverflow(page, heading);
    if (heading === 'Settings') await everySettingsSectionFits(page, sheet);
    await sheet.getByRole('button', { name: `Close ${heading}` }).click();
  }

  await menu.click();
  await expect(page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: 'Sign out' })).toBeInViewport({ ratio: 1 });

  // Messages is an applet: from the menu it takes the whole width like any other window, list first.
  await page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: /^Messages, \d+ unread$/ }).click();
  const messages = page.frameLocator('iframe[data-window-id]').nth(1);
  await expect(messages.getByRole('button', { name: 'Ada', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close Messages' })).toBeInViewport({ ratio: 1 });
  await noHorizontalOverflow(page, 'messages window');
});

test('resizing an empty workspace never shows two launchers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const launch = page.getByRole('button', { name: 'Open an applet', exact: true });
  await expect(page.locator('.status-bar').getByRole('button', { name: 'Open an applet' })).toBeVisible();
  await page.evaluate(() => {
    window.addEventListener('resize', () => {
      const visible = [...document.querySelectorAll('button')].filter((button) =>
        button.getClientRects().length > 0 && (button.getAttribute('aria-label') ?? button.textContent?.trim()) === 'Open an applet',
      ).length;
      document.body.dataset.launchersAtResize = String(visible);
    }, { once: true });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('body')).toHaveAttribute('data-launchers-at-resize', '1');
  await launch.click();
  await expect(page.getByRole('searchbox', { name: 'Find an applet' })).toBeVisible();
});

test('workspace moves into Menu in landscape and returns to a wide bar', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const bar = page.locator('.status-bar');
  await expect(page.locator('.empty button')).toBeHidden();
  await expect(bar.getByRole('button', { name: 'Open an applet' })).toBeVisible();
  await expect(bar.getByText('Workspace 1', { exact: false })).toHaveCount(0);
  await bar.getByRole('button', { name: /^Menu/ }).click();
  const sheet = bar.getByRole('navigation', { name: 'Shell menu' });
  await expect(sheet.getByText('Workspace 1 · 0 windows')).toBeVisible();
  await expectReachable(page, 'folded menu in landscape');
  await sheet.getByRole('button', { name: 'Layout: stacked' }).click();
  await expect(sheet).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator('.empty button')).toBeHidden();
  await expect(bar.getByRole('button', { name: 'Open an applet' })).toBeVisible();
  await expect(bar.getByRole('button', { name: /^Layout: floating/ })).toBeVisible();
  await expect(bar.getByRole('button', { name: /^Menu/ })).toHaveCount(0);
});

test('a folded bar restores Settings from its tab', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Minimise Settings' }).click();
  await expect(settings).toBeHidden();
  const restore = page.getByRole('list', { name: 'Open windows' }).getByRole('button', { name: 'Settings', exact: true });
  await expect(restore).toBeInViewport({ ratio: 1 });
  await restore.press('Enter');
  await expect(settings).toBeVisible();
  await expect(restore).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('button', { name: /^Menu/ })).toHaveAttribute('aria-expanded', 'false');
});

test('the tabs scroll sideways without moving Open or Menu', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 600 });
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const bar = page.locator('.status-bar');
  const menu = bar.getByRole('button', { name: /^Menu/ });
  await openSettings(page);
  const launch = bar.getByRole('button', { name: 'Open an applet' });
  await launch.click();
  await page.getByRole('listitem').filter({ hasText: 'Notes' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await launch.click();
  await menu.click();
  await page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: /^Messages, \d+ unread$/ }).click();

  const strip = bar.getByRole('list', { name: 'Open windows' });
  const first = strip.getByRole('button').first();
  const last = strip.getByRole('button').last();
  await expect(strip.getByRole('button')).toHaveCount(4);
  // The launcher keeps its meaning in the space it has: a plus on a screen too narrow for the word.
  await expect.poll(() => launch.evaluate((node) => (node as HTMLElement).innerText.trim())).toBe('+');
  await expect(launch).toHaveAccessibleName('Open an applet');
  await strip.hover();
  await page.mouse.wheel(-500, 0);
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(last).not.toBeInViewport({ ratio: 1 });
  await launch.focus();
  for (let index = 0; index < 4; index++) await page.keyboard.press('Tab');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(launch).toBeInViewport({ ratio: 1 });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expectReachable(page, 'scrolling window tabs');
});
