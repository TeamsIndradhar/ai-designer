import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  submitSignIn,
  zoomFit,
  openCategory,
} from '../support/ui.js';

/**
 * Markings tools (ADR-071): buttons spaced on the centre front (with a button stand added when
 * missing), drill holes, a label placed at the centre back, a note, topstitching.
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

test('pattern editor markings: buttons, drill holes, label, note, topstitch (ADR-071)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Mark Markings');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Marks');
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
  await page.getByLabel('Design name').fill('Marks test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  const canvas = page.getByTestId('pattern-canvas');
  const box = async (name: string) =>
    (await canvas
      .locator(`[data-piece-name="${name}"] [data-testid="cut-line"]`)
      .first()
      .boundingBox())!;
  const zoomOn = async (name: string) => {
    await zoomFit(page);
    const b = await box(name);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
  };
  const inside = async (name: string, fx = 0.55, fy = 0.55) => {
    const b = await box(name);
    return { x: b.x + b.width * fx, y: b.y + b.height * fy };
  };
  const card = page.getByTestId('mark-suggestions');
  const ops = page.getByText(/^(Place|Add|Topstitch)/);

  await openCategory(page, 'details');
  for (const t of ['buttons', 'drill', 'placement', 'note', 'stitch'])
    await expect(page.getByTestId(`tool-${t}`)).toBeVisible();

  // Buttons: the front has no overlap yet → a stand and buttons in one go.
  await zoomOn('Front');
  await page.getByTestId('tool-buttons').click();
  let at = await inside('Front');
  await page.mouse.click(at.x, at.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('button stand and');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => canvas.locator('[data-piece-name="Front"] [data-testid="button-mark"]').count())
    .toBeGreaterThan(3);
  // Now the stand is there: choose 4 buttons.
  at = await inside('Front', 0.7, 0.5);
  await page.mouse.click(at.x, at.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('buttons,');
  await card.getByTestId('button-count').fill('4');
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('4 buttons');
  await card.getByTestId('draw-suggestion').first().click();
  await expect(canvas.locator('[data-piece-name="Front"] [data-testid="button-mark"]')).toHaveCount(
    4,
  );

  // Drill hole on the back.
  await zoomOn('Back');
  await page.getByTestId('tool-drill').click();
  at = await inside('Back', 0.6, 0.6);
  await page.mouse.click(at.x, at.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('drill hole here');
  await page.keyboard.press('Enter');
  await expect(canvas.locator('[data-piece-name="Back"] [data-testid="drill-mark"]')).toHaveCount(
    1,
  );

  // Placement: on the back yoke (it has the back neckline) the brand label is suggested first.
  await page.getByTestId('tool-placement').click();
  await zoomOn('Back yoke');
  at = await inside('Back yoke', 0.5, 0.6);
  await page.mouse.click(at.x, at.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText(
    'Brand label at the centre back',
  );
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);

  // A note.
  await page.getByTestId('tool-note').click();
  await zoomOn('Back');
  at = await inside('Back', 0.4, 0.75);
  await page.mouse.click(at.x, at.y);
  await card.getByTestId('note-text').fill('Fully lined');
  await card.getByTestId('note-add').click();
  await expect(canvas.locator('[data-piece-name="Back"] [data-testid="text-mark"]')).toHaveText(
    'Fully lined',
  );

  // Topstitch the back hem.
  await page.getByTestId('tool-stitch').click();
  const hem = await page.evaluate(() => {
    const el = document.querySelector(
      '[data-piece-name="Back"] [data-testid="edge-label-hem"]',
    ) as SVGTextElement;
    const m = (el.parentElement as unknown as SVGGraphicsElement).getScreenCTM()!;
    const pt = new DOMPoint(Number(el.dataset.seamX), Number(el.dataset.seamY)).matrixTransform(m);
    return { x: pt.x, y: pt.y };
  });
  await page.mouse.click(hem.x, hem.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText(
    'Topstitch 6 mm from the hem',
  );
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(ops.first()).toBeVisible();
});
