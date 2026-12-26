import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  openConfigSection,
  openTechPackDialog,
  submitSignIn,
} from '../support/ui.js';

/**
 * Size standards (ADR-067): an organization size chart in Settings, the standard picker in the
 * editor's Sizes tab, and a tech pack with a graded size range — with the offline fake provider.
 */

// 96×64 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAwElEQVR4nO3ZwQnDQADEQPejCtL9lZZ/IP6EsH4MXAVCK5/t67xyzncIFzrnVhGAAqhfVsKgAIpB/e9RY2IBFIMysVYXWg0KoBiUiaVBPfO7gkgHUAzKxNKg5j0W6QCKQZlY8+64KAZQDMrEmgfIy2oAxaBMLA1qHmORDqAYlIk1j46LYgDFoEyshxx/VgMoBmViaVDzHot0AMWgTKx5d1wUAygGZWLNA+RlNYBiUCaWBjWPsUgHUAzKxJpH5+O8ATZMYZYfMZ8kAAAAAElFTkSuQmCC',
  'base64',
);

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

test('size standards: a custom chart, the standard in the editor, a graded tech pack (ADR-067)', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const email = await createVerifiedAccount(undefined, 'Sid Sizes');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);

  // 1. Body measurements: start from UK girls' sizes, keep three.
  await page.goto('/body-measurements');
  await expect(page.getByRole('heading', { level: 1, name: 'Body measurements' })).toBeVisible();
  await page.getByTestId('new-size-chart').click();
  const editor = page.getByTestId('size-chart-editor');
  await editor.getByLabel('Name').fill('House girls');
  await editor.getByLabel('For').click();
  await page.getByRole('option', { name: 'Girls' }).click();
  await editor.getByLabel('Start from').click();
  await page.getByRole('option', { name: 'UK girls sizes' }).click();
  const rows = editor.getByTestId('size-chart-table').locator('tbody tr');
  await expect(rows.first().getByLabel('Size 1 label')).toHaveValue('2-3y');
  while ((await rows.count()) > 3) await rows.last().getByRole('button').click();
  await editor.getByLabel('Size 1 label').fill('S');
  await editor.getByLabel('Size 2 label').fill('M');
  await editor.getByLabel('Size 3 label').fill('L');
  await editor.getByTestId('save-size-chart').click();
  await expect(page.getByTestId('size-chart-list')).toContainText('House girls');
  await expect(page.getByTestId('size-chart-list')).toContainText('S, M, L');

  // 2. A girls' dress from a sketch.
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Sizes');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page
    .getByTestId('upload-dropzone')
    .locator('input[type=file]')
    .setInputFiles([{ name: 'dress.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(page.getByTestId('analysis-input')).toHaveCount(1, { timeout: 45_000 });
  await page.locator('#audience').click();
  await page.getByRole('option', { name: /decide|auto/i }).click();
  await page.getByLabel('Garment', { exact: true }).click();
  await page.getByRole('option', { name: 'Dress' }).click();
  await page.getByTestId('analyze-button').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Review/ })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByLabel('Design name').fill('Sized dress');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // 3. Sizes tab: switch the standard to UK (same body, UK label), then to the house chart.
  await openConfigSection(page, 'size');
  const basics = page.getByTestId('garment-basics');
  await expect(basics.getByLabel('Size', { exact: true })).toContainText('8y');
  await basics.getByLabel('Size standard').click();
  await page.getByRole('option', { name: 'UK', exact: true }).click();
  await expect(basics.getByLabel('Size', { exact: true })).toContainText('7-8y');
  await expect(page.getByTestId('measurements-form')).toContainText('size UK 7-8y');
  await basics.getByLabel('Size standard').click();
  await page.getByRole('option', { name: 'House girls' }).click();
  await expect(page.getByTestId('measurements-form')).toContainText('House girls ·');
  await basics.getByLabel('Size standard').click();
  await page.getByRole('option', { name: 'UK', exact: true }).click();
  // The house chart only has the three smallest sizes, so the nearest UK size is small; pick 7-8y.
  await expect(basics.getByLabel('Size', { exact: true })).toContainText('4-5y');
  await basics.getByLabel('Size', { exact: true }).click();
  await page.getByRole('option', { name: '7-8y' }).click();

  // 4. Tech pack (owner request R7): the design's UK standard and base 7-8y, read-only; more sizes.
  const tpDialog = await openTechPackDialog(page);
  await expect(tpDialog).toContainText('7-8y is always included');
  await expect(tpDialog.getByTestId('config-tp-size-5-6y')).toBeDisabled();
  await tpDialog.getByTestId('tp-edit').click();
  for (const size of ['5-6y', '6-7y', '8-9y', '9-10y'])
    await tpDialog.getByTestId(`config-tp-size-${size}`).check();
  await tpDialog.getByTestId('config-qty-6-7y').fill('20');
  await tpDialog.getByTestId('config-qty-6-7y').press('Enter');
  await tpDialog.getByTestId('techpack-setup-generate').click();
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  const frame = page.frameLocator('[data-testid="techpack-document"]');
  await expect(frame.getByRole('heading', { name: 'Size chart — UK' })).toBeVisible();
  const grade = frame.locator('table.grade').first();
  // S6: every body measurement, the garment per size, the base size's body last.
  await expect(grade.locator('thead th')).toHaveText([
    'Measurement (cm)',
    '± mm',
    /^5-6y/,
    /^6-7y/,
    /^7-8y/,
    /^8-9y/,
    /^9-10y/,
    /^Body/,
  ]);
  await expect(grade.locator('th.base')).toContainText('7-8y');
  await expect(grade.locator('th.body')).toContainText('7-8y');
  await expect(frame.locator('.cover2')).toContainText('5-6y, 6-7y, 7-8y, 8-9y, 9-10y');
  // One garment in the base size, then the order with every size of the tech pack.
  const single = frame.locator('[data-bom="single"]');
  await expect(
    single.locator('tbody tr').filter({ hasText: 'Main fabric' }).locator('td.r'),
  ).toHaveText(/\d\.\d\d m/);
  const order = frame.locator('[data-bom="production"]');
  await expect(order.locator('thead th.r')).toHaveText([
    '5-6y',
    '6-7y',
    '7-8y',
    '8-9y',
    '9-10y',
    'Needed',
    'To buy',
  ]);
});

test('dress forms: make one, draft on it, save a design body as one (ADR-080)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Dora Forms');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);

  // Settings: a women's dress form, started from a standard size, one measurement changed.
  await page.goto('/body-measurements');
  await page.getByTestId('new-dress-form').click();
  const editor = page.getByTestId('size-chart-editor');
  await expect(editor.getByTestId('dress-form-editor')).toBeVisible();
  await editor.getByLabel('Name').fill('Studio form A');
  await editor.getByLabel('Size label').fill('12');
  await editor.getByLabel('Notes').fill('Rack 2');
  await editor.getByLabel('Waist (cm)', { exact: true }).fill('74');
  await editor.getByLabel('Waist (cm)', { exact: true }).blur();
  await editor.getByTestId('save-size-chart').click();
  const list = page.getByTestId('size-chart-list');
  await expect(list).toContainText('Dress forms');
  await expect(list).toContainText('Studio form A');
  await expect(list).toContainText('size 12 · Rack 2');

  // A dress from blocks, drafted on the form.
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Forms');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page.getByTestId('start-library').click();
  await page.getByTestId('library-from-standard').click();
  const start = page.getByTestId('block-start');
  await start.getByTestId('block-shirt').click();
  await start.getByTestId('block-dress').click();
  await start.getByLabel('For').click();
  await page.getByRole('option', { name: 'Women' }).click();
  await start.getByTestId('block-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await openConfigSection(page, 'size');
  await page.getByLabel('Size standard').click();
  await page.getByRole('option', { name: 'Dress form · Studio form A' }).click();
  const form = page.getByTestId('measurements-form');
  await expect(form).toContainText('dress form Studio form A');
  await expect(page.getByTestId('body-waist')).toHaveValue('74.0');

  // Change the body and keep it as another dress form, used by the design straight away.
  await page.getByTestId('body-hip').fill('101');
  await page.getByTestId('body-hip').press('Enter');
  await form.getByTestId('save-size-open').click();
  const dialog = page.getByTestId('save-size');
  await dialog.getByTestId('save-size-mode-dress_form').click();
  await dialog.getByLabel('Name').fill('Fit model Mia');
  await dialog.getByLabel('Size label').fill('M');
  await dialog.getByTestId('save-size-go').click();
  await expect(page.getByText('Saved dress form “Fit model Mia”')).toBeVisible();
  await expect(form).toContainText('dress form Fit model Mia');
  await expect(page.getByTestId('body-hip')).toHaveValue('101.0');
  await page.goto('/body-measurements');
  await expect(page.getByTestId('size-chart-list')).toContainText('Fit model Mia');
});
