import { expect, test } from './fixtures';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

test('a review queued behind consent takes focus when active and preserves edits across another prompt', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  await page.getByRole('button', { name: /^Open 1 of the 2 in Basics/ }).click();
  await page.getByRole('button', { name: 'Open this applet' }).click();

  const notes = page.frameLocator('iframe[title="Notes applet"]');
  const update = notes.getByRole('button', { name: 'Update your profile' });
  await update.click();
  const deny = page.getByRole('dialog', { name: 'Update your profile' }).getByRole('button', { name: 'Deny' });
  await expect(deny).toBeFocused();
  // A running applet can make another request without receiving a pointer or keyboard event.
  await notes.getByRole('button', { name: 'Open a profile' }).dispatchEvent('click');
  await expect(page.getByText('Notes wants to use Profiles', { exact: true })).toHaveCount(1);
  await expect(deny).toBeFocused();
  await page.keyboard.press('Enter');

  const review = page.getByRole('dialog', { name: 'Review handler grants' });
  await expect(review.locator(':focus')).toHaveCount(1);
  const grant = review.getByRole('checkbox', { name: /notifications/ });
  await grant.check();
  await update.dispatchEvent('click');
  await expect(deny).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(review.locator(':focus')).toHaveCount(1);
  await expect(grant).toBeChecked();
});
