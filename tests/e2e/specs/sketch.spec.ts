import { expect, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn, zoomFit, sideTab } from '../support/ui.js';

/**
 * Sketch & AI (ADR-082): pencil marks on the pattern with a tip size, point-to-point lines, an
 * area removed right away, a note in plain words, then "Apply changes with AI" (offline demo AI):
 * the proposal is previewed and accepted, and the marks it used go away; undo brings both back.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

async function newSkirt(page: Page) {
  const email = await createVerifiedAccount(undefined, 'Sky Sketch');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Sketch');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page.getByTestId('start-library').click();
  await page.getByTestId('library-from-standard').click();
  const start = page.getByTestId('block-start');
  await start.getByTestId('block-shirt').click();
  await start.getByTestId('block-skirt').click();
  await start.getByTestId('block-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
}

test('sketch on the pattern and apply the changes with AI (ADR-082)', async ({ page }) => {
  test.setTimeout(180_000);
  await newSkirt(page);
  const canvas = page.getByTestId('pattern-canvas');
  await zoomFit(page);
  // The garment flat is off by default (owner request R8): the canvas is wide.
  await expect(page.getByTestId('flat-panel')).toHaveCount(0);
  await expect(page.getByTestId('flat-toggle')).toHaveCount(0);
  const front = async () =>
    (await canvas
      .locator('[data-piece-name="Front"] [data-testid="cut-line"]')
      .first()
      .boundingBox())!;

  // Zoom in on the front (the wheel zooms around the pointer).
  {
    const bb = await front();
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
  }

  // The Sketch & AI tools; choosing them opens the Sketch tab.
  await page.getByTestId('category-sketch').click();
  for (const t of [
    'sketch',
    'sketch-lines',
    'sketch-curve',
    'sketch-area',
    'sketch-text',
    'sketch-erase',
  ])
    await expect(page.getByTestId(`tool-${t}`)).toBeVisible();
  const panel = page.getByTestId('sketch-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('sketch-options')).toBeVisible();

  // Pencil with a thick tip: a line across the front, hem to side.
  await page.getByTestId('sketch-tip').fill('4');
  let b = await front();
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.98);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++)
    await page.mouse.move(
      b.x + b.width * (0.2 + 0.85 * (i / 16)),
      b.y + b.height * (0.98 - 0.3 * Math.sin((i / 16) * Math.PI)),
    );
  await page.mouse.up();
  const marks = canvas.getByTestId('sketch-mark');
  await expect(marks).toHaveCount(1);
  await expect(panel.getByTestId('sketch-mark-row')).toHaveCount(1);
  await expect(panel.getByTestId('sketch-mark-row').first()).toContainText('Pencil line · Front');

  // A note in plain words.
  await page.getByTestId('tool-sketch-text').click();
  b = await front();
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
  await page.getByTestId('sketch-note-input').fill('make the hem curve softer');
  await page.getByTestId('sketch-note-save').click();
  await expect(marks).toHaveCount(2);
  await expect(canvas.locator('[data-kind="text"]')).toContainText('make the hem curve softer');

  // Point to point, then erase it.
  await page.getByTestId('tool-sketch-lines').click();
  b = await front();
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.3);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.35);
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.4);
  await expect(canvas.getByTestId('sketch-length')).toContainText('total');
  await page.mouse.dblclick(b.x + b.width * 0.6, b.y + b.height * 0.4);
  await expect(marks).toHaveCount(3);
  await page.getByTestId('tool-sketch-erase').click();
  b = await front();
  await page.mouse.click(b.x + b.width * 0.4, b.y + b.height * 0.325);
  await expect(marks).toHaveCount(2);

  // An area across the corner of the hem and the side seam, removed right away (no AI).
  await page.getByTestId('tool-sketch-area').click();
  b = await front();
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
  await expect(card).toBeVisible();
  await card.getByTestId('draw-suggestion').filter({ hasText: 'Remove it now' }).click();
  await expect(card).toHaveCount(0);
  await expect(marks).toHaveCount(2);
  // The front lost its corner: the side seams no longer match, and the editor says so.
  await page.getByRole('tab', { name: /^Messages/ }).click();
  await expect(page.getByTestId('seam-nudge')).toContainText('side seams no longer fit');
  await page.getByTestId('nudge-dismiss').click();
  await expect(page.getByTestId('seam-nudge')).toHaveCount(0);

  // Words on the pencil line, then Apply changes with AI (offline demo AI).
  await sideTab(page, 'sketch').click();
  await panel.getByTestId('sketch-mark-text').first().fill('new hem line here');
  // ADR-088: a slow run shows its progress and what was sent, and Stop ends it.
  await panel.getByTestId('sketch-note-all').click();
  await panel.getByTestId('sketch-note-all').fill('slow please [fake:slow]');
  await panel.getByTestId('sketch-apply-ai').click();
  const proposal = panel.getByTestId('sketch-proposal');
  const run = proposal.getByTestId('ai-run');
  await expect(run.getByTestId('ai-run-step')).toHaveText('step 3 of 4', { timeout: 30_000 });
  await expect(run.getByTestId('ai-run-call')).toContainText('fake');
  // Live job events (SSE, ADR-089) reach the editor through the web server.
  await expect(run).toHaveAttribute('data-live', 'true', { timeout: 15_000 });
  await run.getByTestId('ai-calls').locator('summary').first().click();
  await run.getByTestId('ai-call').first().locator('summary').click();
  await expect(run.getByTestId('ai-call-prompt')).toContainText('slow please');
  await expect(run.getByTestId('ai-call-images').locator('img')).toHaveCount(1);
  await run.getByTestId('ai-run-stop').click();
  await expect(proposal).toHaveAttribute('data-status', 'cancelled', { timeout: 15_000 });
  await expect(proposal).toContainText('Stopped');
  // ADR-090: Try again runs the same marks and words once more (a person decides, never by itself).
  await proposal.getByTestId('sketch-retry').click();
  await expect(proposal).toHaveAttribute('data-status', /queued|running/, { timeout: 15_000 });
  await expect(proposal.getByTestId('ai-run-step')).toHaveText('step 3 of 4', { timeout: 30_000 });
  await proposal.getByTestId('ai-run-stop').click();
  await expect(proposal).toHaveAttribute('data-status', 'cancelled', { timeout: 15_000 });
  await proposal.getByTestId('sketch-dismiss').click();
  await expect(panel.getByTestId('sketch-proposal')).toHaveCount(0);

  await panel.getByTestId('sketch-note-all').fill('keep the side seam length');
  await panel.getByTestId('sketch-apply-ai').click();
  await expect(proposal).toHaveAttribute('data-status', 'succeeded', { timeout: 60_000 });
  // What was sent stays visible next to the proposal.
  await proposal.getByTestId('ai-calls').locator('summary').first().click();
  await proposal.getByTestId('ai-call').first().locator('summary').click();
  await expect(proposal.getByTestId('ai-call-prompt')).toContainText('keep the side seam length');
  await expect(proposal.getByTestId('sketch-proposal-pieces')).toContainText('Front');
  await expect(canvas.getByTestId('sketch-preview')).toHaveCount(1);
  await proposal.getByTestId('sketch-preview-toggle').click();
  await expect(canvas.getByTestId('sketch-preview')).toHaveCount(0);
  await proposal.getByTestId('sketch-accept').click();
  // The result is a note in the Messages panel (R3), not a pop-up.
  await page.getByRole('tab', { name: /^Messages/ }).click();
  const applied = page
    .getByTestId('editor-message')
    .filter({ hasText: 'Sketch changes applied (AI): Front' });
  await expect(applied).toHaveAttribute('data-state', 'open', { timeout: 15_000 });
  // The marks the AI used are gone; the proposal is closed.
  await expect(marks).toHaveCount(0);
  await expect(panel.getByTestId('sketch-proposal')).toHaveCount(0);
  // One undo step brings the old front and the marks back.
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect(marks).toHaveCount(2);
  // Undo withdraws the note: gone from Open, kept under All as undone.
  await expect(applied).toHaveCount(0);
  await page.getByTestId('messages-show-all').click();
  await expect(applied).toHaveAttribute('data-state', 'withdrawn');
  // Drawing and erasing before a save cancel out quietly (no "not saved" message).
  await expect(page.getByText('the server did not see a change')).toHaveCount(0);

  // Settings → AI activity lists both runs (stopped and done), live, with their calls.
  await page.goto('/settings/ai-activity');
  await expect(page.getByTestId('jobs-live')).toHaveText('Live', { timeout: 15_000 });
  const rows = page.getByTestId('job-row');
  await expect(rows.filter({ hasText: 'Sketch changes' }).first()).toBeVisible();
  await expect(
    page.locator('[data-testid="job-row"][data-status="cancelled"]').first(),
  ).toBeVisible();
  const done = page.locator('[data-testid="job-row"][data-status="succeeded"]').first();
  await done.getByTestId('job-toggle').click();
  await expect(done.getByTestId('ai-calls')).toBeVisible();
});
