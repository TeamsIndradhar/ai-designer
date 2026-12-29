import { expect, type Locator, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  submitSignIn,
  zoomFit,
  openCategory,
  sideTab,
  wholeGarment,
} from '../support/ui.js';

/**
 * Materials and the rebuilt preview look (owner request R5, ADR-097): fabrics and buttons in the
 * Materials tab (with pictures), the look dialog suggesting the model, a fabric per part group,
 * the buttons asked for because the pattern has buttons, the choices kept with the design and sent
 * to the AI, and the look used in the tech pack.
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

/** A Radix select: open it and pick an option. */
async function pick(page: Page, trigger: Locator, option: string | RegExp) {
  await trigger.click();
  await page.getByRole('option', { name: option }).first().click();
}

test('materials and the preview look: model, fabrics per part, buttons (ADR-097)', async ({
  page,
}) => {
  test.setTimeout(480_000);
  const email = await createVerifiedAccount(undefined, 'Mat Erials');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Materials');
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
  await page.getByLabel('Design name').fill('Materials test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // Buttons on the front (the look will ask which buttons).
  const canvas = page.getByTestId('pattern-canvas');
  await zoomFit(page);
  const front = (await canvas
    .locator('[data-piece-name="Front"] [data-testid="cut-line"]')
    .first()
    .boundingBox())!;
  await openCategory(page, 'details');
  await page.getByTestId('tool-buttons').click();
  await page.mouse.click(front.x + front.width * 0.55, front.y + front.height * 0.55);
  await page.keyboard.press('Enter');
  await expect
    .poll(() => canvas.locator('[data-piece-name="Front"] [data-testid="button-mark"]').count())
    .toBeGreaterThan(3);
  await page.getByTestId('category-select').click();

  // Materials: a striped fabric with a picture, a plain fabric, and buttons.
  await wholeGarment(page);
  await sideTab(page, 'fabric').click();
  let panel = page.getByTestId('fabric-panel');
  await expect(panel.getByTestId('materials-empty')).toBeVisible();
  const addNamed = async (type: string, name: string) => {
    // S4: a new material asks for its name, picture and parts before it is added.
    await panel.getByTestId(`material-add-${type}`).click();
    const card = panel.getByTestId('new-material');
    await card.getByTestId('new-material-name').fill(name);
    await card.getByTestId('new-material-save').click();
    await expect(card).toHaveCount(0);
    const row = panel.getByTestId('material-row').last();
    await expect(row.getByTestId('material-name-text')).toHaveText(name);
    return row;
  };
  const striped = await addNamed('fabric', 'Striped poplin');
  await striped.getByTestId('material-composition').fill('100% cotton');
  await striped.getByTestId('material-composition').press('Enter');
  await striped.getByTestId('material-width').fill('145');
  await striped.getByTestId('material-width').press('Enter');
  await striped
    .getByTestId('material-upload')
    .locator('input[type=file]')
    .setInputFiles([{ name: 'stripes.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(striped.getByTestId('material-picture')).toHaveCount(1, { timeout: 45_000 });
  await striped.getByTestId('material-toggle').click();
  await addNamed('fabric', 'Plain white');
  await expect(panel.locator('[data-testid="material-row"][data-type="fabric"]')).toHaveCount(2);
  // Everything else has its own tab (ADR-125); the front shows its buttons once they are chosen.
  await sideTab(page, 'materials').click();
  panel = page.getByTestId('materials-panel');
  await addNamed('button', 'Shell buttons');
  await expect(
    canvas.locator('[data-piece-name="Front"] [data-testid="piece-badge"][data-missing="true"]'),
  ).toHaveCount(0);

  // The look: on a model → model, fabrics per part group, buttons.
  await page.getByTestId('look-button').click();
  const dialog = page.getByRole('dialog', { name: 'Preview the look' });
  await dialog.getByTestId('look-kind-model').click();
  const setup = dialog.getByTestId('look-setup');
  await expect(setup.getByTestId('look-model')).toContainText(/(Female|Male) model/);
  await pick(page, setup.getByTestId('look-model'), 'Female model');
  await setup.getByTestId('look-fabric-many').click();
  await pick(page, setup.getByTestId('look-fabric-main-front'), 'Striped poplin');
  await setup.getByTestId('look-fabric-same').click();
  await expect(setup.getByTestId('look-fabric-main-sleeve')).toContainText('Striped poplin');
  await pick(page, setup.getByTestId('look-fabric-main-collar'), 'Plain white');
  await expect(setup.getByTestId('look-buttons')).toBeVisible();
  await pick(page, setup.getByTestId('look-buttons'), 'Shell buttons');
  await dialog.getByTestId('look-generate').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  // The look is drawn; the AI got the materials; it is the tech pack's look.
  const card = page.getByTestId('look-card').first();
  await expect(card.getByTestId('look-view-front')).toBeVisible({ timeout: 90_000 });
  await expect(card.getByTestId('look-techpack')).toBeVisible();
  await card.getByTestId('ai-calls').locator('summary').first().click();
  // ADR-130: the fabric picture is read first, then the look is drawn with what was read.
  const prompts = card.getByTestId('ai-call-prompt');
  await expect(prompts.filter({ hasText: 'Read the fabric' })).toHaveCount(1);
  const prompt = prompts.filter({ hasText: 'Show the garment' });
  await expect(prompt).toContainText('is a FABRIC SWATCH of Striped poplin');
  await expect(prompt).toContainText('never repeat it as squares, tiles or patches');
  await expect(prompt).toContainText('an adult woman fashion model');
  await expect(prompt).toContainText('Closures (from the materials): Buttons: Shell buttons.');
  await expect(prompt).toContainText('Striped poplin');
  await expect(prompt).toContainText('Plain white');

  // Kept with the design: the dialog opens with the same choices.
  await page.getByTestId('look-button').click();
  await dialog.getByTestId('look-kind-model').click();
  await expect(dialog.getByTestId('look-fabric-main-collar')).toContainText('Plain white');
  await expect(dialog.getByTestId('look-buttons')).toContainText('Shell buttons');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // Owner request R7: Generate → Tech pack. The standard is not a choice; the missing labels are
  // asked for — the main label added here, size and care labels skipped ("to be specified").
  // ADR-126: one screen, filled in; what is missing is named (add it in Materials first).
  await sideTab(page, 'materials').click();
  const missing = panel.getByTestId('materials-missing');
  await expect(missing).toContainText('Care label missing');
  await missing.getByRole('listitem').filter({ hasText: 'Main label' }).getByRole('button').click();
  await panel.getByTestId('new-material-save').click();
  await expect(missing).not.toContainText('Main label');
  await page.getByTestId('generate-menu').click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Generate tech pack with cost',
    'Generate tech pack without cost',
    'Generate tech pack with body measurements',
    'Garment details & sewing instructions',
  ]);
  await page.keyboard.press('Escape');

  // ADR-128: the icons on a piece say what is on it; a click keeps the card open.
  await page.getByTestId('category-select').click();
  await zoomFit(page);
  const icons = canvas.locator('[data-piece-name="Front"] [data-testid="piece-badges"]');
  await icons.hover();
  const pieceCard = page.getByTestId('piece-card');
  await expect(pieceCard).toContainText('Striped poplin');
  await expect(pieceCard).toContainText('Shell buttons');
  await icons.click();
  await pieceCard.getByTestId('piece-card-materials').click();
  await expect(page.getByTestId('piece-materials')).toBeVisible();
  await expect(pieceCard).toHaveCount(0);

  // The reference sketch is small, and opens large.
  await sideTab(page, 'references').click();
  await page.getByTestId('references-panel').getByTestId('reference-thumb').first().click();
  await expect(page.getByTestId('reference-large')).toBeVisible();
  await page.keyboard.press('Escape');

  // Production order: sizes, quantities and materials, no costs (ADR-129).
  await page.getByTestId('production-order-button').click();
  const po = page.getByTestId('production-order-dialog');
  const line = po.getByRole('row').filter({ hasText: 'Shell buttons' });
  await line.locator('[data-testid^="line-qty-"]').fill('9');
  await line.locator('[data-testid^="line-qty-"]').press('Enter');
  await expect(po.locator('[data-testid^="config-price-"]')).toHaveCount(0);
  await expect(po.getByTestId('po-stitching')).toHaveCount(0);
  await po.locator('[data-testid^="config-qty-"]').first().fill('10');
  await po.locator('[data-testid^="config-qty-"]').first().press('Enter');
  await expect(line.locator('[data-testid^="line-buy-"]')).toHaveText('90 pc');
  await po.getByTestId('production-order-save').click();
  // Product costing: the price of the buttons, making costs, a named cost, and the cost at once.
  await page.getByTestId('order-then-costing').click();
  const pc = page.getByTestId('product-costing-dialog');
  const priced = pc.getByRole('row').filter({ hasText: 'Shell buttons' }).first();
  await priced.locator('[data-testid^="config-price-"]').fill('2.5');
  await priced.locator('[data-testid^="config-price-"]').press('Enter');
  await pc.getByTestId('po-stitching').fill('50');
  await pc.getByTestId('po-stitching').press('Enter');
  await pc.getByTestId('po-extra-add').click();
  await pc.getByTestId('po-extra-name-0').fill('Embroidery');
  await pc.getByTestId('po-extra-name-0').press('Enter');
  await pc.getByTestId('po-extra-amount-0').fill('30');
  await pc.getByTestId('po-extra-amount-0').press('Enter');
  const cost = pc.getByTestId('cost-preview');
  await expect(cost).toContainText('Embroidery');
  await expect(cost).toContainText('INR 102.50');
  await expect(cost.getByTestId('cost-total')).toHaveText('INR 1,025.00');
  await pc.getByTestId('product-costing-save').click();
  await page.getByTestId('generate-menu').click();
  await page.getByTestId('menu-quick-body').click();
  const tp = page.getByTestId('techpack-setup');
  await expect(tp.getByTestId('techpack-missing')).toContainText('size label, care label');
  // View only: nothing can be typed until Edit (ADR-129).
  await expect(tp.getByTestId('config-notes')).toBeDisabled();
  // ADR-130: the picture on the cover, on a model; no question about sewing instructions.
  await expect(tp.getByTestId('config-cover-model')).toHaveAttribute('aria-pressed', 'true');
  await expect(tp.getByTestId('tp-model')).toHaveCount(0);
  await tp.getByTestId('techpack-setup-generate').click();
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  const doc = page.frameLocator('[data-testid="techpack-document"]');
  // Cover with the same look image; the garment size chart only; BOM with pictures.
  await expect(doc.locator('.cover2 [data-cover="look"] img')).toBeAttached();
  await expect(doc.locator('[data-compare]').first()).toBeVisible();
  await expect(doc.getByRole('heading', { name: /^Costing/ })).toHaveCount(0);
  await expect(doc.locator('[data-sewing]')).toHaveCount(0);
  await expect(doc.locator('[data-bom="production"]')).toContainText('90');
  const bomRows = doc.locator('[data-bom="single"] tbody tr');
  await expect(bomRows.filter({ hasText: 'Striped poplin' }).locator('td.pic img')).toBeAttached();
  await expect(bomRows.filter({ hasText: 'Main label' })).toHaveAttribute(
    'data-status',
    'specified',
  );
  await expect(bomRows.filter({ hasText: 'Care label' })).toHaveAttribute(
    'data-status',
    'to_be_specified',
  );
  await expect(bomRows.filter({ hasText: 'Care label' })).toContainText('To be specified');
  // A cutting layout per fabric: the striped body and the plain collar.
  await expect(doc.getByRole('heading', { name: 'Cutting layout — Striped poplin' })).toBeVisible();
  await expect(doc.getByRole('heading', { name: 'Cutting layout — Plain white' })).toBeVisible();
  const pages = await doc.locator('body > section').count();
  expect(pages).toBeGreaterThanOrEqual(6);
  expect(pages).toBeLessThanOrEqual(11);

  // Owner requests S5/S6: the look shows beside the canvas; the Configuration tab keeps the
  // production per size and the specifications; Generate tech pack runs in one click and prints the
  // company, the size chart from page 2, the used materials only (no prices) and the costing.
  await page.goBack();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('canvas-look-image')).toBeVisible();
  await sideTab(page, 'configuration').click();
  const cfg = page.getByTestId('configuration-panel');
  const qty = cfg.locator('[data-testid^="config-qty-"]');
  await qty.nth(0).fill('200');
  await qty.nth(0).press('Enter');
  await qty.nth(1).fill('300');
  await qty.nth(1).press('Enter');
  await expect(cfg).toContainText('500 garments');
  await cfg.getByTestId('config-notes').fill('Wash at 30 °C.');
  await cfg.getByTestId('config-notes').press('Tab');
  await expect(cfg.getByTestId('config-missing')).toContainText('Size label');
  await cfg.getByTestId('quick-techpack').click();
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  const doc2 = page.frameLocator('[data-testid="techpack-document"]');
  await expect(doc2.locator('.cover2 [data-company]')).toBeAttached();
  await expect(doc2.locator('.cover2')).toContainText('Wash at 30 °C.');
  await expect(doc2.getByRole('heading', { name: /^Size chart/ })).toBeVisible();
  await expect(doc2.locator('table.size-chart th.body')).toBeAttached();
  await expect(doc2.locator('[data-bom="single"]')).not.toContainText('Supplier');
  await expect(doc2.getByRole('heading', { name: 'Costing — production' })).toBeVisible();
  await expect(doc2.getByText(/Total production cost/)).toBeVisible();
  await expect(doc2.locator('[data-costing="production"]')).toContainText('500');

  // ADR-130: another style is chosen → the tech pack draws that picture itself.
  await page.goBack();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('generate-menu').click();
  await page.getByTestId('menu-quick-techpack-nocost').click();
  await tp.getByTestId('config-cover-sketch').click();
  await tp.getByTestId('techpack-setup-generate').click();
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  await expect(doc2.locator('.cover2 [data-cover="look"] img')).toBeAttached();
  await expect(page.getByTestId('cover-note')).toHaveCount(0);

  // Garment details and sewing instructions: a document of their own.
  await page.goBack();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('generate-menu').click();
  await page.getByTestId('menu-details').click();
  await expect(page.getByTestId('details-model')).toContainText('Default model');
  await page.getByTestId('details-generate').click();
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  await expect(doc2.getByText('Construction order')).toBeVisible();
  await expect(doc2.locator('.cover2')).toHaveCount(0);
});
