import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  openCategory,
  openConfigSection,
  submitSignIn,
  zoomFit,
} from '../support/ui.js';

/**
 * Grading (ADR-072): a hand-edited piece follows a size change (graded, the edit kept), and the
 * all-sizes view draws every size on top of the pattern.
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

test('pattern editor sizes: hand-edited pieces are graded, all sizes on top (ADR-072)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Gail Grade');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Grade');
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
  await page.getByLabel('Design name').fill('Grade test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  const canvas = page.getByTestId('pattern-canvas');
  const dim = async (name: string, which: 'width' | 'height') =>
    parseFloat(
      (await canvas
        .locator(`[data-piece-name="${name}"] [data-testid="piece-${which}"]`)
        .first()
        .textContent()) ?? '0',
    );
  await zoomFit(page);

  // Lengthen the skirt front by 4 cm (a hand edit).
  const h0 = await dim('Skirt front', 'height');
  await openCategory(page, 'size');
  await page.getByTestId('tool-lengthen').click();
  const b = (await canvas
    .locator('[data-piece-name="Skirt front"] [data-testid="cut-line"]')
    .first()
    .boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.6);
  await page.getByTestId('spread-amount').fill('4');
  await page.getByTestId('spread-amount').press('Enter');
  await expect.poll(() => dim('Skirt front', 'height')).toBeCloseTo(h0 + 4, 0);
  const w1 = await dim('Skirt front', 'width');
  const back0 = await dim('Skirt back', 'width');

  // A bigger size: the edited skirt front grows with it and keeps its extra 4 cm.
  await openConfigSection(page, 'size');
  await expect(page.getByTestId('edited-banner').first()).toContainText('graded');
  const basics = page.getByTestId('garment-basics');
  await basics.getByLabel('Size', { exact: true }).click();
  await page.getByRole('option', { name: '12y', exact: true }).click();
  await expect.poll(() => dim('Skirt front', 'width')).toBeGreaterThan(w1 + 1);
  expect(await dim('Skirt back', 'width')).toBeGreaterThan(back0);
  const back1 = await dim('Skirt back', 'height');
  const front1 = await dim('Skirt front', 'height');
  expect(front1 - back1).toBeGreaterThan(3);
  expect(front1 - back1).toBeLessThan(5);

  // All sizes drawn on top, smaller in blue, larger in red.
  await page.getByTestId('toggle-all-sizes').click();
  await expect(page.getByTestId('nested-legend')).toBeVisible();
  const n = await canvas.locator('[data-testid="nested-sizes"] polygon').count();
  expect(n).toBeGreaterThan(10);
  await page.getByTestId('nested-size-8y').click();
  await expect
    .poll(() => canvas.locator('[data-testid="nested-sizes"] polygon').count())
    .toBeLessThan(n);
  await expect(canvas.locator('[data-testid="nested-sizes"] polygon[data-size="8y"]')).toHaveCount(
    0,
  );
});
