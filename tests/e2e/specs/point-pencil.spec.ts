import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn } from '../support/ui.js';

/**
 * Point pencil (owner request R6, ADR-095): numbered points, a fitted shape (a smooth U from five
 * clicks, a sharp V from three), editable points (drag, add, Alt-click to remove, corner /
 * smooth), the reading switch, and the same editing on a Point to point mark.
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

test('point pencil: fitted U and V, editable points, reading switch (ADR-095)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Poi Pencil');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Points');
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
  await page.getByLabel('Design name').fill('Point pencil test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  const canvas = page.getByTestId('pattern-canvas');
  const box = async (name: string) =>
    (await canvas
      .locator(`[data-piece-name="${name}"] [data-testid="cut-line"]`)
      .first()
      .boundingBox())!;
  const zoomOn = async (name: string) => {
    await page.getByTestId('zoom-fit').click();
    const b = await box(name);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
  };
  const marks = canvas.getByTestId('sketch-mark');
  const card = page.getByTestId('point-edit-card');
  const lastMarkId = async () => (await marks.last().getAttribute('data-mark-id'))!;
  const pathOf = (id: string) =>
    canvas.locator(`[data-testid="sketch-mark"][data-mark-id="${id}"] path`).last();
  const anchor = (id: string, i: number) =>
    canvas.locator(`[data-testid="mark-anchor"][data-mark-id="${id}"][data-index="${i}"]`);
  const centre = async (id: string, i: number) => {
    const b = (await anchor(id, i).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  await page.getByTestId('category-sketch').click();
  await page.getByTestId('tool-sketch-points').click();

  // Five clicks along a scoop on the front: numbered while dropping, a smooth U when done.
  await zoomOn('Front');
  let b = await box('Front');
  const cx = b.x + b.width * 0.5;
  const top = b.y + b.height * 0.3;
  const w = b.width * 0.3;
  const h = b.height * 0.25;
  for (const s of [0, 0.25, 0.5, 0.75, 1]) {
    const a = Math.PI * (1 - s);
    await page.mouse.click(cx + w * Math.cos(a), top + h * Math.sin(a));
  }
  await expect(canvas.getByTestId('point-number')).toHaveCount(5);
  await expect(canvas.getByTestId('point-arrow')).toHaveCount(1);
  await page.keyboard.press('Enter');
  const u = await lastMarkId();
  await expect(card).toBeVisible();
  await expect(card.getByTestId('fit-shape')).toHaveText('U / scoop');
  await expect(canvas.locator(`[data-testid="mark-anchor"][data-mark-id="${u}"]`)).toHaveCount(5);

  // Drag point 3: the curve follows (one undo step).
  const before = await pathOf(u).getAttribute('d');
  const p3 = await centre(u, 2);
  await page.mouse.move(p3.x, p3.y);
  await page.mouse.down();
  await page.mouse.move(p3.x, p3.y + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => pathOf(u).getAttribute('d')).not.toBe(before);
  await expect(card.getByTestId('point-kind')).toContainText('Point 3');
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => pathOf(u).getAttribute('d')).toBe(before);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => pathOf(u).getAttribute('d')).not.toBe(before);

  // Corner / smooth and the reading switch.
  await anchor(u, 2).waitFor();
  const q = await centre(u, 2);
  await page.mouse.click(q.x, q.y);
  await card.getByTestId('point-corner').click();
  await expect(anchor(u, 2)).toHaveAttribute('data-corner', 'true');
  await expect(card.getByTestId('fit-shape')).toHaveText('Lines and curves');
  await card.getByTestId('point-smooth').click();
  await expect(anchor(u, 2)).toHaveAttribute('data-corner', 'false');
  await card.getByTestId('fit-lines').click();
  await expect(card.getByTestId('fit-shape')).toHaveText('Straight lines');
  await card.getByTestId('fit-fitted').click();
  await expect(card.getByTestId('fit-shape')).toHaveText('U / scoop');

  // Alt-click removes a point; a double click on the line adds one back.
  const p2 = await centre(u, 1);
  await page.keyboard.down('Alt');
  await page.mouse.click(p2.x, p2.y);
  await page.keyboard.up('Alt');
  await expect(canvas.locator(`[data-testid="mark-anchor"][data-mark-id="${u}"]`)).toHaveCount(4);
  await page.keyboard.press('Escape');

  // Three clicks forming a V on the back: two straight legs and a sharp point.
  await zoomOn('Back');
  b = await box('Back');
  const vx = b.x + b.width * 0.5;
  const vy = b.y + b.height * 0.3;
  const vw = b.width * 0.2;
  await page.mouse.click(vx - vw, vy);
  await page.mouse.click(vx, vy + vw * 1.5);
  await page.mouse.click(vx + vw, vy);
  await page.keyboard.press('Enter');
  const v = await lastMarkId();
  await expect(card.getByTestId('fit-shape')).toHaveText('V shape');
  await expect(anchor(v, 1)).toHaveAttribute('data-corner', 'true');
  await page.keyboard.press('Escape');

  // A Point to point mark is edited the same way.
  await page.getByTestId('tool-sketch-lines').click();
  const ly = b.y + b.height * 0.7;
  await page.mouse.click(b.x + b.width * 0.3, ly);
  await page.mouse.click(b.x + b.width * 0.5, ly + 20);
  await page.mouse.click(b.x + b.width * 0.7, ly);
  await page.keyboard.press('Enter');
  const l = await lastMarkId();
  const lBefore = await pathOf(l).getAttribute('d');
  const m2 = await centre(l, 1);
  await page.mouse.move(m2.x, m2.y);
  await page.mouse.down();
  await page.mouse.move(m2.x, m2.y + 25, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => pathOf(l).getAttribute('d')).not.toBe(lBefore);
  await expect(card.getByTestId('fit-shape')).toHaveText('Straight lines');
  // Double-click the line between point 1 and 2: a new point.
  const a1 = await centre(l, 0);
  const a2 = await centre(l, 1);
  await page.mouse.dblclick((a1.x + a2.x) / 2, (a1.y + a2.y) / 2);
  await expect(canvas.locator(`[data-testid="mark-anchor"][data-mark-id="${l}"]`)).toHaveCount(4);
});
