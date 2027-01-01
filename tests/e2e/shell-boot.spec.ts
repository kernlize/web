import { expect, test } from './fixtures';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

test('the page shows the boot screen before the shell script loads', async ({ page }) => {
  await page.route(/\/_astro\/Shell\.[^/]+\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await page.goto(`${base}/app/`, { waitUntil: 'domcontentloaded' });
  const boot = page.locator('#shell-boot');
  await expect(boot).toBeVisible();
  await expect(boot).toHaveText('Starting the shell…');

  // The shell's own boot screen replaces it once the island mounts.
  await expect(page.locator('.shell-root')).toHaveAttribute('data-phase', 'signin', { timeout: 15_000 });
  await expect(boot).toHaveCount(0);
});

test('the page hides the boot screen and asks for scripts when scripts are off', async ({ request }) => {
  const html = await (await request.get(`${base}/app/`)).text();
  expect(html).toContain('<noscript><style>.shell-boot{display:none}</style>');
  expect(html).toContain('The shell needs scripts to run applets. Enable them and reload.');
});
