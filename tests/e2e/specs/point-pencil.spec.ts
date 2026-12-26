import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn, zoomFit } from '../support/ui.js';

/**
 * Point pencil (owner request R6, ADR-095; mouse and suggestions ADR-099): a click drops
 * numbered points (no lines), a double click draws the fitted shape (a smooth U from five points,
 * a sharp V from three), a right click removes the last point, a double right-click deletes the
 * shape; points are moved, re-ordered, added (click the line) and removed afterwards; a
 * suggestion in Messages puts points in order; the same editing on a Point to point mark.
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
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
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
    await zoomFit(page);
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
  const anchors = (id: string) =>
    canvas.locator(`[data-testid="mark-anchor"][data-mark-id="${id}"]`);
  const add = (x: number, y: number) => page.mouse.click(x, y);
  // A double click finishes (its first click drops the last point).
  const finish = (x: number, y: number) => page.mouse.dblclick(x, y);
  const right = (x: number, y: number) => page.mouse.click(x, y, { button: 'right' });

  // Five clicks along a scoop on the front: numbered points only, no lines yet.
  await zoomOn('Front');
  let b = await box('Front');
  const cx = b.x + b.width * 0.5;
  const top = b.y + b.height * 0.3;
  const w = b.width * 0.3;
  // A half circle: every point turns the same way by the same amount (a clear U).
  const h = w;
  const scoop = [0, 0.25, 0.5, 0.75, 1].map((s) => {
    const a = Math.PI * (1 - s);
    return { x: cx + w * Math.cos(a), y: top + h * Math.sin(a) };
  });
  const markCount = await marks.count();
  for (const p of scoop.slice(0, 4)) await add(p.x, p.y);
  await expect(canvas.getByTestId('point-number')).toHaveCount(4);
  await expect(canvas.getByTestId('pencil-point')).toHaveCount(4);
  await expect(marks).toHaveCount(markCount);
  await expect(page.getByRole('menu')).toHaveCount(0);
  // A right click removes the last point (no menu); a click puts it back.
  await right(cx, top - h * 0.6);
  await expect(canvas.getByTestId('point-number')).toHaveCount(3);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await add(scoop[3]!.x, scoop[3]!.y);
  await expect(canvas.getByTestId('point-number')).toHaveCount(4);
  // Double click: the shape is finished and the curve drawn through the points.
  await finish(scoop[4]!.x, scoop[4]!.y);
  await expect(marks).toHaveCount(markCount + 1);
  const u = await lastMarkId();
  await expect(card).toBeVisible();
  await expect(card.getByTestId('fit-shape')).toHaveText('U / scoop');
  await expect(anchors(u)).toHaveCount(5);

  // Drag point 3: the curve follows (one undo step, once the new shape is saved).
  const saved = page.locator('[data-save-status]');
  await expect(saved).toHaveAttribute('data-save-status', 'saved');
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

  // Reorder: point 2 becomes point 3 (and back with undo — once the changes above are saved, so
  // the undo takes back only the re-ordering).
  await expect(saved).toHaveAttribute('data-save-status', 'saved');
  const old2 = await centre(u, 1);
  const old3 = await centre(u, 2);
  await page.mouse.click(old2.x, old2.y);
  await expect(card.getByTestId('point-kind')).toContainText('Point 2');
  await card.getByTestId('point-later').click();
  await expect.poll(async () => (await centre(u, 2)).x).toBeCloseTo(old2.x, 0);
  await expect.poll(async () => (await centre(u, 1)).x).toBeCloseTo(old3.x, 0);
  await expect(saved).toHaveAttribute('data-save-status', 'saved');
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await centre(u, 1)).x).toBeCloseTo(old2.x, 0);

  // After the curve: click its line to add a point; a right click removes it again.
  await page.mouse.move(cx, top + h * 0.5);
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(30);
  }
  const s1 = await centre(u, 0);
  const s2 = await centre(u, 1);
  const pick = { x: (s1.x + s2.x) / 2, y: (s1.y + s2.y) / 2 };
  // The line bulges a little between the points: find a spot on it.
  const hit = await page.evaluate(
    ({ id, px, py }) => {
      const path = document.querySelector(
        `[data-testid="sketch-mark"][data-mark-id="${id}"] path:last-of-type`,
      ) as SVGPathElement;
      const m = path.getScreenCTM()!;
      let best = { x: px, y: py, d: Infinity };
      const L = path.getTotalLength();
      for (let s = 0; s <= L; s += L / 400) {
        const p = path.getPointAtLength(s);
        const q = new DOMPoint(p.x, p.y).matrixTransform(m);
        const d = Math.hypot(q.x - px, q.y - py);
        if (d < best.d) best = { x: q.x, y: q.y, d };
      }
      return best;
    },
    { id: u, px: pick.x, py: pick.y },
  );
  await add(hit.x, hit.y);
  await expect(anchors(u)).toHaveCount(6);
  await page.waitForTimeout(500);
  await right(cx, top - h * 0.6);
  await expect(anchors(u)).toHaveCount(5);

  // Alt-click removes a point.
  const p2 = await centre(u, 1);
  await page.keyboard.down('Alt');
  await page.mouse.click(p2.x, p2.y);
  await page.keyboard.up('Alt');
  await expect(anchors(u)).toHaveCount(4);

  // Double right-click deletes the whole shape; Ctrl+Z brings it back.
  const on = await centre(u, 0);
  await page.waitForTimeout(500);
  await page.mouse.click(on.x, on.y, { button: 'right', clickCount: 2 });
  await expect(marks).toHaveCount(markCount);
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect(marks).toHaveCount(markCount + 1);

  // Points out of order: a suggestion in Messages puts them in order.
  await zoomOn('Front');
  const shuffled = [scoop[0]!, scoop[2]!, scoop[1]!, scoop[3]!];
  for (const p of shuffled) await add(p.x, p.y + h * 0.9);
  await finish(scoop[4]!.x, scoop[4]!.y + h * 0.9);
  const s = await lastMarkId();
  await expect(anchors(s)).toHaveCount(5);
  const tangled = await pathOf(s).getAttribute('d');
  await page.getByRole('tab', { name: /^Messages/ }).click();
  const msg = page.locator('[data-testid="editor-message"][data-topic="point_shape"]').first();
  await expect(msg).toContainText('suggestion');
  await msg.getByTestId('point-suggestion-apply-order').click();
  await expect.poll(() => pathOf(s).getAttribute('d')).not.toBe(tangled);
  // The suggestion is resolved (no longer open) and the points now read as a U; the new shape is
  // looked at again, so a newer suggestion may follow.
  await expect(page.getByTestId('point-suggestion-apply-order')).toHaveCount(0);
  await expect(card.getByTestId('fit-shape')).toHaveText('U / scoop');
  await card.getByTestId('point-edit-close').click();

  // Three clicks forming a V on the back: two straight legs and a sharp point.
  await zoomOn('Back');
  b = await box('Back');
  const vx = b.x + b.width * 0.5;
  const vy = b.y + b.height * 0.3;
  const vw = b.width * 0.2;
  await add(vx - vw, vy);
  await add(vx, vy + vw * 1.5);
  await finish(vx + vw, vy);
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
