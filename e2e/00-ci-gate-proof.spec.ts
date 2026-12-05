import { expect, test } from '@playwright/test';

test('NOVA-016-501 isolated Pages gate deliberately fails', async ({ page }) => {
  await page.goto('./');
  expect(1, 'Intentional failure to exercise the Pages gate').toBe(2);
});
