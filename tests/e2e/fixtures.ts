import { expect, test as base, type Locator, type Page } from '@playwright/test';

/**
 * Every spec imports `test` from here. A page error or a console error anywhere on the page,
 * applet frames included, fails the test that caused it: an effect loop or a thrown handler
 * must not hide behind assertions that happen to pass.
 */
export const test = base.extend<{ pageErrors: string[]; expectedConsoleError: RegExp | null; reachable: void }>({
  // A spec that takes a server down on purpose names the browser's own complaint about it here; nothing else is excused.
  // One pattern, not a list: Playwright reads an array given to `test.use` as a value with options.
  expectedConsoleError: [null, { option: true }],
  pageErrors: [
    async ({ page, expectedConsoleError }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        if (expectedConsoleError?.test(message.text())) return;
        errors.push(`console: ${message.text()}`);
      });
      await use(errors);
      expect(errors, 'page errors and console errors').toEqual([]);
    },
    { auto: true },
  ],
  // Whatever screen a test ends on, nothing under the shell is hidden past an edge (D-084). Every spec
  // checks this without asking, so a new surface is caught by the first test that opens it.
  reachable: [
    async ({ page }, use, testInfo) => {
      await use();
      if (page.isClosed() || testInfo.status !== testInfo.expectedStatus) return;
      // A window resized or a bar opened a moment ago settles first; a clip that stays is the failure.
      await expect.poll(() => clippedBoxes(page), { message: 'content hidden past an edge nothing can scroll, on the screen the test ended on', timeout: 3000 }).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Bring a minimised window back. The bar shows its chips in the dock as long as the row fits; a
 * folded bar (a phone, or a laptop that cannot hold the whole row) keeps the same dock one click
 * away in its menu, so the restore is the same action either way (D-084).
 */
export async function restoreMinimised(page: Page, title: string): Promise<void> {
  const chip = page.getByRole('list', { name: 'Minimised windows' }).getByRole('button', { name: title, exact: true });
  // Minimising can fold the bar a frame after the window goes, which moves the dock into the menu.
  await page.evaluate(() => new Promise((settled) => requestAnimationFrame(() => requestAnimationFrame(settled))));
  if (await page.getByRole('button', { name: /^Menu/ }).isVisible()) await page.getByRole('button', { name: /^Menu/ }).click();
  await chip.click();
}

/** The tabs of the Settings window, in the order it lists them (D-049). */
export const SETTINGS_SECTIONS = ['General', 'Notifications', 'Servers', 'Messages', 'Connections', 'Downloads', 'Media'] as const;

/**
 * Open Settings from the identity menu on the bar, or from the menu a narrow window folds the bar into, and, when a section is named, go to it. Settings
 * is a window, found as the "Settings window" region; it opens on the section last used, so a spec
 * that needs one names it.
 */
export async function openSettings(page: Page, section?: (typeof SETTINGS_SECTIONS)[number]): Promise<Locator> {
  const menu = page.getByRole('button', { name: /^Menu/ });
  if (await menu.isVisible()) {
    // A narrow window folds the bar into one menu.
    await menu.click();
    await page.getByRole('navigation', { name: 'Shell menu' }).getByRole('button', { name: 'Settings' }).click();
  } else {
    await page.locator('details.account summary').click();
    await page.locator('details.account').getByRole('button', { name: 'Settings' }).click();
  }
  const settings = page.getByRole('region', { name: 'Settings window' });
  if (section) await settings.getByRole('tab', { name: section }).click();
  return settings;
}

/**
 * Boxes under the shell that hide part of what they hold (D-084). A box with `overflow: hidden` or
 * `clip` scrolls only for scripts, never for a wheel, a trackpad or a keyboard, so whatever it holds
 * past its edge is gone for the person at the keyboard. Text cut with an ellipsis or a line clamp
 * says that it was cut, a form field scrolls its own text, a screen-reader label is hidden on
 * purpose and a box with no size is collapsed on purpose; nothing else is excused.
 */
export async function clippedBoxes(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const hides = (value: string) => value === 'hidden' || value === 'clip';
    const name = (element: Element) => `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${[...element.classList].map((c) => `.${c}`).join('')}`;
    return [...document.querySelectorAll<HTMLElement>('.shell-root, .shell-root *')]
      .filter((element) => element.getClientRects().length > 0 && element.clientHeight > 0 && element.clientWidth > 0)
      // A form field scrolls its own text with the caret; a screen-reader label is clipped to nothing on purpose.
      .filter((element) => !element.matches('input, textarea, select, .visually-hidden'))
      .flatMap((element) => {
        const style = getComputedStyle(element);
        const tall = hides(style.overflowY) && style.webkitLineClamp === 'none' && element.scrollHeight > element.clientHeight + 1;
        const wide = hides(style.overflowX) && style.textOverflow !== 'ellipsis' && element.scrollWidth > element.clientWidth + 1;
        if (!tall && !wide) return [];
        const edge = element.getBoundingClientRect();
        // The outermost children past the edge, so a failure names what sticks out and not only the box.
        const out = [...element.querySelectorAll('*')]
          .filter((child) => { const box = child.getBoundingClientRect(); return box.width > 0 && ((tall && box.bottom > edge.bottom + 1) || (wide && box.right > edge.right + 1)); })
          .filter((child, _, all) => !all.some((other) => other !== child && other.contains(child)))
          .slice(0, 3).map(name);
        return [`${name(element)} hides ${tall ? `${element.scrollHeight - element.clientHeight}px below` : ''}${tall && wide ? ' and ' : ''}${wide ? `${element.scrollWidth - element.clientWidth}px to the right` : ''} (${out.join(', ')})`];
      });
  });
}

/**
 * The person at the keyboard can reach everything on screen (SOUL.md, D-084): no box under the shell
 * hides what it holds, and the page never scrolls sideways. Every surface a spec opens is checked
 * with this; `reachable-live.spec.ts` walks each one at a short and a narrow window.
 */
export async function expectReachable(page: Page, where: string): Promise<void> {
  await expect.poll(() => clippedBoxes(page), { message: `${where}: content hidden past an edge nothing can scroll`, timeout: 3000 }).toEqual([]);
  const sideways = await page.evaluate(() => (document.scrollingElement ?? document.documentElement).scrollWidth - innerWidth);
  expect(sideways, `${where}: page scrolls sideways`).toBeLessThanOrEqual(0);
}
