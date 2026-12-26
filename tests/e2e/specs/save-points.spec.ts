import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  submitSignIn,
  zoomFit,
  openCategory,
} from '../support/ui.js';

/**
 * Save points (owner request R2, ADR-094): Ctrl+S makes a save point; after a reload undo still
 * steps back; restoring a save point is one undoable step and keeps the state before as an
 * automatic save point, which can itself be restored.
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

test('save points: Ctrl+S, undo after a reload, restore and undo the restore (ADR-094)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Sav Points');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Saves');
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
  await page.getByLabel('Design name').fill('Save points test');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  const canvas = page.getByTestId('pattern-canvas');
  const notes = canvas.locator('[data-piece-name="Back"] [data-testid="text-mark"]');
  const saved = () =>
    expect(page.locator('[data-save-status]').first()).toHaveAttribute('data-save-status', 'saved');
  const addNote = async (text: string, fy: number) => {
    await zoomFit(page);
    await openCategory(page, 'details');
    await page.getByTestId('tool-note').click();
    const b = (await canvas
      .locator('[data-piece-name="Back"] [data-testid="cut-line"]')
      .first()
      .boundingBox())!;
    await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * fy);
    const card = page.getByTestId('mark-suggestions');
    await card.getByTestId('note-text').fill(text);
    await card.getByTestId('note-add').click();
    await expect(notes.filter({ hasText: text })).toHaveCount(1);
    await page.keyboard.press('Escape');
  };

  // A first note, then Ctrl+S: a save point named after the time and the change.
  await addNote('Fully lined', 0.4);
  await saved();
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+s');
  await page.getByTestId('history-button').click();
  // Automatic save points off here (a reload could make an "on leaving" one); the one made
  // before a restore is the server's and stays.
  await page.getByTestId('save-points-auto').uncheck();
  const points = page.getByTestId('save-point');
  await expect(points).toHaveCount(1);
  await expect(points.first()).toHaveAttribute('data-auto', 'false');
  await expect(points.first().getByTestId('save-point-name-text')).toContainText(' — ');
  await page.keyboard.press('Escape');

  // More work, then a reload: undo still steps back (history rebuilt from the server).
  await addNote('Topstitch hem', 0.7);
  await saved();
  await page.reload();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await expect(notes).toHaveCount(2);
  await page.getByRole('tab', { name: /^Messages/ }).click();
  await expect(page.getByTestId('messages-panel')).toContainText('History restored after reload');
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect(notes).toHaveCount(1);
  await page.keyboard.press('Control+Shift+z');
  await expect(notes).toHaveCount(2);
  await saved();

  // Compare, then restore the save point: back to one note, as one undoable step.
  await page.getByTestId('history-button').click();
  const first = page.locator('[data-testid="save-point"][data-auto="false"]');
  await first.getByTestId('save-point-compare').click();
  await expect(first.getByTestId('save-point-diff')).toContainText(/Marks: (\d+) then, \d+ now/);
  await first.getByTestId('save-point-restore').click();
  await expect(notes).toHaveCount(1);
  await expect(notes).toHaveText('Fully lined');
  // The state before the restore was kept as an automatic save point.
  const before = page.locator('[data-testid="save-point"][data-auto="true"]');
  await expect(before).toHaveCount(1);
  await expect(before).toContainText('before restoring');

  // Undo the restore → two notes; redo → one; restoring the automatic one brings both back too.
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('Control+z');
  await expect(notes).toHaveCount(2);
  await page.keyboard.press('Control+Shift+z');
  await expect(notes).toHaveCount(1);
  await saved();
  await before.getByTestId('save-point-restore').click();
  await expect(notes).toHaveCount(2);

  // Rename and delete.
  await first.getByTestId('save-point-rename').click();
  await first.getByTestId('save-point-rename-input').fill('One note');
  await first.getByTestId('save-point-rename-input').press('Enter');
  await expect(first.getByTestId('save-point-name-text')).toHaveText('One note');
  await first.getByTestId('save-point-delete').click();
  await expect(page.locator('[data-testid="save-point"][data-auto="false"]')).toHaveCount(0);
});
