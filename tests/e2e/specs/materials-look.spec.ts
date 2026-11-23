import { expect, type Locator, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn } from '../support/ui.js';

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
  test.setTimeout(240_000);
  const email = await createVerifiedAccount(undefined, 'Mat Erials');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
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
  await page.getByTestId('zoom-fit').click();
  const front = (await canvas
    .locator('[data-piece-name="Front"] [data-testid="cut-line"]')
    .first()
    .boundingBox())!;
  await page.getByTestId('category-details').click();
  await page.getByTestId('tool-buttons').click();
  await page.mouse.click(front.x + front.width * 0.55, front.y + front.height * 0.55);
  await page.keyboard.press('Enter');
  await expect
    .poll(() => canvas.locator('[data-piece-name="Front"] [data-testid="button-mark"]').count())
    .toBeGreaterThan(3);
  await page.getByTestId('category-select').click();

  // Materials: a striped fabric with a picture, a plain fabric, and buttons.
  await page.getByRole('tab', { name: 'Materials' }).click();
  const panel = page.getByTestId('materials-panel');
  await expect(panel.getByTestId('materials-empty')).toBeVisible();
  const rows = panel.getByTestId('material-row');
  const addNamed = async (type: string, name: string) => {
    await panel.getByTestId(`material-add-${type}`).click();
    const row = rows.last();
    await row.getByTestId('material-name').fill(name);
    await row.getByTestId('material-name').press('Enter');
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
  await addNamed('button', 'Shell buttons');
  await expect(panel.locator('[data-testid="material-row"][data-type="fabric"]')).toHaveCount(2);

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
  await card.getByTestId('ai-call').first().locator('summary').click();
  const prompt = card.getByTestId('ai-call-prompt');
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
});
