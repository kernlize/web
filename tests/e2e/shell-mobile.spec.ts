import type { Locator, Page } from '@playwright/test';
import { expect, expectReachable, openSettings, SETTINGS_SECTIONS, test } from './fixtures';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

test.use({ viewport: { width: 390, height: 844 } });

async function noHorizontalOverflow(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    const wide = [...document.querySelectorAll<HTMLElement>('.shell-root *')]
      .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).position !== 'fixed')
      .filter((element) => element.closest('iframe, .shell-root .frames') === null)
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
  const launch = page.locator('.empty').getByRole('button', { name: 'Open an applet' });
  await expect(launch).toHaveText('Open an applet');
  await expect(launch).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.empty p')).toBeHidden();
  await expect(page.locator('.status-bar').getByRole('button', { name: 'Open an applet' })).toHaveCount(0);
  await expect(page.locator('.status-bar').getByRole('button', { name: /^Menu/ })).toHaveAttribute('aria-expanded', 'false');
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
  await noHorizontalOverflow(page, 'applet window');

  // The guard is a sheet and Settings is a window; on a phone both take the whole width.
  const menu = page.getByRole('button', { name: /^Menu/ });
  await menu.click();
  await expect(page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: 'Open an applet' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: 'Switch to Pulse' }).click();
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
  await page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: /^Messages/ }).click();
  const messages = page.frameLocator('iframe[data-window-id]').nth(1);
  await expect(messages.getByRole('button', { name: 'Ada', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close Messages' })).toBeInViewport({ ratio: 1 });
  await noHorizontalOverflow(page, 'messages window');
});

test('workspace moves into Menu in landscape and returns to a wide bar', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const bar = page.locator('.status-bar');
  await expect(page.locator('.empty button')).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Open an applet' })).toHaveCount(0);
  await expect(bar.getByText('Workspace 1', { exact: false })).toHaveCount(0);
  await bar.getByRole('button', { name: /^Menu/ }).click();
  const sheet = bar.getByRole('navigation', { name: 'Shell menu' });
  await expect(sheet.getByText('Workspace 1 · 0 windows')).toBeVisible();
  await expectReachable(page, 'folded menu in landscape');
  await sheet.getByRole('button', { name: 'Layout: floating' }).click();
  await expect(sheet).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator('.empty button')).toBeHidden();
  await expect(bar.getByRole('button', { name: 'Open an applet' })).toBeVisible();
  await expect(bar.getByRole('button', { name: /^Layout: tiled/ })).toBeVisible();
  await expect(bar.getByRole('button', { name: /^Menu/ })).toHaveCount(0);
});

test('a folded bar restores Settings from the menu dock', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const menu = page.getByRole('button', { name: /^Menu/ });
  await expect(menu).toBeVisible();
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Minimise Settings' }).click();
  await expect(settings).toBeHidden();
  const dock = page.getByRole('list', { name: 'Minimised windows' });
  await expect(dock).toHaveCount(0);

  await menu.click();
  const sheet = page.getByRole('navigation', { name: 'Shell menu' });
  await expect(sheet.getByText('Minimised windows', { exact: true })).toBeVisible();
  await expectReachable(page, 'folded menu with a minimised window');
  const restore = sheet.getByRole('list', { name: 'Minimised windows' }).getByRole('button', { name: 'Settings', exact: true });
  await expect(restore).toBeInViewport({ ratio: 1 });
  await restore.click();
  await expect(settings).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});
