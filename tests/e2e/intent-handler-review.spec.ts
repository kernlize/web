import type { Page } from '@playwright/test';
import shipped from '../../applets/samples/shipped/samples.json' with { type: 'json' };
import { expect, test } from './fixtures';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

async function startNotesFromStack(page: Page): Promise<void> {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  // The stack's accessible name carries the exact split; match the part both wordings share.
  await page.getByRole('button', { name: /^Open 1 of the 2 in Basics/ }).click();
  await page.getByRole('button', { name: 'Open this applet' }).click();
}

async function requestProfile(page: Page): Promise<void> {
  await page.frameLocator('iframe[title="Notes applet"]').getByRole('button', { name: 'Open a profile' }).click();
}

test('an intent opens a never-opened stack member only after review and delivers the original request', async ({ page }) => {
  await startNotesFromStack(page);
  await requestProfile(page);
  const review = page.getByRole('dialog', { name: 'Review handler grants' });
  const profiles = page.locator('iframe[title="Profiles applet"]');
  await expect(review).toContainText('Notes wants to use Profiles');
  await expect(review.getByRole('checkbox', { name: /opening other applets/ })).toBeChecked();
  await expect(profiles).toHaveCount(0);
  await review.getByRole('button', { name: 'Open and deliver request' }).click();
  await expect(review).toHaveCount(0);
  const delivery = profiles.contentFrame().getByText('Another applet asked this applet to open a profile for decade00….');
  await expect(delivery).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Profiles window' })).toHaveClass(/focused/);

  // The original window is gone; the granted handler opens without another review.
  await page.getByRole('button', { name: 'Close Profiles', exact: true }).click();
  await requestProfile(page);
  await expect(delivery).toHaveCount(1);
  await expect(review).toHaveCount(0);
});

test('cancelling a review leaves the installed handler closed and ungranted', async ({ page }) => {
  await startNotesFromStack(page);
  await requestProfile(page);
  const review = page.getByRole('dialog', { name: 'Review handler grants' });
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('iframe[title="Profiles applet"]')).toHaveCount(0);

  // Repeating a request to the only compatible handler still needs review.
  await requestProfile(page);
  await expect(review).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Choose an applet' })).toHaveCount(0);
  await expect(page.locator('iframe[title="Profiles applet"]')).toHaveCount(0);
});

test('remembering a handler grant does not open a window the firewall excluded from delivery', async ({ page }) => {
  await page.addInitScript((publisher) => {
    if (window !== window.top) return;
    localStorage.setItem('preview:kernl:firewall-rules:v1', JSON.stringify({
      version: 1, default: 'allow', napplets: { [`nip5d:35129:${publisher}:profiles`]: { domains: { intent: 'deny' } } },
    }));
  }, shipped.publisher);
  await startNotesFromStack(page);
  await requestProfile(page);
  const review = page.getByRole('dialog', { name: 'Review handler grants' });
  await review.getByRole('checkbox', { name: 'Remember grants' }).check();
  await review.getByRole('button', { name: 'Open and deliver request' }).click();
  await expect(review.getByRole('alert')).toContainText('was not opened');
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(review).toHaveCount(0);
  const failure = page.getByRole('button', { name: 'Open notification: Profiles could not take the request' });
  await page.getByRole('button', { name: 'Dismiss notification: Profiles could not take the request' }).click();
  await expect(failure).toHaveCount(0);
  await requestProfile(page);
  await expect(failure).toContainText('It could not be opened.');
  await expect(page.locator('iframe[title="Profiles applet"]')).toHaveCount(0);
  await expect(review).toHaveCount(0);
});
