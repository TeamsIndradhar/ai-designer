import { expect, type Locator, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, sideTab, submitSignIn } from '../support/ui.js';

/**
 * Owner request of 2027-01-02 (doc 24, ADR-134): accessories with their class, picture, supplier,
 * price and quantity, inside Markings; and the Accessory library.
 */
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async () => {
  await resetRateLimits();
});

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAwElEQVR4nO3ZwQnDQADEQPejCtL9lZZ/IP6EsH4MXAVCK5/t67xyzncIFzrnVhGAAqhfVsKgAIpB/e9RY2IBFIMysVYXWg0KoBiUiaVBPfO7gkgHUAzKxNKg5j0W6QCKQZlY8+64KAZQDMrEmgfIy2oAxaBMLA1qHmORDqAYlIk1j46LYgDFoEyshxx/VgMoBmViaVDzHot0AMWgTKx5d1wUAygGZWLNA+RlNYBiUCaWBjWPsUgHUAzKxJpH5+O8ATZMYZYfMZ8kAAAAAElFTkSuQmCC',
  'base64',
);

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/r12-${name}.png` });

async function openShirt(page: Page) {
  const email = await createVerifiedAccount(undefined, 'Asha Accessory');
  await page.goto('/sign-in');
  await submitSignIn(page, email, undefined, { defaults: true });
  await createOrganizationInOnboarding(page);
  const headers = { origin: new URL(page.url()).origin };
  const orgs = (await (await page.request.get('/v1/orgs')).json()) as { items: { id: string }[] };
  const org = `/v1/orgs/${orgs.items[0]!.id}`;
  const post = async (path: string, data: unknown) => {
    const res = await page.request.post(`${org}/${path}`, {
      data,
      headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
    });
    expect(res.status(), await res.text()).toBe(201);
    return res.json();
  };
  const p = (await post('projects', { name: 'Shirts' })) as { id: string };
  const { design } = (await post(`projects/${p.id}/block-designs`, {
    name: 'Linen shirt',
    patternSpec: {
      family: 'top',
      audience: 'women',
      size: 'M',
      style: { topType: 'shirt', sleeve: 'short', closure: 'front_buttons' },
    },
  })) as { design: { id: string } };
  await page.goto(`/projects/${p.id}/designs/${design.id}`);
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 60_000 });
}

const type = async (within: Page | Locator, testId: string, value: string) => {
  const field = within.getByTestId(testId);
  await field.fill(value);
  await field.press('Enter');
};

test('an accessory has its class, picture, supplier and price before it is placed', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openShirt(page);
  await page.getByTestId('category-details').click();
  const panel = page.getByTestId('markings-panel');

  // Embroidery, with everything about it, then one click on the back.
  await panel.getByTestId('accessory-class-embroidery').click();
  const card = panel.getByTestId('new-material');
  await card.getByTestId('new-material-name').fill('Rose motif');
  await card
    .getByTestId('material-upload')
    .locator('input')
    .setInputFiles({ name: 'rose.png', mimeType: 'image/png', buffer: PNG });
  await expect(card.getByTestId('material-picture')).toBeVisible({ timeout: 60_000 });
  await type(card, 'material-supplier', 'Thread House');
  await type(card, 'material-article', 'TH-12');
  await type(card, 'material-price', '45');
  await shot(page, 'new');
  await card.getByTestId('new-material-save').click();
  await expect(panel.getByTestId('accessory-place')).toHaveAttribute('aria-pressed', 'true');

  const back = page.getByTestId('pattern-canvas').locator('[data-piece-name="Back"]');
  const box = (await back.locator('[data-testid="seam-line"]').first().boundingBox())!;
  await page.mouse.click(box.x + 6, box.y + box.height / 2);
  const choices = page.getByTestId('mark-suggestions');
  await expect(choices).toContainText('Rose motif 8 cm × 8 cm, centred on the piece');
  await choices.getByText('Rose motif 8 cm × 8 cm').click();
  const row = panel.locator('[data-testid="mark-row"][data-kind="motif"]');
  await expect(row).toContainText('Embroidery');
  await expect(row.getByTestId('accessory-details')).toContainText(
    'INR 45.00/pc · Thread House · 1 pc per garment',
  );
  await expect(back.getByTestId('mark-picture')).toHaveCount(1);
  // Changed right there, and the same in the costing.
  await row.getByTestId('accessory-details-toggle').click();
  await type(row, 'material-price', '60');
  await expect(row.getByTestId('accessory-details')).toContainText('INR 60.00/pc');
  await row.scrollIntoViewIfNeeded();
  await shot(page, 'details');
  await row.getByTestId('accessory-save').click();
  await expect(row.getByTestId('accessory-save')).toHaveText('Saved');

  // A kind of the designer's own, bought by the metre.
  await panel.getByTestId('accessory-class-own').click();
  await panel.getByTestId('accessory-own-name').fill('Gota patti');
  await panel.getByRole('button', { name: 'Metre' }).click();
  await panel.getByRole('button', { name: 'Next' }).click();
  await panel.getByTestId('new-material-save').click();
  const at = (await back.locator('[data-testid="seam-line"]').first().boundingBox())!;
  await page.mouse.click(at.x + at.width / 3, at.y + at.height - 1);
  await expect(panel.getByTestId('markings-needed')).toContainText(/Gota patti.*m/i);
  await expect(panel.getByTestId('trim-row-made-of')).toContainText('No price yet');

  await sideTab(page, 'accessories').click();
  const tab = page.getByTestId('accessories-panel');
  await expect(tab.getByTestId('material-row')).toHaveCount(2);
  await shot(page, 'tab');
  await page.getByTestId('bom-costing-button').click();
  const table = page.getByTestId('bom-table');
  await expect(table).toBeVisible({ timeout: 30_000 });
  await expect(table.locator('[data-testid^="bom-row-"]', { hasText: 'Rose motif' })).toHaveCount(
    1,
  );
  await shot(page, 'bom');
  await page.keyboard.press('Escape');

  // The library has both, with the price changed above.
  await page.goto('/accessories');
  const cards = page.getByTestId('library-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: 'Rose motif' })).toContainText('INR 60');
  await cards.filter({ hasText: 'Rose motif' }).getByRole('button', { name: /^Edit/ }).click();
  await expect(page.getByTestId('library-item-picture')).toHaveText('Change the picture');
  await shot(page, 'edit');
  await page.getByLabel('Supplier').fill('Silk Route');
  await page.getByTestId('library-item-save').click();
  await expect(cards.filter({ hasText: 'Silk Route' })).toHaveCount(1);

  // Buttons kept as materials can move over.
  await page.goto('/materials');
  await page.getByTestId('library-add').click();
  await page.locator('#lib-name').fill('Shell button');
  await page.getByTestId('library-item-save').click();
  await page.getByTestId('library-to-accessories').click();
  await expect(cards).toHaveCount(0);
  await page.goto('/accessories');
  await expect(cards).toHaveCount(3);
  await shot(page, 'library');
});
