import type { Page, Locator } from '@playwright/test';
import type { KeyMetadata } from '@aws-sdk/client-kms';
import { expect } from '../../support/check';
import { formField, openSelect } from '../../support/form-choices';
import { ui, content, modal, footer, button, detail } from './screen';

export async function choose(scope: Locator, label: string, value: string) {
  const options = await openSelect(formField(scope, label));
  await options.choose(value);
}
export async function confirm(page: Page, title: string) {
  await button(footer(page), title).click();
  await expect(modal(page)).toBeHidden();
}
export function rows(page: Page, name: string) {
  const table = ui.findTable();
  const scope = page.locator(table.toSelector()).filter({ has: page.getByRole('table', { name }) });
  return scope.locator(table.findRows().toSelector().slice(table.toSelector().length).trim());
}
export function section(page: Page, name: string) {
  const title = ui
    .findHeader()
    .findHeadingText()
    .toSelector()
    .replace(/^body /, '');
  const heading = page.locator(title).filter({ hasText: name });
  return page.locator(ui.findContainer().toSelector()).filter({ has: heading });
}
export async function shown(page: Page, m: KeyMetadata, region: string) {
  await expect(page).toHaveURL((url) => url.pathname === detail(m.KeyId!) && url.searchParams.get('region') === region);
  const box = page.locator(ui.findContainer().toSelector()).filter({ has: button(page, 'Edit description') });
  for (const text of [m.KeyId, m.Arn, m.KeyState, m.KeySpec, m.KeyUsage, m.Origin, m.Description]) {
    if (text) await expect(box).toContainText(text);
  }
  const config = section(page, 'Key configuration');
  for (const value of [
    ...(m.SigningAlgorithms ?? []),
    ...(m.EncryptionAlgorithms ?? []),
    m.MultiRegionConfiguration?.MultiRegionKeyType,
    m.CurrentKeyMaterialId,
  ]) {
    if (value) await expect(config).toContainText(value);
  }
  if (!m.CurrentKeyMaterialId) await expect(config).not.toContainText('Current key material ID');
}
export async function files(page: Page, p: { importToken: Buffer; wrappedMaterial: Buffer }) {
  const input = ui
    .findFileUpload()
    .findNativeInput()
    .toSelector()
    .replace(/^body /, '');
  for (const [label, buffer] of [
    ['Import token', p.importToken],
    ['Wrapped key material', p.wrappedMaterial],
  ] as const) {
    await formField(content(page), label)
      .locator(input)
      .setInputFiles({ name: 'input.bin', mimeType: 'application/octet-stream', buffer })
      .catch(() => {
        throw new Error('Could not select the prepared file');
      });
  }
}
