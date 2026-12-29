import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn } from '../support/ui.js';

/**
 * Owner requests of 2026-12-29 (doc 22, ADR-132): the prompt decides who wears the garment, and the
 * pictures are changed in a conversation.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('a shirt for men is worn by a man, and is changed in a conversation', async ({ page }) => {
  test.setTimeout(240_000);
  await resetRateLimits();
  const email = await createVerifiedAccount(undefined, 'Mani Man');
  await page.goto('/sign-in');
  await submitSignIn(page, email, undefined, { defaults: true });
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Menswear');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();

  // Step 1 still shows Women, as it does for everyone the first time.
  await expect(page.getByTestId('size-step-for-women')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('start-prompt').click();
  const prompt = page.getByLabel('Your prompt');
  const why = page.getByTestId('prompt-wearer-why');
  await prompt.fill('A white shirt');
  await expect(why).toContainText('Man, usual for this garment');
  await prompt.fill('A party frock for my daughter');
  await expect(why).toContainText('Girl, from your prompt');
  await prompt.fill('I need a shirt for men');
  await expect(why).toContainText('Man, from your prompt. The patterns are drafted for men');
  await page.screenshot({ path: 'test-results/shots/r10-start.png', fullPage: true });
  const [made] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/analyses')),
    page.getByTestId('prompt-go').click(),
  ]);
  expect(made.postDataJSON()).toMatchObject({ audience: 'men' });

  const chat = page.getByTestId('prompt-chat');
  await expect(page.getByTestId('prompt-picture')).toBeVisible({ timeout: 60_000 });
  await expect(chat.getByTestId('prompt-message')).toHaveCount(1);
  // A question gets words and no new picture.
  const box = chat.getByTestId('prompt-message-input');
  await box.fill('Which fabric would suit it?');
  await box.press('Enter');
  await expect(chat.getByTestId('prompt-reply').last()).toContainText('Demo answer to: Which', {
    timeout: 60_000,
  });
  await expect(page.getByTestId('prompt-version')).toHaveCount(0);
  // A change gets words and a new picture beside the conversation.
  await box.fill('Make the collar smaller');
  await box.press('Enter');
  await expect(page.getByTestId('prompt-version')).toHaveCount(2, { timeout: 60_000 });
  await expect(chat.getByTestId('prompt-message')).toHaveCount(3);
  await expect(chat.getByTestId('prompt-message-version').last()).toHaveText('Version 2');
  await page.screenshot({ path: 'test-results/shots/r10-chat.png' });
  await page.reload();
  await expect(chat.getByTestId('prompt-message')).toHaveCount(3);

  // What the pictures were for goes on into the pattern.
  const [next] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/analyses')),
    page.getByTestId('prompt-use').click(),
  ]);
  expect(next.postDataJSON()).toMatchObject({ mode: 'photo', audience: 'men' });
});
