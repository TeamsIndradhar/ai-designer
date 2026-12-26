import { expect, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  enableFlags,
  openTechPackDialog,
  submitSignIn,
  zoomFit,
} from '../support/ui.js';

/**
 * Trims (ADR-083): lace edging clicked onto a seam (it shows on the pattern, in the Trims list with
 * its length and on the garment flat), changed to piping, a drawn line turned into a ribbon, a trim
 * erased, and undo.
 */

test.use({ storageState: { cookies: [], origins: [] } });

// The garment flat is switched off by default for now (owner request R8).
test.beforeEach(async ({ page }) => {
  await enableFlags(page, 'garmentFlat');
});

test.beforeEach(async () => {
  await resetRateLimits();
});

async function newSkirt(page: Page) {
  const email = await createVerifiedAccount(undefined, 'Tia Trims');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Trims');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page.getByTestId('start-library').click();
  await page.getByTestId('library-from-standard').click();
  const start = page.getByTestId('block-start');
  // The shirt is picked to begin with: just a skirt.
  await start.getByTestId('block-shirt').click();
  await start.getByTestId('block-skirt').click();
  await start.getByTestId('block-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
}

test('lace, piping and ribbon trims on the pattern and the flat (ADR-083)', async ({ page }) => {
  test.setTimeout(180_000);
  await newSkirt(page);
  const canvas = page.getByTestId('pattern-canvas');
  await zoomFit(page);
  const front = async () =>
    (await canvas
      .locator('[data-piece-name="Front"] [data-testid="seam-line"]')
      .first()
      .boundingBox())!;

  // The Trim tool with lace edging; hovering the hem lights it up, a click attaches the lace.
  await page.getByTestId('category-sketch').click();
  await page.getByTestId('tool-sketch-trim').click();
  await expect(page.getByTestId('trim-options')).toBeVisible();
  await page.getByTestId('trim-kind').selectOption('lace_edging');
  await expect(page.getByTestId('trim-width')).toHaveValue('30');
  let b = await front();
  const hem = { x: b.x + b.width * 0.5, y: b.y + b.height - 2 };
  await page.mouse.move(hem.x, hem.y - 3);
  await page.mouse.move(hem.x, hem.y);
  await expect(canvas.getByTestId('sketch-trim-hover')).toHaveCount(1);
  await page.mouse.click(hem.x, hem.y);
  const trims = canvas.getByTestId('sketch-trim');
  await expect(trims).toHaveCount(1);
  await expect(trims.first()).toHaveAttribute('data-kind', 'lace_edging');
  const rows = page.getByTestId('trim-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Lace edging');
  await expect(rows.first()).toContainText('Front hem');
  const cm = Number((await rows.first().getByTestId('trim-length').innerText()).split(' ')[0]);
  expect(cm).toBeGreaterThan(10);
  // On the garment flat too.
  await expect(page.getByTestId('flat-front').locator('[data-trim="lace_edging"]')).toHaveCount(1);
  await expect(page.getByTestId('flat-back').locator('[data-trim]')).toHaveCount(0);

  // Change it to piping in the list.
  await rows.first().getByTestId('trim-row-kind').selectOption('piping');
  await expect(trims.first()).toHaveAttribute('data-kind', 'piping');
  await expect(rows.first().getByTestId('trim-row-width')).toHaveValue('3');
  await rows.first().getByTestId('trim-row-name').fill('Black satin piping');
  await rows.first().getByTestId('trim-row-name').press('Enter');
  await expect(page.getByTestId('flat-front').locator('[data-trim="piping"]')).toHaveCount(1);

  // A pencil line, turned into a ribbon with the Trim tool.
  await page.getByTestId('tool-sketch').click();
  b = await front();
  await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++)
    await page.mouse.move(b.x + b.width * (0.15 + 0.06 * i), b.y + b.height * 0.6);
  await page.mouse.up();
  const marks = canvas.getByTestId('sketch-mark');
  await expect(marks).toHaveCount(1);
  await page.getByTestId('tool-sketch-trim').click();
  await page.getByTestId('trim-kind').selectOption('ribbon');
  b = await front();
  await page.mouse.click(b.x + b.width * 0.45, b.y + b.height * 0.6);
  await expect(marks).toHaveCount(0);
  await expect(trims).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('Satin ribbon');
  await expect(rows.nth(1)).toContainText('as drawn');

  // Erase the ribbon; undo brings it back (undo steps are per save).
  await expect(page.getByText('Unsaved changes')).toHaveCount(0, { timeout: 15_000 });
  await page.getByTestId('tool-sketch-erase').click();
  b = await front();
  await page.mouse.click(b.x + b.width * 0.45, b.y + b.height * 0.6);
  await expect(trims).toHaveCount(1);
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect(trims).toHaveCount(2);

  // Saved: still there after a reload.
  await expect(page.getByText('Unsaved changes')).toHaveCount(0, { timeout: 15_000 });
  await page.reload();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('category-sketch').click();
  await expect(page.getByTestId('trim-row')).toHaveCount(2);
  await expect(page.getByTestId('trim-row').first()).toContainText('Piping');
});

test('self-fabric ruffle strips and the trim library with prices (ADR-084)', async ({ page }) => {
  test.setTimeout(180_000);
  await newSkirt(page);
  const canvas = page.getByTestId('pattern-canvas');
  await zoomFit(page);
  const front = async () =>
    (await canvas
      .locator('[data-piece-name="Front"] [data-testid="seam-line"]')
      .first()
      .boundingBox())!;
  await page.getByTestId('category-sketch').click();
  await page.getByTestId('tool-sketch-trim').click();
  // No library entries yet.
  await expect(page.getByTestId('trim-library')).toHaveCount(0);

  // A ruffle on the hem: cut from the fabric by default, its strips described.
  await page.getByTestId('trim-kind').selectOption('ruffle');
  let b = await front();
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height - 4);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height - 2);
  const rows = page.getByTestId('trim-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByTestId('trim-row-source-self')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(rows.first().getByTestId('trim-row-strip')).toContainText('straight strip');
  // Bought instead: supplier and price.
  await rows.first().getByTestId('trim-row-source-bought').click();
  await expect(rows.first().getByTestId('trim-row-strip')).toHaveCount(0);
  await rows.first().getByTestId('trim-row-details').click();
  await rows.first().getByTestId('trim-row-supplier').fill('Frill Works');
  await rows.first().getByTestId('trim-row-supplier').press('Enter');
  await rows.first().getByTestId('trim-row-price').fill('3.5');
  await rows.first().getByTestId('trim-row-price').press('Enter');
  await expect(rows.first().getByTestId('trim-row-details')).toHaveText('INR 3.50/m');
  await rows.first().getByTestId('trim-row-name').fill('White cotton ruffle');
  await rows.first().getByTestId('trim-row-name').press('Enter');

  // Save it to the library; the Trim tool offers it now.
  await rows.first().getByTestId('trim-row-save').click();
  await expect(page.getByText(/Saved to the trim library as TRM-/)).toBeVisible();
  await expect(rows.first().getByTestId('trim-row-in-library')).toBeVisible();
  const lib = page.getByTestId('trim-library');
  await expect(lib).toBeVisible();
  await lib.selectOption({ label: 'White cotton ruffle · INR 3.50/m' });
  await expect(page.getByTestId('trim-kind')).toHaveValue('ruffle');
  // Attach it to the waist: it comes with its supplier and price.
  b = await front();
  await page.mouse.move(b.x + b.width * 0.5, b.y + 4);
  await page.mouse.click(b.x + b.width * 0.5, b.y + 1);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('waist');
  await expect(rows.nth(1).getByTestId('trim-row-details')).toHaveText('INR 3.50/m');
  await expect(rows.nth(1).getByTestId('trim-row-in-library')).toBeVisible();

  // The Library page shows it with its price.
  await expect(page.getByText('Unsaved changes')).toHaveCount(0, { timeout: 15_000 });
  await page.goto('/library');
  await page.getByRole('tab', { name: 'Trims' }).click();
  const card = page.getByTestId('artifact-card').filter({ hasText: 'White cotton ruffle' });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByTestId('artifact-trim')).toContainText('Frill Works · INR 3.50/m');
});

test('pencil edits and trims reach the flat, the look and the tech pack (ADR-085)', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await newSkirt(page);
  const canvas = page.getByTestId('pattern-canvas');
  await zoomFit(page);
  const front = async () =>
    (await canvas
      .locator('[data-piece-name="Front"] [data-testid="seam-line"]')
      .first()
      .boundingBox())!;
  await page.getByTestId('category-sketch').click();

  // A pencil edit: cut the hem / side corner off the front (no AI).
  await page.getByTestId('tool-sketch-area').click();
  let b = await front();
  const c = { x: b.x + b.width * 0.93, y: b.y + b.height * 0.95 };
  const r = Math.max(14, b.width * 0.12);
  await page.mouse.move(c.x - r, c.y - r);
  await page.mouse.down();
  for (const [dx, dy] of [
    [r, -r],
    [r, r],
    [-r, r],
    [-r, -r],
  ] as const)
    await page.mouse.move(c.x + dx, c.y + dy, { steps: 6 });
  await page.mouse.up();
  const card = page.getByTestId('sketch-area-card');
  await card.getByTestId('draw-suggestion').filter({ hasText: 'Remove it now' }).click();
  await expect(card).toHaveCount(0);
  const keep = page.getByRole('button', { name: 'Keep as is' });
  if (await keep.isVisible().catch(() => false)) await keep.click();

  // Lace edging on the (edited) hem, with a supplier and price.
  await page.getByTestId('tool-sketch-trim').click();
  await page.getByTestId('trim-kind').selectOption('lace_edging');
  b = await front();
  await page.mouse.move(b.x + b.width * 0.4, b.y + b.height - 4);
  await page.mouse.click(b.x + b.width * 0.4, b.y + b.height - 2);
  const row = page.getByTestId('trim-row').first();
  await expect(row).toContainText('Front hem');
  await row.getByTestId('trim-row-details').click();
  await row.getByTestId('trim-row-supplier').fill('Lace & Co');
  await row.getByTestId('trim-row-supplier').press('Enter');
  await row.getByTestId('trim-row-price').fill('2.5');
  await row.getByTestId('trim-row-price').press('Enter');
  // The flat shows it.
  await expect(page.getByTestId('flat-front').locator('[data-trim="lace_edging"]')).toHaveCount(1);

  // Tech pack (owner request R7), three sizes: committed in the same step.
  const tpDialog = await openTechPackDialog(page);
  // The coloured flat on the cover (ADR-130); view only until Edit (ADR-129).
  await tpDialog.getByTestId('config-cover-flat').click();
  await tpDialog.getByTestId('tp-edit').click();
  // Two more sizes next to the base size, whichever they are.
  const boxes = tpDialog.locator('[data-testid^="config-tp-size-"]:not([disabled]):not(:checked)');
  for (let i = 0; i < 2; i++) await boxes.first().check();
  // One of them on order: the production list needs a quantity.
  await tpDialog.locator('[data-testid^="config-qty-"]').first().fill('10');
  await tpDialog.locator('[data-testid^="config-qty-"]').first().press('Enter');
  await tpDialog.getByTestId('techpack-setup-generate').click();
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  const frame = page.frameLocator('[data-testid="techpack-document"]');
  // The cover is the coloured flat chosen above, with the lace.
  await expect(frame.locator('.cover2 [data-trim="lace_edging"]').first()).toBeAttached();
  // Bill of materials per size, with the lace and its cost.
  const bom = frame.locator('[data-bom="single"]');
  await expect(bom.locator('thead th.r')).toHaveCount(1);
  const lace = bom.locator('tbody tr').filter({ hasText: 'Lace edging' });
  await expect(lace.first().locator('td.r')).toHaveText(/\d+\.\d m/);
  await expect(
    frame.locator('[data-bom="production"] tbody tr').filter({ hasText: 'Lace edging' }).first(),
  ).toContainText(/\d+\.\d0? m/);
  await expect(lace.first()).toContainText('Lace & Co');
  // Its price is in the costing (ADR-128), not in the bill of materials.
  await expect(bom).not.toContainText('estimated cost');
  await expect(
    frame.locator('[data-costing="single"] tbody tr').filter({ hasText: 'Lace edging' }).first(),
  ).toContainText(/\d\/m/);
  // The pattern overview carries the trim and the edited front.
  await expect(frame.locator('figure.overview [data-trim="lace_edging"]')).toBeAttached();
  // Owner request R1: every piece with its size, at one scale.
  await expect(frame.locator('figure.overview').first()).toContainText(/\d+\.\d × \d+\.\d cm/);
  await expect(frame.locator('figure.overview').first()).toContainText('10 cm at scale');
  await expect(frame.getByRole('heading', { name: 'Specification', exact: true })).toHaveCount(0);
});
