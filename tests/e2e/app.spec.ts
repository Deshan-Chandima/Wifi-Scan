import { expect, test } from '@playwright/test';

/**
 * E2E UI smoke test.
 * Run against a live dev server (backend + vite):
 *   npm run dev
 *   npm run test:e2e
 */
test('renders NetScope navigation shell and all 8 sections', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('NETSCOPE')).toBeVisible();
  for (const label of [
    'Overview',
    'Connected Devices',
    'Bandwidth',
    'Domain Activity',
    'Network Events',
    'Analytics',
    'Router Integrations',
    'Settings',
  ]) {
    await expect(page.getByRole('button', { name: label })).toBeVisible();
  }
});
