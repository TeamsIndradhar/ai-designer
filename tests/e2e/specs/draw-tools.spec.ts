import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  submitSignIn,
  openCategory,
  zoomFit,
} from '../support/ui.js';

/**
 * Smart drawing tools of the pattern editor (ADR-068): the pencil reads what a line is for and
 * suggests it (cut, reshape, pocket…), the cut tool splits a piece, the join tool puts pieces back
 * together along the matching seam, and the pen draws a pocket.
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

test('pattern editor drawing: pencil suggestions, cut, join, pen pocket (ADR-068)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Dee Draw');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Draw');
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
  await page.getByLabel('Design name').fill('Draw test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  const canvas = page.getByTestId('pattern-canvas');
  const cad = page.getByTestId('pattern-cad');
  const pieces = canvas.getByTestId('pattern-piece');
  await zoomFit(page);
  const n0 = await pieces.count();
  const boxOf = async (name: string) =>
    (await canvas
      .locator(`[data-piece-name="${name}"] [data-testid="cut-line"]`)
      .first()
      .boundingBox())!;

  // Zoom in on the back (the wheel zooms around the pointer).
  {
    const bb = await boxOf('Back');
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
  }

  // Draw & cut category with its four tools; B picks the pencil.
  await openCategory(page, 'draw');
  for (const t of ['pencil', 'pen', 'cut', 'join'])
    await expect(page.getByTestId(`tool-${t}`)).toBeVisible();
  await cad.focus();
  await page.keyboard.press('b');
  await expect(page.getByTestId('tool-pencil')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('draw-hint')).toContainText('Draw on a piece');

  // Pencil: a shaky line across the back, seam to seam → "Cut into two pieces" is suggested.
  let b = await boxOf('Back');
  const y = b.y + b.height * 0.45;
  await page.mouse.move(b.x + 2, y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++)
    await page.mouse.move(b.x + 2 + ((b.width - 4) * i) / 20, y + (i % 2 ? 1.5 : -1.5));
  await page.mouse.up();
  const card = page.getByTestId('draw-suggestions');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('draw-reading')).toContainText('Level line');
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('Cut into two pieces');
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('Suggested');
  await expect(card.getByTestId('draw-suggestion').last()).toContainText('style line');
  await page.keyboard.press('Enter');
  await expect(pieces).toHaveCount(n0 + 1);
  await expect(canvas.locator('[data-piece-name="Back upper panel"]')).toHaveCount(1);
  // One undo step takes it back.
  await cad.focus();
  await page.keyboard.press('Control+z');
  await expect(pieces).toHaveCount(n0);
  await page.keyboard.press('Control+y');
  await expect(pieces).toHaveCount(n0 + 1);

  // Join: the yoke back onto the back (the matching new seam is found and suggested).
  await page.getByTestId('tool-join').click();
  await zoomFit(page);
  b = await boxOf('Back upper panel');
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(canvas.getByTestId('join-first')).toHaveCount(1);
  await expect(canvas.getByTestId('join-match').first()).toBeVisible();
  b = await boxOf('Back');
  await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.7);
  const joinCard = page.getByTestId('join-suggestions');
  await expect(joinCard.getByTestId('draw-suggestion').first()).toContainText('style seam 1');
  await expect(joinCard.getByTestId('draw-suggestion').first()).toContainText('they match');
  await joinCard.getByTestId('draw-suggestion').first().click();
  await expect(pieces).toHaveCount(n0);
  await expect(canvas.locator('[data-piece-name="Back upper panel"]')).toHaveCount(0);

  // Cut tool: drag straight across the back, below the middle.
  await page.getByTestId('tool-cut').click();
  b = await boxOf('Back');
  await page.mouse.move(b.x - 20, b.y + b.height * 0.75);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.75, { steps: 4 });
  await page.mouse.move(b.x + b.width + 20, b.y + b.height * 0.75, { steps: 4 });
  await expect(canvas.getByTestId('cut-guide')).toHaveCount(1);
  await page.mouse.up();
  await expect(pieces).toHaveCount(n0 + 1);
  await expect(canvas.locator('[data-piece-name="Back lower panel"]')).toHaveCount(1);

  // Pen: a rectangle inside the back, closed on its first point → pocket suggestions.
  await page.getByTestId('tool-pen').click();
  b = await boxOf('Back');
  // Zoom in on the back so the clicks are well inside it (the fit view is small).
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(30);
  }
  b = await boxOf('Back');
  const px = b.x + b.width * 0.3;
  const py = b.y + b.height * 0.3;
  const pw = b.width * 0.35;
  const ph = b.height * 0.3;
  const pts: [number, number][] = [
    [px, py],
    [px + pw, py],
    [px + pw, py + ph],
    [px, py + ph],
    [px, py],
  ];
  for (const [x, yy] of pts) await page.mouse.click(x, yy);
  const pocket = page.getByTestId('draw-suggestions');
  await expect(pocket.getByTestId('draw-suggestion').first()).toContainText(
    'Mark a pocket position',
  );
  await pocket.getByTestId('draw-suggestion').nth(1).click();
  await expect(pieces).toHaveCount(n0 + 2);
  await expect(canvas.locator('[data-piece-name="Back pocket"]')).toHaveCount(1);
});
