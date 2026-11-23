import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn } from '../support/ui.js';

/**
 * Linked editing (ADR-069): walk a seam along its partner, a nudge when an edit makes seams stop
 * fitting, the Linked switch (front and back change together), square corners and blend curves.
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

test('pattern editor linked editing: walk seams, seam nudge, linked, square, blend (ADR-069)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Lin Linked');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Linked');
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
  await page.getByLabel('Design name').fill('Linked test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  const canvas = page.getByTestId('pattern-canvas');
  const cad = page.getByTestId('pattern-cad');
  await page.getByTestId('zoom-fit').click();
  const boxOf = async (name: string) =>
    (await canvas
      .locator(`[data-piece-name="${name}"] [data-testid="cut-line"]`)
      .first()
      .boundingBox())!;
  // Zoom in between the front and the back.
  {
    const f = await boxOf('Front');
    const b = await boxOf('Back');
    await page.mouse.move((f.x + b.x + b.width) / 2, (f.y + b.y + b.height) / 2);
    // (3 steps: the editor's layout leaves more room between pieces, owner request R10.)
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
  }
  const sideSeam = async (name: string) => {
    const b = await boxOf(name);
    return { x: b.x + b.width - 2, y: b.y + b.height * 0.72 };
  };

  // Match seams → Walk: click the back's side seam; the front's lights up and they fit.
  await page.getByTestId('category-match').click();
  for (const t of ['walk', 'square', 'blend'])
    await expect(page.getByTestId(`tool-${t}`)).toBeVisible();
  await page.getByTestId('tool-walk').click();
  await expect(page.getByTestId('match-summary')).toContainText('Click a seam');
  let at = await sideSeam('Back');
  await page.mouse.click(at.x, at.y);
  const walk = page.getByTestId('walk-panel');
  await expect(walk).toContainText('Side seams');
  await expect(walk.getByTestId('walk-status')).toHaveText('They fit');
  await expect(canvas.getByTestId('walk-ghost')).toHaveCount(1);
  await walk.getByTestId('walk-slider').fill('100');
  await expect(canvas.getByTestId('walk-ghost')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // Seam tool: make the front side seam 2 cm longer → the editor offers to make the back match.
  await page.getByTestId('category-mark').click();
  await page.getByTestId('tool-seam').click();
  at = await sideSeam('Front');
  await page.mouse.click(at.x, at.y);
  const len = page.getByTestId('seam-length');
  await expect(page.getByTestId('seam-bar')).toContainText('side seam');
  const L0 = parseFloat(await len.inputValue());
  await len.fill(String(L0 + 2));
  await len.press('Enter');
  // The question waits in the Messages panel (R3) — the tab shows how many are open.
  await expect(page.getByTestId('pattern-right-badge-messages')).toHaveText('1');
  await page.getByRole('tab', { name: /^Messages/ }).click();
  const nudge = page.getByTestId('seam-nudge');
  await expect(nudge).toContainText('side seams no longer fit');
  await nudge.getByTestId('nudge-fix-b').click();
  await expect(nudge).toHaveCount(0);
  await expect(page.getByTestId('pattern-right-badge-messages')).toHaveCount(0);
  // Undo the update → the question is open again; redo answers it again.
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect(nudge).toHaveCount(1);
  const saved = page.waitForResponse(
    (r) => r.url().includes('/messages/history') && r.request().method() === 'POST',
  );
  await page.keyboard.press('Control+Shift+z');
  await expect(nudge).toHaveCount(0);
  await saved;
  await expect(page.locator('[data-save-status]').first()).toHaveAttribute(
    'data-save-status',
    'saved',
  );
  // Kept with the design: after a reload it is listed as resolved.
  await page.reload();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: /^Messages/ }).click();
  await page.getByTestId('messages-show-all').click();
  await expect(
    page.locator('[data-testid="editor-message"][data-topic="follow_up"]').first(),
  ).toHaveAttribute('data-state', 'answered');
  await page.getByTestId('category-match').click();
  await page.getByTestId('tool-walk').click();
  at = await sideSeam('Back');
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId('walk-status')).toHaveText('They fit');
  await page.keyboard.press('Escape');

  // Linked: a seam length set on the front also sets the back — no nudge.
  await page.getByTestId('linked-toggle').click();
  await expect(page.getByTestId('linked-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('category-mark').click();
  await page.getByTestId('tool-seam').click();
  at = await sideSeam('Front');
  await page.mouse.click(at.x, at.y);
  const L1 = parseFloat(await len.inputValue());
  await len.fill(String(L1 - 1));
  await len.press('Enter');
  await expect(page.getByText(/linked: Back/).first()).toBeVisible();
  await expect(nudge).toHaveCount(0);

  // Linked lengthen: one line on the front lengthens the back as well.
  const h = async (name: string) =>
    parseFloat(
      (await canvas
        .locator(`[data-piece-name="${name}"] [data-testid="piece-height"]`)
        .textContent()) ?? '0',
    );
  const fh = await h('Front');
  const bh = await h('Back');
  await page.getByTestId('category-size').click();
  await page.getByTestId('tool-lengthen').click();
  const fb = await boxOf('Front');
  await page.mouse.click(fb.x + fb.width / 2, fb.y + fb.height * 0.8);
  await page.getByTestId('spread-amount').fill('3');
  await page.getByTestId('spread-amount').press('Enter');
  await expect.poll(() => h('Front')).toBeCloseTo(fh + 3, 0);
  await expect.poll(() => h('Back')).toBeCloseTo(bh + 3, 0);
  await page.getByTestId('linked-toggle').click();

  // Square corners: markers with angles, then square them all.
  await page.getByTestId('category-match').click();
  await page.getByTestId('tool-square').click();
  await expect(canvas.getByTestId('corner-marker').first()).toBeVisible();
  await page.getByTestId('match-fix-all').click();
  await expect(page.getByTestId('match-all-good')).toContainText('All corners are square');

  // Blend: kinks where curves cross a seam; blend them.
  await page.getByTestId('tool-blend').click();
  const before = await canvas.getByTestId('blend-marker').count();
  expect(before).toBeGreaterThan(0);
  await page.getByTestId('match-fix-all').click();
  await expect.poll(() => canvas.getByTestId('blend-marker').count()).toBeLessThan(before);
  await cad.focus();
});
