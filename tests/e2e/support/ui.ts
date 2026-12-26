import { randomUUID } from 'node:crypto';

import { totpCode } from '@ai-designer/test-utils';
import { expect, type Page } from '@playwright/test';

import { E2E_PASSWORD } from './accounts.js';

export function uniqueOrgName(prefix = 'E2E Org'): string {
  return `${prefix} ${randomUUID().slice(0, 8)}`;
}

/**
 * Fills the sign-in form (the page must already show it). Specs drive every pattern tool, so “More
 * tools” is switched on (`moreTools` flag, off by default since ADR-129); `defaults` leaves it off.
 */
export async function submitSignIn(
  page: Page,
  email: string,
  password = E2E_PASSWORD,
  { defaults = false } = {},
) {
  if (!defaults) {
    await enableFlags(page, 'moreTools');
    // The page is open already, and what follows may never load another one.
    await page.evaluate(() => localStorage.setItem('aid:flag:moreTools', '1'));
  }
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** A new user without an organization lands on onboarding; create one there. */
export async function createOrganizationInOnboarding(page: Page, name = uniqueOrgName()) {
  await expect(page).toHaveURL(/\/onboarding/);
  await expect(page.getByRole('heading', { name: /^Welcome/ })).toBeVisible();
  await page.getByLabel('Organization name').fill(name);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(
    page.getByRole('button', { name: `Organization: ${name}. Switch organization` }),
  ).toBeVisible();
  return name;
}

/**
 * Turns on two-step verification through Settings → Your security and returns the TOTP secret
 * (read from the "setup key" shown for manual entry). Leaves the page on the security settings.
 */
export async function enrollMfaInUi(page: Page): Promise<{ secret: string; lastCode: string }> {
  await page.goto('/settings/security');
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const dialog = page.getByRole('dialog');
  const secret = ((await dialog.getByTestId('totp-secret').textContent()) ?? '').trim();
  const code = totpCode(secret);
  await dialog.getByLabel('Code from the app').fill(code);
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(dialog.getByTestId('recovery-codes')).toBeVisible();
  await dialog.getByRole('button', { name: 'I’ve saved them' }).click();
  await expect(page.getByRole('heading', { name: 'Two-step verification is on' })).toBeVisible();
  return { secret, lastCode: code };
}

/** Turns on feature flags that are off by default (apps/web/src/lib/flags.ts) for this page. */
export async function enableFlags(page: Page, ...names: string[]): Promise<void> {
  await page.addInitScript((list: string[]) => {
    for (const n of list) localStorage.setItem(`aid:flag:${n}`, '1');
  }, names);
}

/** Generate → tech pack with cost (ADR-126): the one set-up screen, filled in. Returns the dialog. */
export async function openTechPackDialog(page: Page) {
  await page.getByTestId('generate-menu').click();
  await page.getByTestId('menu-quick-techpack').click();
  const dialog = page.getByTestId('techpack-setup');
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Everything on the canvas in view (the 0 key; the strip has no zoom buttons, ADR-127). */
export async function zoomFit(page: Page): Promise<void> {
  await page.getByTestId('pattern-cad').focus();
  await page.keyboard.press('0');
}

/** A tab of the pattern editor's sidebar (ADR-129): it is about the picked piece, else the garment. */
export const sideTab = (page: Page, id: string) => page.getByTestId(`tab-${id}`);

/** Lets go of the picked piece, so the sidebar is about the whole garment. */
export async function wholeGarment(page: Page): Promise<void> {
  const clear = page.getByTestId('side-whole-garment');
  if (await clear.count()) await clear.click();
}

/** Opens a tool group of the pattern editor: in the bar, or under “More tools” (S1). */
export async function openCategory(page: Page, id: string): Promise<void> {
  const direct = page.locator(`[role="tab"][data-testid="category-${id}"]`);
  if (await direct.count()) {
    await direct.click();
    return;
  }
  await page.getByTestId('more-tools').click();
  await page.locator(`[role="menuitem"][data-testid="category-${id}"]`).click();
}

/**
 * V7 (ADR-120): sizes and garment options live in Global configuration (collapsed sections);
 * they are about the garment whatever is picked.
 */
export async function openConfigSection(page: Page, section: 'size' | 'style'): Promise<void> {
  await sideTab(page, 'configuration').click();
  const box = page.getByTestId(`config-${section}`);
  if ((await box.getAttribute('open')) === null) await box.locator('summary').click();
}

/** The last change is named on the Undo button (the log at the bottom is gone, 2026-12-22). */
export const expectLastChange = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Undo', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toContainText(label);
  await page.mouse.move(5, 5);
};
