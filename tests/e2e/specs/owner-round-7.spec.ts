import { expect, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, sideTab, submitSignIn } from '../support/ui.js';

/**
 * Owner requests of 2026-12-24 (doc 19, ADR-129), with the switches a user has: the design loop with
 * prompts, the start steps, the editor's one bar and one set of tabs, and the tech pack sizes.
 */

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAwElEQVR4nO3ZwQnDQADEQPejCtL9lZZ/IP6EsH4MXAVCK5/t67xyzncIFzrnVhGAAqhfVsKgAIpB/e9RY2IBFIMysVYXWg0KoBiUiaVBPfO7gkgHUAzKxNKg5j0W6QCKQZlY8+64KAZQDMrEmgfIy2oAxaBMLA1qHmORDqAYlIk1j46LYgDFoEyshxx/VgMoBmViaVDzHot0AMWgTKx5d1wUAygGZWLNA+RlNYBiUCaWBjWPsUgHUAzKxJpH5+O8ATZMYZYfMZ8kAAAAAElFTkSuQmCC',
  'base64',
);

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

async function newDesign(page: Page, who: string, project: string) {
  const email = await createVerifiedAccount(undefined, who);
  await page.goto('/sign-in');
  await submitSignIn(page, email, undefined, { defaults: true });
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill(project);
  await page.getByRole('button', { name: 'Create project' }).click();
  // The designs are open, then access, details and sources.
  await expect(page.getByRole('tab')).toHaveText(['Designs', 'Access', 'Details', 'Sources']);
  await expect(page.getByRole('tab', { name: 'Designs' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
}

test('from a prompt: change the picture until it is right, then go on from it', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await newDesign(page, 'Lola Loop', 'Prompts');
  await expect(page.getByTestId('start-modes').getByRole('button')).toHaveCount(6);
  await page.getByTestId('start-prompt').click();
  await page.getByLabel('Your prompt').fill('A knee-length wrap dress');
  await page.getByTestId('prompt-go').click();

  const design = page.getByTestId('prompt-design');
  await expect(design.getByTestId('prompt-picture')).toBeVisible({ timeout: 60_000 });
  // One change, then another made from the first version instead of the second.
  await page.getByTestId('prompt-message-input').fill('Make it red');
  await page.getByTestId('prompt-change-go').click();
  await expect(design.getByTestId('prompt-version')).toHaveCount(2, { timeout: 60_000 });
  await design.getByTestId('prompt-version').first().click();
  await page.getByTestId('prompt-message-input').fill('Add pockets');
  await page.getByTestId('prompt-output-sketch').click();
  await page.getByTestId('prompt-change-go').click();
  await expect(design.getByTestId('prompt-version')).toHaveCount(3, { timeout: 60_000 });
  // The whole conversation stays, with the picture each message led to (ADR-132).
  await expect(page.getByTestId('prompt-message')).toHaveCount(3);
  await expect(page.getByTestId('prompt-message').last()).toContainText('Add pockets');
  await expect(page.getByTestId('prompt-message').last()).toContainText('Version 3');
  await page.screenshot({ path: 'test-results/shots/prompt-loop.png' });
  // A sketch goes on in the sketch flow; an image in the garment photo flow.
  await expect(page.getByTestId('prompt-use')).toHaveText(/Use this sketch/);
  await design.getByTestId('prompt-version').nth(1).click();
  await expect(page.getByTestId('prompt-use')).toHaveText(/Use this image/);
  await page.getByTestId('prompt-use').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Review/ })).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByTestId('generated-sketch')).toBeVisible();
  await expect(page.getByTestId('upload')).toContainText('Your photo');
  await expect(page.getByTestId('custom-prompt')).toContainText('Then: Make it red');

  // Every picture is in the project's sources.
  await page.getByRole('link', { name: 'Back to project' }).click();
  await page.getByRole('tab', { name: 'Sources' }).click();
  await expect(page.getByTestId('source-card')).toHaveCount(4);
  await page.screenshot({ path: 'test-results/shots/sources.png' });
  await page.getByTestId('sources-uploaded').click();
  await expect(page.getByTestId('source-card')).toHaveCount(0);
});

test('start, editor and tech pack as asked on 2026-12-24', async ({ page }) => {
  test.setTimeout(300_000);
  await newDesign(page, 'Rita Round', 'Round seven');
  await page.screenshot({ path: 'test-results/shots/start.png', fullPage: true });

  // The question is asked, and nothing is saved until it is answered.
  await page.getByTestId('start-photo').click();
  await page
    .getByTestId('upload-dropzone')
    .locator('input[type=file]')
    .setInputFiles([{ name: 'shirt.png', mimeType: 'image/png', buffer: PNG }]);
  const ask = page.getByTestId('save-to-library');
  await expect(ask).toContainText('Do you want to save it in the garment photo library?', {
    timeout: 45_000,
  });
  await expect(ask.getByRole('button')).toHaveText(['Yes', 'No']);
  await ask.getByTestId('save-to-library-yes').click();
  await expect(ask).toContainText('Saved in the garment photo library');
  await page.getByLabel('Garment', { exact: true }).click();
  await page.getByRole('option', { name: 'Shirt', exact: true }).click();
  await page.getByTestId('analyze-button').click();

  // Step 4: what the garment does not have is closed first.
  const unused = page.getByTestId('options-unused').first();
  await expect(unused).toBeVisible({ timeout: 90_000 });
  await expect(unused.getByRole('combobox')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/shots/step4.png' });
  await unused.getByTestId('options-unused-toggle').click();
  await expect(unused.getByRole('combobox').first()).toBeVisible();
  await unused.getByTestId('options-unused-toggle').click();
  await expect(unused.getByRole('combobox')).toHaveCount(0);
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // The tool bar: the tool groups (Markings is back since ADR-133), then what the canvas shows.
  const bar = page.getByTestId('cad-toolbar');
  await expect(bar.getByRole('tab')).toHaveText([
    'Arrow for piece selection',
    'Edit tool',
    'Markings',
    'Points & curves',
  ]);
  await expect(bar.getByTestId('more-tools')).toHaveCount(0);
  await expect(bar.getByTestId('view-options').getByRole('button')).toHaveText([
    'Grid',
    'Seam allowance',
    'Mirror images',
    'All sizes',
    'DXF',
    'Hide sketch',
  ]);
  // The top bar, in the owner's order (ADR-131).
  const top = await page
    .getByRole('region', { name: 'Editor header' })
    .getByRole('button')
    .evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  expect(top.slice(-10)).toEqual([
    'Preview look',
    'Final commit',
    'Production order',
    'Product costing',
    'BoM and costing',
    'Purchase order',
    'Generate tech pack',
    'Print actual size',
    'Print view (A4)',
    'History',
  ]);
  await page.screenshot({ path: 'test-results/shots/editor.png' });

  // One set of tabs; a piece from the list turns them to that piece.
  await expect(page.getByTestId('side-tabs').getByRole('tab')).toHaveText([
    'Highlight pattern pieces',
    'Measurement',
    /^Fit defects/,
    'Edit tool',
    'Markings',
    'Component library',
    'Fabric library',
    'Material library',
    'Accessory library',
    /^Messages/,
    'View changes',
    'Reference notes',
    'Global configuration',
    'Generated output',
  ]);
  await sideTab(page, 'pieces').click();
  await page.getByTestId('piece-list-item').first().click();
  await expect(sideTab(page, 'measure')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('side-piece-name')).not.toHaveText('the whole garment');
  await page.screenshot({ path: 'test-results/shots/editor-piece.png' });

  // A note stays with the design, and is not one of the messages.
  await sideTab(page, 'references').click();
  await page.getByTestId('reference-note-text').fill('Match the check at the side seam');
  const kept = page.waitForResponse((r) => r.url().endsWith('/messages') && r.status() === 201);
  await page.getByTestId('reference-note-add').click();
  await kept;
  await sideTab(page, 'messages').click();
  await expect(page.getByTestId('messages-panel')).not.toContainText('Match the check');
  await page.reload();
  await sideTab(page, 'references').click();
  await expect(page.getByTestId('reference-note')).toContainText('Match the check');

  // Production order: XL is ordered, then only S, M and L are chosen.
  await page.getByTestId('production-order-button').click();
  const po = page.getByTestId('production-order-dialog');
  for (const [size, n] of [
    ['S', '10'],
    ['L', '20'],
    ['XL', '7'],
  ] as const) {
    await po.getByTestId(`config-qty-${size}`).fill(n);
    await po.getByTestId(`config-qty-${size}`).press('Enter');
  }
  await expect(po).toContainText('37 garments');
  await po.getByTestId('production-order-save').click();
  await expect(page.getByTestId('order-saved')).toBeVisible();
  await page.getByTestId('order-then-cost').click();

  const tp = page.getByTestId('techpack-setup');
  await expect(tp.getByTestId('tp-mode')).toHaveText('View only');
  await expect(tp.getByTestId('config-tp-size-XL')).toBeChecked();
  await expect(tp.getByTestId('config-tp-size-XL')).toBeDisabled();
  await page.screenshot({ path: 'test-results/shots/techpack-view.png' });
  await tp.getByTestId('tp-edit').click();
  await tp.getByTestId('config-tp-size-XL').click();
  await expect(tp.getByTestId('sizes-left-out')).toContainText('XL (7)');
  await expect(tp.getByTestId('config-qty-XL')).toHaveCount(0);
  await expect(tp).toContainText('30 garments');
  await tp.getByTestId('po-stitching').fill('50');
  await tp.getByTestId('po-stitching').press('Enter');
  await tp.getByTestId('tp-edit').click();
  await expect(tp.getByTestId('po-stitching')).toBeDisabled();
  await tp.getByTestId('techpack-setup-generate').click();
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  const doc = page.frameLocator('[data-testid="techpack-document"]');
  const header = (table: string) => doc.locator(`${table} thead th`);
  await expect(header('[data-bom="order"]')).toHaveText([
    'Garments to produce',
    'S',
    'M',
    'L',
    'Total',
  ]);
  await expect(doc.locator('[data-bom="order"] tbody')).toContainText('30');
  await expect(header('[data-costing="production"]')).toHaveText([
    'Whole order',
    'S',
    'M',
    'L',
    'Total',
  ]);
  await expect(doc.locator('table.size-chart thead')).not.toContainText('XL');
  await expect(doc.locator('body')).not.toContainText('XL');
  await expect(doc.locator('[data-costing="single"]')).toContainText('Stitching');
  await page.screenshot({ path: 'test-results/shots/techpack.png', fullPage: true });

  // The costing counts the same sizes.
  await page.goBack();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('product-costing-button').click();
  const pc = page.getByTestId('product-costing-dialog');
  await expect(pc).toContainText('S × 10, L × 20');
  await expect(pc.getByTestId('cost-order')).toContainText('30 garments');
  await page.screenshot({ path: 'test-results/shots/costing.png' });
  await page.keyboard.press('Escape');
  await page.goto('/');
  await expect(page.getByTestId('home-projects')).toContainText('Round seven');
  await expect(
    page.getByTestId('home-patterns').getByTestId('outfit-thumb').first(),
  ).toHaveAttribute('data-kind', /look|flat/);
  await page.screenshot({ path: 'test-results/shots/home.png', fullPage: true });
});
