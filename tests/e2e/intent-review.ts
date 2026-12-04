import type { Page } from '@playwright/test';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';

export async function startNotesFromStack(page: Page): Promise<void> {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('tab', { name: 'Stacks' }).click();
  // The stack's accessible name carries the exact split; match the part both wordings share.
  await page.getByRole('button', { name: /^Open 1 of the 2 in Basics/ }).click();
  await page.getByRole('button', { name: 'Open this applet' }).click();
}

export async function requestProfile(page: Page): Promise<void> {
  await page.frameLocator('iframe[title="Notes applet"]').getByRole('button', { name: 'Open a profile' }).click();
}
