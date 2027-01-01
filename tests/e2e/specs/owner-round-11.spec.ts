import { expect, type Page, test } from '@playwright/test';

import { createVerifiedAccount, E2E_PASSWORD, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, sideTab, submitSignIn } from '../support/ui.js';

/**
 * Owner requests of 2027-01-01 (doc 23, ADR-133): locked choices in their own colour, references on
 * the production order, adding and editing materials in the costing, the BoM's heading, purchase
 * orders, Markings with materials, and the admin panel.
 */
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async () => {
  await resetRateLimits();
});

/** Named in the API's PLATFORM_ADMIN_EMAILS (playwright.config.ts). */
const OPERATOR = 'e2e-operator@example.com';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAwElEQVR4nO3ZwQnDQADEQPejCtL9lZZ/IP6EsH4MXAVCK5/t67xyzncIFzrnVhGAAqhfVsKgAIpB/e9RY2IBFIMysVYXWg0KoBiUiaVBPfO7gkgHUAzKxNKg5j0W6QCKQZlY8+64KAZQDMrEmgfIy2oAxaBMLA1qHmORDqAYlIk1j46LYgDFoEyshxx/VgMoBmViaVDzHot0AMWgTKx5d1wUAygGZWLNA+RlNYBiUCaWBjWPsUgHUAzKxJpH5+O8ATZMYZYfMZ8kAAAAAElFTkSuQmCC',
  'base64',
);

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/r11-${name}.png` });

async function openShirt(page: Page) {
  const email = await createVerifiedAccount(undefined, 'Priya Purchase');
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

const type = async (page: Page, testId: string, value: string) => {
  const field = page.getByTestId(testId);
  await field.fill(value);
  await field.press('Enter');
};

test('references, costing, BoM, purchase orders', async ({ page }) => {
  test.setTimeout(240_000);
  await openShirt(page);

  // 1. The size that is always included has its own colour and a lock; the others keep theirs.
  await page.getByTestId('production-order-button').click();
  const order = page.getByTestId('production-order-dialog');
  const base = order.locator('label', { has: page.getByTestId('config-tp-size-M') });
  await expect(base).toHaveAttribute('data-locked', 'true');
  await expect(base.locator('svg')).toBeVisible();
  const colour = (l: typeof base) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await colour(base)).not.toBe(
    await colour(order.locator('label', { has: page.getByTestId('config-tp-size-L') })),
  );
  await expect(page.getByTestId('config-tp-size-M')).toBeChecked();
  await expect(page.getByTestId('config-tp-size-M')).toBeDisabled();

  // 2. An order can start with references only.
  await expect(page.getByTestId('production-order-save')).toBeDisabled();
  await page.getByTestId('order-reference-add-garment').click();
  await page.getByTestId('order-reference-add-button').click();
  const refs = page.getByTestId('order-reference');
  await expect(refs).toHaveCount(2);
  await refs.nth(0).getByTestId('order-reference-note').fill('Same shape, longer sleeve');
  await refs.nth(1).getByTestId('order-reference-name').fill('Shell button from the sample');
  await refs
    .nth(1)
    .locator('input[type=file]')
    .setInputFiles({ name: 'button.png', mimeType: 'image/png', buffer: PNG });
  await expect(refs.nth(1).getByTestId('material-picture')).toBeVisible({ timeout: 30_000 });
  await type(page, 'config-qty-M', '100');
  await refs.nth(0).scrollIntoViewIfNeeded();
  await shot(page, 'references');
  await page.getByTestId('production-order-save').click();
  await page.getByTestId('order-then-costing').click();

  // 3. Costing: what was forgotten can be added here, next to its reference…
  const costing = page.getByTestId('product-costing-dialog');
  await costing.getByTestId('forgotten-add-main_fabric').click();
  await costing.getByTestId('new-material-name').fill('Linen');
  await costing.getByTestId('new-material-save').click();
  await costing.getByTestId('forgotten-add-buttons').click();
  await expect(costing.getByTestId('references-for')).toContainText('not the actual material');
  await expect(costing.getByTestId('references-for').getByTestId('reference-thumb')).toBeVisible();
  await costing.getByTestId('new-material-name').fill('Shell button 11 mm');
  await costing.getByTestId('new-material-save').click();
  await expect(costing.getByTestId('forgotten-add-main_fabric')).toHaveCount(0);
  // …and every detail of a material is changed here.
  const linen = costing.locator('[data-testid^="line-mtl_"]', { hasText: 'Linen' });
  await linen.locator('[data-testid^="line-edit-"]').click();
  const details = costing.getByTestId('material-details');
  await type(page, 'material-supplier', 'Arvind Mills');
  await type(page, 'material-article', 'LN-204');
  await type(page, 'material-width', '140');
  await linen.locator('[data-testid^="config-price-"]').fill('320');
  await linen.locator('[data-testid^="config-price-"]').press('Enter');
  await shot(page, 'costing');
  await details.getByRole('button', { name: 'Done' }).click();
  await expect(linen).toContainText('Arvind Mills · LN-204');
  await page.getByTestId('product-costing-save').click();
  // The same material in the sidebar.
  await sideTab(page, 'fabric').click();
  await page.getByTestId('material-toggle').first().click();
  await expect(page.getByTestId('fabric-panel').getByTestId('material-article')).toHaveValue(
    'LN-204',
  );

  // 4. The bill of materials: a solid heading, every heading over its column.
  await page.getByTestId('bom-costing-button').click();
  const head = page.getByTestId('bom-head');
  await expect(head).toBeVisible({ timeout: 30_000 });
  expect(await colour(head)).not.toBe('rgba(0, 0, 0, 0)');
  const row = page.locator('[data-testid^="bom-row-mtl_"]').first();
  for (let i = 0; i < 7; i++) {
    const [h, c] = [
      await head.locator('th').nth(i).boundingBox(),
      await row.locator('td').nth(i).boundingBox(),
    ];
    expect(Math.abs(h!.x - c!.x)).toBeLessThan(1);
    const right = (l: typeof head) => l.evaluate((e) => getComputedStyle(e).textAlign === 'right');
    expect(await right(head.locator('th').nth(i))).toBe(await right(row.locator('td').nth(i)));
  }
  await shot(page, 'bom');

  // 5. Purchase order: one for everything, then one per person.
  await page.getByTestId('bom-to-purchase').click();
  const po = page.getByTestId('purchase-order-dialog');
  await expect(po.getByTestId('pur-basis')).toContainText('For 100 garments', { timeout: 30_000 });
  await expect(po.getByTestId('pur-tab')).toHaveCount(0);
  const fabric = po.locator('[data-testid^="pur-line-"]', { hasText: 'Linen' });
  const qty = Number(await fabric.locator('[data-testid^="pur-qty-"]').inputValue());
  expect(qty).toBeGreaterThan(50);
  await expect(fabric).toContainText('LN-204');
  await type(page, 'pur-taxPct', '5');
  const total = async () =>
    Number((await po.getByTestId('pur-total').textContent())!.replace(/[^\d.]/g, ''));
  expect(await total()).toBeCloseTo(qty * 320 * 1.05, 0);
  await shot(page, 'purchase-all');
  await po.getByTestId('pur-split-own').click();
  const button = po.locator('[data-testid^="pur-line-"]', { hasText: 'Shell button' });
  await button.getByRole('combobox').click();
  await page.getByRole('option', { name: 'New order…' }).click();
  await expect(po.getByTestId('pur-tab')).toHaveCount(2);
  await po.getByTestId('pur-tab').nth(1).click();
  await type(page, 'pur-title', 'Ravi, buttons');
  await expect(po.getByTestId('pur-tab').nth(1)).toContainText('Ravi, buttons');
  await button.locator('[data-testid^="pur-rate-"]').fill('2.5');
  await button.locator('[data-testid^="pur-rate-"]').press('Enter');
  await type(page, 'pur-supplier', 'Button House');
  await shot(page, 'purchase-own');
  const [printed] = await Promise.all([
    page.waitForEvent('popup'),
    po.getByTestId('pur-print-all').click(),
  ]);
  await expect(printed.locator('.po')).toHaveCount(2);
  await expect(printed.locator('.po').nth(0)).toContainText('Arvind Mills');
  await expect(printed.locator('.po').nth(1)).toContainText('Button House');
  await printed.setViewportSize({ width: 820, height: 1160 });
  await printed.screenshot({ path: 'test-results/shots/r11-purchase-print.png' });
  await printed.close();
  await po.getByTestId('purchase-order-save').click();
  // Kept with the design, and the costing keeps its own price.
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible({
    timeout: 15_000,
  });
  await page.reload();
  await page.getByTestId('purchase-order-button').click();
  await expect(po.getByTestId('pur-tab')).toHaveCount(2, { timeout: 30_000 });
});

test('Markings: lace, holes and designs with their material, place and quantity', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openShirt(page);
  // In the second bar, without switching anything on.
  await expect(page.getByTestId('more-tools')).toHaveCount(0);
  // The top bar stays on one line with the new button, on smaller screens too.
  const bar = page.getByRole('region', { name: 'Editor header' });
  for (const width of [1100, 1260, 1300, 1366, 1400, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const over = await bar.evaluate((e) => {
      const right = e.getBoundingClientRect().right;
      return Math.max(
        ...[...e.querySelectorAll('button')].map((b) => b.getBoundingClientRect().right - right),
      );
    });
    expect(over, `at ${width} px`).toBeLessThanOrEqual(0);
  }
  await page.getByTestId('category-details').click();
  const panel = page.getByTestId('markings-panel');
  await expect(panel).toBeVisible();
  // The shirt's own buttons are there already, counted.
  const buttons = panel.locator('[data-testid="mark-row"][data-kind="buttons"]');
  await expect(buttons.first()).toBeVisible();

  const canvas = page.getByTestId('pattern-canvas');
  const back = canvas.locator('[data-piece-name="Back"]');
  // A patch near the middle of the back is centred on it.
  await page.getByTestId('tool-motif').click();
  const box = (await back.locator('[data-testid="seam-line"]').first().boundingBox())!;
  await page.mouse.click(box.x + 6, box.y + box.height / 2);
  await expect(page.getByTestId('mark-suggestions')).toBeVisible();
  await page.getByTestId('motif-width').fill('60');
  await page
    .getByTestId('mark-suggestions')
    .getByText('Patch 6 cm × 6 cm, centred on the piece')
    .click();
  const patch = panel.locator('[data-testid="mark-row"][data-kind="motif"]');
  await expect(patch).toContainText('Design: patch');
  await expect(patch).not.toContainText('Partly outside');
  await expect(patch.getByTestId('mark-left')).toHaveValue('0');
  // Lined up in centimetres, and made of a material that is then counted.
  await patch.getByTestId('mark-top').fill('20');
  await patch.getByTestId('mark-top').press('Enter');
  await expect(patch.getByTestId('mark-top')).toHaveValue('20');
  await patch.getByTestId('mark-row-add-material').click();
  await patch.getByTestId('new-material-save').click();
  await expect(panel.getByTestId('markings-needed')).toContainText('1 pc');
  await shot(page, 'markings');

  // Lace along the back's hem: a piece cut on the fold needs it on both halves.
  await page.getByTestId('tool-sketch-trim').click();
  await expect(page.getByTestId('trim-options')).toBeVisible();
  await expect(panel).toBeVisible();
  const at = (await back.locator('[data-testid="seam-line"]').first().boundingBox())!;
  await page.mouse.click(at.x + at.width / 3, at.y + at.height - 1);
  const lace = panel.getByTestId('trim-row').first();
  await expect(lace).toBeVisible();
  await expect(lace).toContainText('Back hem');
  const cm = Number((await lace.getByTestId('trim-length').innerText()).split(' ')[0]);
  expect(cm).toBeGreaterThan(45);
  await lace.getByTestId('trim-row-offset').fill('3');
  await expect(lace).toContainText('3 cm in from the hem');
  await lace.getByTestId('trim-row-add-material').click();
  await expect(lace.getByTestId('trim-row-made-of')).toContainText('No price yet');
  await expect(panel.getByTestId('markings-needed')).toContainText(/Lace edging.*m/);
  await shot(page, 'markings-lace');
  // The bill of materials has it once, in metres.
  await page.getByTestId('bom-costing-button').click();
  const table = page.getByTestId('bom-table');
  await expect(table).toBeVisible({ timeout: 30_000 });
  const rows = table.locator('[data-testid^="bom-row-"]', { hasText: 'Lace edging' });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Back — 3 cm in from the hem');
});

test('admin panel: an organization, its people, and a password reset', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  try {
    await createVerifiedAccount(OPERATOR, 'Olga Operator');
  } catch {
    // Left from an earlier run.
  }
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(OPERATOR);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // No organization of their own is needed.
  await page.waitForURL(/onboarding|\/$/);
  await page.goto('/admin');
  await expect(
    page.getByTestId('organization-new').or(page.getByTestId('admin-denied')),
  ).toBeVisible();
  test.skip(
    await page.getByTestId('admin-denied').isVisible(),
    `start the API with PLATFORM_ADMIN_EMAILS=${OPERATOR}`,
  );
  const tag = crypto.randomUUID().slice(0, 8);
  const ownerEmail = `boss-${tag}@example.com`;
  await page.getByTestId('organization-new').click();
  await page.getByTestId('organization-name').fill(`Mill ${tag}`);
  await page.getByTestId('person-email').fill(ownerEmail);
  await page.getByTestId('person-name').fill('Bea Boss');
  await page.getByTestId('password-way-set').click();
  const password = await page.getByTestId('password-value').inputValue();
  expect(password.length).toBeGreaterThan(15);
  await shot(page, 'admin-new');
  await page.getByTestId('new-organization-submit').click();
  await page.getByTestId('admin-search').fill(tag);
  const row = page.getByTestId('organization-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(ownerEmail);
  await row.getByRole('button', { name: /^Open/ }).click();

  await page.getByTestId('member-add').click();
  await page.getByTestId('person-email').fill(`dana-${tag}@example.com`);
  await page.getByTestId('person-name').fill('Dana Designer');
  await page.getByTestId('password-way-set').click();
  await page.getByTestId('add-member-submit').click();
  await expect(page.getByTestId('member-row')).toHaveCount(2);
  await shot(page, 'admin-organization');
  await page.getByRole('button', { name: 'Actions for Dana Designer' }).click();
  await page.getByRole('menuitem', { name: 'Remove from organization' }).click();
  await page.getByTestId('confirm-dialog-yes').click();
  await expect(page.getByTestId('member-row')).toHaveCount(1);

  // The owner signs in with the password that was set, and sees no admin panel.
  const signIn = async (secret: string) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const own = await context.newPage();
    await own.goto('/sign-in');
    await submitSignIn(own, ownerEmail, secret, { defaults: true });
    return own;
  };
  const owner = await signIn(password);
  await expect(
    owner.getByRole('button', { name: new RegExp(`Organization: Mill ${tag}`) }),
  ).toBeVisible();
  await expect(owner.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
  await owner.goto('/admin');
  await expect(owner.getByTestId('admin-denied')).toBeVisible();

  // A new password: the old session ends.
  await page.getByRole('button', { name: 'Actions for Bea Boss' }).click();
  await page.getByRole('menuitem', { name: 'Reset password' }).click();
  await page.getByTestId('password-way-set').click();
  const next = await page.getByTestId('password-value').inputValue();
  await page.getByTestId('reset-password-submit').click();
  await expect(page.getByText('New password set')).toBeVisible();
  await owner.goto('/');
  await expect(owner).toHaveURL(/sign-in/);
  const again = await signIn(next);
  await expect(
    again.getByRole('button', { name: new RegExp(`Organization: Mill ${tag}`) }),
  ).toBeVisible();
  await page.getByTestId('organization-back').click();
  await page.getByRole('tab', { name: 'Users' }).click();
  await expect(page.getByTestId('user-row').first()).toBeVisible();
  await shot(page, 'admin-users');
});
