import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  submitSignIn,
  openCategory,
  sideTab,
  zoomFit,
} from '../support/ui.js';

/**
 * Construction tools (ADR-070): move a dart (fit unchanged), flare a hem, pleat, facing, button
 * stand, ease a sleeve cap, unfold and cut on the fold.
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

test('pattern editor construction: darts, fullness, pleats, facing, extension, ease, fold (ADR-070)', async ({
  page,
}) => {
  test.setTimeout(200_000);
  const email = await createVerifiedAccount(undefined, 'Cora Construct');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Build');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page
    .getByTestId('upload-dropzone')
    .locator('input[type=file]')
    .setInputFiles([{ name: 'dress.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(page.getByTestId('analysis-input')).toHaveCount(1, { timeout: 45_000 });
  await page.getByLabel('Garment', { exact: true }).click();
  await page.getByRole('option', { name: 'Dress' }).click();
  await page.getByTestId('analyze-button').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Review/ })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByLabel('Design name').fill('Build test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  const canvas = page.getByTestId('pattern-canvas');
  const pieces = canvas.getByTestId('pattern-piece');
  await zoomFit(page);
  const n0 = await pieces.count();
  const names = async () =>
    canvas
      .locator('[data-testid="pattern-piece"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-piece-name') ?? ''));
  const all = await names();
  const front =
    all.find((n) => /front/i.test(n) && /bodice/i.test(n)) ?? all.find((n) => /front/i.test(n))!;
  const skirt = all.find((n) => /skirt/i.test(n) && /front/i.test(n))!;
  const sleeve = all.find((n) => /sleeve/i.test(n))!;
  /** Screen point of a seam's middle (from its label). */
  const seamPoint = (name: string, edge: string) =>
    page.evaluate(
      ([n, e]) => {
        const el = document.querySelector(
          `[data-piece-name="${n}"] [data-testid="edge-label-${e}"]`,
        ) as SVGTextElement | null;
        if (!el) return null;
        const m = (el.parentElement as unknown as SVGGraphicsElement).getScreenCTM()!;
        const pt = new DOMPoint(Number(el.dataset.seamX), Number(el.dataset.seamY)).matrixTransform(
          m,
        );
        return { x: pt.x, y: pt.y };
      },
      [name, edge] as const,
    );
  const zoomOn = async (name: string) => {
    await zoomFit(page);
    const b = (await canvas
      .locator(`[data-piece-name="${name}"] [data-testid="cut-line"]`)
      .first()
      .boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 1; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
  };
  const seamText = async (name: string, edge: string) =>
    (await canvas
      .locator(`[data-piece-name="${name}"] [data-testid="edge-label-${edge}"]`)
      .first()
      .textContent()) ?? '';

  await openCategory(page, 'build');
  for (const t of ['dart', 'pleat', 'fullness', 'facing', 'extension', 'ease'])
    await expect(page.getByTestId(`tool-${t}`)).toBeVisible();

  // Darts: add one on the side seam, then move it to the shoulder (it pivots; the fit stays).
  await zoomOn(front);
  await page.getByTestId('tool-dart').click();
  await expect(canvas.getByTestId('dart-marker')).toHaveCount(0);
  const side = (await seamPoint(front, 'side'))!;
  await page.mouse.click(side.x, side.y);
  const card = page.getByTestId('construct-suggestions');
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('Add a new dart here');
  await page.keyboard.press('Enter');
  await expect(canvas.getByTestId('dart-marker')).toHaveCount(1);
  const sh = (await seamPoint(front, 'shoulder'))!;
  await page.mouse.click(sh.x, sh.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText(
    'Move the dart to the shoulder',
  );
  await card.getByTestId('draw-suggestion').first().hover();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(canvas.getByTestId('dart-marker')).toHaveCount(1);
  // Clicking the dart offers what can be done with it.
  const dartAt = await page.evaluate(() => {
    const pl = document.querySelector('[data-testid="dart-marker"] polyline') as SVGPolylineElement;
    const pts = pl
      .getAttribute('points')!
      .split(' ')
      .map((q) => q.split(',').map(Number));
    const p = new DOMPoint(
      (pts[0]![0]! + pts[1]![0]!) / 2,
      (pts[0]![1]! + pts[1]![1]!) / 2,
    ).matrixTransform(pl.getScreenCTM()!);
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(dartAt.x, dartAt.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('Move the dart');
  await expect(card).toContainText('Turn it into gathers');
  await page.keyboard.press('Escape');

  // Fullness: flare the skirt hem.
  await zoomOn(skirt);
  await page.getByTestId('tool-fullness').click();
  const hem0 = await seamText(skirt, 'hem');
  const hp = (await seamPoint(skirt, 'hem'))!;
  await page.mouse.click(hp.x, hp.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('flare at the hem');
  await page.keyboard.press('Enter');
  await expect.poll(() => seamText(skirt, 'hem')).not.toBe(hem0);

  // Pleat: a box pleat in the skirt.
  await page.getByTestId('tool-pleat').click();
  const sb = (await canvas
    .locator(`[data-piece-name="${skirt}"] [data-testid="cut-line"]`)
    .first()
    .boundingBox())!;
  await page.mouse.click(sb.x + sb.width * 0.6, sb.y + sb.height * 0.5);
  await expect(card.getByTestId('draw-suggestion')).toHaveCount(4);
  await card.getByTestId('construct-amount').fill('4');
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('4 cm deep');
  await card.getByTestId('draw-suggestion').filter({ hasText: 'Box pleat' }).click();
  await expect(card).toHaveCount(0);

  // Facing for the front neckline: a new piece.
  await zoomOn(front);
  await page.getByTestId('tool-facing').click();
  const np = (await seamPoint(front, 'neck'))!;
  await page.mouse.click(np.x, np.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('neckline facing');
  await page.keyboard.press('Enter');
  await expect(pieces).toHaveCount(n0 + 1);

  // Ease the sleeve cap to fit the armhole.
  await zoomOn(sleeve);
  await page.getByTestId('tool-ease').click();
  const cp = (await seamPoint(sleeve, 'cap'))!;
  await page.mouse.click(cp.x, cp.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('Ease to fit');
  const cap0 = await seamText(sleeve, 'cap');
  await page.keyboard.press('Enter');
  await expect.poll(() => seamText(sleeve, 'cap')).not.toBe(cap0);

  // Unfold the skirt and cut it on the fold again.
  await sideTab(page, 'pieces').click();
  await page.getByTestId('piece-list-item').filter({ hasText: skirt }).first().click();
  await expect(page.getByTestId('rail-unfold')).toBeEnabled();
  await page.getByTestId('rail-unfold').click();
  await expect(page.getByTestId('rail-unfold')).toBeDisabled();
  await expect(
    canvas.locator(`[data-piece-name="${skirt}"] [data-testid="fold-mark"]`),
  ).toHaveCount(0);

  // Button stand on the front: no longer on the fold.
  await zoomOn(front);
  await page.getByTestId('tool-extension').click();
  const cf = (await seamPoint(front, 'cf'))!;
  await page.mouse.click(cf.x, cf.y);
  await expect(card.getByTestId('draw-suggestion').first()).toContainText('Button stand');
  await page.keyboard.press('Enter');
  await expect(
    canvas.locator(`[data-piece-name="${front}"] [data-testid="fold-mark"]`),
  ).toHaveCount(0);
});
