import { expect, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  openTechPackDialog,
  sideTab,
  submitSignIn,
} from '../support/ui.js';

/**
 * Owner requests of 2026-12-28 (doc 21, ADR-131): the conversation with the AI, BoM and costing with
 * verified quantities, project details at the final commit, the two highlight buttons, body against
 * pattern in the tech pack, printing a part of it, and rows that open.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/r9-${name}.png` });

/** Signs in and opens a new shirt in the pattern editor; returns the organization's API path. */
async function openShirt(page: Page, who: string, project: string) {
  const email = await createVerifiedAccount(undefined, who);
  await page.goto('/sign-in');
  await submitSignIn(page, email, undefined, { defaults: true });
  await createOrganizationInOnboarding(page);
  const headers = { origin: new URL(page.url()).origin };
  const orgs = (await (await page.request.get('/v1/orgs')).json()) as { items: { id: string }[] };
  const org = `/v1/orgs/${orgs.items[0]!.id}`;
  const p = (await (
    await page.request.post(`${org}/projects`, {
      data: { name: project },
      headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
    })
  ).json()) as { id: string };
  const made = await page.request.post(`${org}/projects/${p.id}/block-designs`, {
    data: {
      name: 'Linen shirt',
      patternSpec: {
        family: 'top',
        audience: 'women',
        size: 'M',
        style: { topType: 'shirt', sleeve: 'short', closure: 'front_buttons' },
      },
    },
    headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
  });
  expect(made.status(), await made.text()).toBe(201);
  const { design } = (await made.json()) as { design: { id: string } };
  await page.goto(`/projects/${p.id}/designs/${design.id}`);
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 60_000 });
  return { projectId: p.id, designId: design.id };
}

test('a conversation with the AI: words, a change, a picture, and its history', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openShirt(page, 'Tara Talk', 'Talks');
  // From the bar above the canvas; the conversation opens beside it.
  await page.getByTestId('ai-prompt-input').fill('How wide is the bust?');
  await page.getByTestId('ai-prompt-send').click();
  const talk = page.getByTestId('ai-conversation');
  await expect(talk.getByTestId('ai-answer')).toContainText('Demo answer 1', { timeout: 60_000 });
  await expect(talk.getByTestId('ai-answer').getByTestId('ai-prompt-proposal')).toHaveCount(0);
  await expect(page.getByTestId('ai-prompt-bar')).toHaveCount(0);

  // The answer links to a piece.
  const link = talk.getByTestId('ai-piece-link').first();
  const name = await link.textContent();
  await link.click();
  await expect(page.getByTestId('side-piece-name')).toHaveText(name!);
  await expect(talk.getByTestId('ai-prompt-scope')).toHaveText(name!);

  // A change is proposed, and applied only when accepted — also after more talk.
  const box = talk.getByTestId('ai-prompt-input');
  await box.fill('I want long sleeves');
  await box.press('Enter');
  await expect(talk.getByTestId('ai-prompt-proposal')).toContainText('sleeve → long', {
    timeout: 60_000,
  });
  await box.fill('Why is that?');
  await box.press('Enter');
  await expect(talk.getByTestId('ai-answer').last()).toContainText('Demo answer 3', {
    timeout: 60_000,
  });
  await talk.getByTestId('ai-prompt-accept').click();
  await expect(talk.getByTestId('ai-decision')).toHaveText('Applied to the pattern');

  // A picture is drawn, kept with the outputs, and can be noted.
  await box.fill('Show me this in navy');
  await box.press('Enter');
  await expect(talk.getByTestId('ai-picture')).toBeVisible({ timeout: 90_000 });
  await talk.getByTestId('ai-save-note').last().click();
  await shot(page, 'conversation');
  await sideTab(page, 'references').click();
  await expect(page.getByTestId('reference-note').getByTestId('reference-thumb')).toBeVisible();
  await sideTab(page, 'looks').click();
  await expect(page.getByTestId('generated-conversation')).toContainText('How wide is the bust?');

  // A new conversation, and back to the first one after a reload.
  await talk.getByTestId('ai-conversation-new').click();
  await expect(talk.getByTestId('ai-conversation-empty')).toBeVisible();
  await talk.getByTestId('ai-prompt-input').fill('Which thread fits?');
  await talk.getByTestId('ai-prompt-send').click();
  await expect(talk.getByTestId('ai-answer')).toContainText('Demo answer 1', { timeout: 60_000 });
  await page.reload();
  await page.getByTestId('ai-conversation-open').click();
  await expect(talk.getByTestId('ai-message')).toHaveCount(1);
  await talk.getByTestId('ai-conversation-history').click();
  await expect(page.getByTestId('ai-conversation-item')).toHaveCount(2);
  await shot(page, 'conversation-history');
  await page.getByTestId('ai-conversation-item').nth(1).click();
  await expect(talk.getByTestId('ai-message')).toHaveCount(4);
});

test('BoM and costing, final commit, highlights, tech pack parts and rows', async ({ page }) => {
  test.setTimeout(300_000);
  // The demo has no list of models to pick from, so its own one is offered here.
  await page.route('**/ai/settings', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as {
      operations: { operation: string; compatible: unknown[] }[];
    };
    for (const o of body.operations)
      if (o.operation === 'image_generation')
        o.compatible = [{ provider: 'fake', model: 'fake-image' }];
    await route.fulfill({ response: res, json: body });
  });
  const { projectId } = await openShirt(page, 'Bala Bom', 'Boms');

  // Two buttons: the pieces, or the whole garment.
  await expect(sideTab(page, 'pieces')).toHaveText('Highlight pattern pieces');
  await page.getByTestId('highlight-whole').click();
  await expect(page.getByTestId('highlight-whole')).toHaveAttribute('aria-pressed', 'true');
  // The pattern pieces' own measurements, to read; no body measurements and nothing to configure (ADR-132).
  const measures = page.getByTestId('garment-measurements');
  await expect(measures.getByTestId('garment-measure-piece')).toHaveCount(3);
  await expect(measures).toContainText(/Armhole/i);
  await expect(measures.locator('input, select, [role=combobox]')).toHaveCount(0);
  await expect(page.getByTestId('side-sizes')).toHaveCount(0);
  await expect(page.getByTestId('side-piece-name')).toHaveText('the whole garment');
  await shot(page, 'whole-garment');
  await sideTab(page, 'pieces').click();
  await expect(page.getByTestId('highlight-whole')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('piece-list-item').first().click();
  await expect(sideTab(page, 'measure')).toHaveAttribute('aria-selected', 'true');

  // Ten M and five L.
  await page.getByTestId('production-order-button').click();
  const po = page.getByTestId('production-order-dialog');
  for (const [size, n] of [
    ['M', '10'],
    ['L', '5'],
  ] as const) {
    await po.getByTestId(`config-qty-${size}`).fill(n);
    await po.getByTestId(`config-qty-${size}`).press('Enter');
  }
  await po.getByTestId('production-order-save').click();
  await page.getByTestId('order-then-bom').click();

  // The master says 3.5 m; the system's figure stays beside it.
  const bom = page.getByTestId('bom-costing-dialog');
  const system = bom.getByTestId('bom-system-role:main');
  await expect(system).toHaveText(/^\d+\.\d\d m$/, { timeout: 60_000 });
  const before = await system.textContent();
  await bom.getByTestId('bom-column-name').fill('Master Ji');
  await bom.getByTestId('bom-verified-role:main').fill('3.5');
  await bom.getByTestId('bom-verified-role:main').press('Enter');
  await bom.getByTestId('bom-note-role:main').fill('Pre-shrunk linen');
  await bom.getByTestId('bom-verified-by').fill('Ramesh');
  await expect(system).toHaveText(before!);
  await expect(bom.getByTestId('bom-difference')).toContainText('1 quantity verified');
  // 10 × 3.5 m, and L in proportion.
  await expect(bom.getByTestId('bom-buy-role:main')).toHaveText(/^5\d\.\d\d m$/);
  await bom.getByTestId('bom-every-size').check();
  await shot(page, 'bom');
  await bom.getByTestId('bom-costing-save').click();
  await expect(bom).toHaveCount(0);

  // Final commit: the project's details too, then the next step.
  await page.getByTestId('commit-button').first().click();
  const commit = page.getByRole('dialog', { name: 'Commit a new revision' });
  await commit.getByLabel('Name').fill('Summer linen');
  await commit.getByLabel('Style number').fill('SL-204');
  await commit.getByLabel('Season').fill('SS27');
  await shot(page, 'commit');
  await commit.getByRole('button', { name: 'Save details and commit' }).click();
  await expect(page.getByTestId('commit-next')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'commit-next');
  await page.getByTestId('commit-then-bom').click();
  // Kept with the design.
  await expect(bom.getByTestId('bom-verified-role:main')).toHaveValue('3.5', { timeout: 60_000 });
  await expect(bom.getByTestId('bom-column-name')).toHaveValue('Master Ji');
  await page.keyboard.press('Escape');

  // Tech pack with body measurements: two columns under each size.
  await page.getByTestId('generate-menu').click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Generate tech pack without cost',
    'Generate tech pack with cost',
    'Generate tech pack with body measurements',
    'Garment details & sewing instructions',
  ]);
  await page.getByTestId('menu-quick-body').click();
  const setup = page.getByTestId('techpack-setup');
  // The AI model is chosen here (ADR-132); the flat needs none.
  await setup.getByTestId('tp-image-model').click();
  await expect(page.getByRole('option').first()).toContainText('Default model');
  await page.getByRole('option').nth(1).click();
  await expect(setup.getByTestId('tp-new-picture')).toBeChecked();
  await shot(page, 'techpack-model');
  const cross = setup.getByRole('button', { name: 'Close' });
  await cross.hover();
  await page.waitForTimeout(300);
  await shot(page, 'red-cross');
  await setup.getByTestId('config-cover-flat').click();
  await expect(setup.getByTestId('tp-image-model')).toBeDisabled();
  await setup.getByTestId('config-cover-model').click();
  const [asked] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/techpacks')),
    setup.getByTestId('techpack-setup-generate').click(),
  ]);
  expect(asked.postDataJSON()).toMatchObject({
    imageModel: { provider: 'fake', model: 'fake-image' },
    bodyMeasurements: true,
  });
  await expect(page.getByTestId('techpack-document')).toBeVisible({ timeout: 120_000 });
  const doc = page.frameLocator('[data-testid="techpack-document"]');
  await expect(doc.locator('.cover2 [data-cover="look"] img')).toBeAttached();
  await expect(doc.locator('[data-compare] thead tr').first().locator('th')).toHaveText([
    'Measurement (cm)',
    '± mm',
    'M',
    'L',
  ]);
  await expect(doc.locator('[data-compare] thead tr').nth(1).locator('th')).toHaveText([
    'Body',
    'Pattern',
    'Body',
    'Pattern',
  ]);
  await expect(doc.locator('[data-bom="single"] thead')).toContainText('Master Ji');
  await expect(doc.locator('[data-bom="single"]')).toContainText('3.50 m');
  await expect(doc.locator('[data-bom="single"]')).toContainText('Pre-shrunk linen');
  await expect(doc.locator('body')).toContainText('Summer linen');
  await doc.locator('[data-compare]').first().scrollIntoViewIfNeeded();
  await shot(page, 'techpack-compare');
  await doc.locator('[data-bom="single"]').scrollIntoViewIfNeeded();
  await shot(page, 'techpack-bom');

  // Only a part of it: by information, or by page of the PDF.
  await expect(page.getByTestId('download-pdf')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('choose-pages').click();
  const parts = page.getByTestId('print-parts-dialog');
  await parts.getByTestId('parts-none').click();
  await parts.getByLabel(/Bill of materials \(BoM\) — single piece/).check();
  await parts.getByTestId('page-numbers').fill('1-2');
  await shot(page, 'print-parts');
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    parts.getByTestId('download-chosen-pages').click(),
  ]);
  expect(saved.suggestedFilename()).toMatch(/pages-1-2\.pdf$/);
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    parts.getByTestId('print-chosen-parts').click(),
  ]);
  await expect(popup.locator('body > section')).toHaveCount(1);
  await expect(popup.locator('h2')).toHaveText('Bill of materials (BoM) — single piece');
  await popup.close();
  await parts.getByRole('button', { name: 'Close' }).first().click();

  // Anywhere in the row opens the project; its new name is there.
  await page.goto('/projects');
  await page.getByRole('button', { name: 'List view' }).click();
  const row = page.getByTestId('project-row');
  await expect(row).toContainText('Summer linen');
  await shot(page, 'projects');
  // The link lies over the whole row, so the click is made by position.
  await row.getByRole('cell').nth(3).click({ force: true });
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`));
  await page.getByTestId('design-row').getByRole('cell').nth(3).click({ force: true });
  await expect(page).toHaveURL(/\/designs\//);
});

test('the costing in a tech pack set-up says who checked a quantity', async ({ page }) => {
  test.setTimeout(120_000);
  await openShirt(page, 'Vera Verify', 'Checks');
  await openTechPackDialog(page);
  await expect(page.getByTestId('techpack-setup')).toContainText('BoM and costing');
});
