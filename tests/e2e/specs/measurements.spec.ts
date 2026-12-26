import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn, sideTab } from '../support/ui.js';

/**
 * Piece measurements (owner request R4, ADR-096): every edge, curve depth and corner of the front
 * in one list, typed changes as one undo step, locks kept (or the change refused), the joined back
 * asked about in Messages, rows highlighted on the canvas.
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

test('measurements: all of the front, typed changes, locks, matching back (ADR-096)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Mea Sure');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Measures');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page
    .getByTestId('upload-dropzone')
    .locator('input[type=file]')
    .setInputFiles([{ name: 'shirt.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(page.getByTestId('analysis-input')).toHaveCount(1, { timeout: 45_000 });
  await page.getByLabel('Garment', { exact: true }).click();
  await page.getByRole('option', { name: 'Shirt', exact: false }).first().click();
  await page.getByTestId('analyze-button').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Review/ })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByLabel('Design name').fill('Measurements test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // Select the front: the Measure tab lists all of it.
  await page
    .getByTestId('piece-list-item')
    .filter({ hasText: /^Front/ })
    .first()
    .click();
  await sideTab(page, 'measure').click();
  const panel = page.getByTestId('measurements-panel');
  await expect(panel).toBeVisible();
  for (const e of ['neck', 'shoulder', 'armhole', 'side', 'hem'])
    await expect(panel.locator(`[data-testid="measure-edge"][data-edge="${e}"]`)).toHaveCount(1);
  await expect(panel.getByTestId('measure-edge-depth:armhole')).toBeVisible();
  expect(await panel.locator('[data-key^="corner:"]').count()).toBeGreaterThanOrEqual(4);
  await expect(panel.getByTestId('measure-match').filter({ hasText: /side/i })).toHaveCount(1);
  await expect(panel.getByTestId('measure-area')).toContainText('cm²');

  // Hovering a row lights up its edge on the canvas.
  await panel.locator('[data-key="edge-length:side"]').hover();
  await expect(page.getByTestId('measure-highlight')).toHaveCount(1);

  // Lock the armhole, lengthen the side seam by 2 cm: the armhole stays, the back is asked about.
  const armhole = panel.getByTestId('measure-edge-length:armhole');
  const a0 = await armhole.inputValue();
  await panel.getByTestId('lock-edge-length:armhole').click();
  await expect(armhole).toBeDisabled();
  const side = panel.getByTestId('measure-edge-length:side');
  const s0 = Number(await side.inputValue());
  await side.fill(String(s0 + 2));
  await side.press('Enter');
  await expect.poll(async () => Number(await side.inputValue())).toBeCloseTo(s0 + 2, 0);
  await expect(armhole).toHaveValue(a0);
  await expect(page.getByTestId('pattern-right-badge-messages')).toHaveText('1');

  // A locked value that would have to change is reported, and nothing changes.
  await panel.getByTestId('lock-edge-length:hem').click();
  const width = panel.getByTestId('measure-width');
  const w0 = await width.inputValue();
  await width.fill(String(Number(w0) + 3));
  await width.press('Enter');
  await expect(panel.getByTestId('measure-error')).toContainText('hem length');
  await expect(width).toHaveValue(w0);

  // A curve depth and a corner can be typed too; undo takes a change back.
  const depth = panel.getByTestId('measure-edge-depth:armhole');
  await panel.getByTestId('lock-edge-length:armhole').click();
  const d0 = Number(await depth.inputValue());
  await depth.fill(String(d0 + 0.5));
  await depth.press('Enter');
  await expect.poll(async () => Number(await depth.inputValue())).toBeCloseTo(d0 + 0.5, 0);
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Number(await depth.inputValue())).toBeCloseTo(d0, 0);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Number(await side.inputValue())).toBeCloseTo(s0, 0);
});
