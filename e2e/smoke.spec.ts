import { expect, test } from '@playwright/test';

test('renders login screen with accessible fields', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
});

test('authenticated smoke: Home, Monthly Budget, Category Caps, Log Expense, Settings Sync Queue', async ({
  page,
}) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  test.skip(
    !email || !password,
    'Set E2E_EMAIL and E2E_PASSWORD to run authenticated smoke flow',
  );

  await page.goto('/');
  await page.getByLabel('Email address').fill(email!);
  await page.getByLabel('Password').fill(password!);
  await page.getByRole('button', { name: 'Sign In' }).click();

  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
  await expect(page.getByText('Day-to-Day Spending')).toBeVisible();

  await page.getByRole('button', { name: 'Edit monthly budget' }).click();
  await page.getByRole('button', { name: /Close/i }).first().click();

  await page.getByRole('button', { name: 'Manage category budget caps' }).click();
  await page.getByRole('button', { name: /Close/i }).first().click();

  await page.getByRole('button', { name: 'Log Expense' }).click();
  await page.getByRole('button', { name: /Close/i }).first().click();

  await page.goto('/settings');
  await expect(page.getByText('Sync Queue')).toBeVisible();
});
