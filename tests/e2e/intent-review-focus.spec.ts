import { expect, test } from './fixtures';
import { startNotesFromStack } from './intent-review';

test('a review queued behind consent takes focus when active and preserves edits across another prompt', async ({ page }) => {
  await startNotesFromStack(page);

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
