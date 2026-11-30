import { test, expect } from './support';
import { fixture, POLICY } from './services/secretsmanager/fixture';
import {
  button,
  detail,
  modal,
  openSection,
  submit,
  textbox,
  ui,
} from './services/secretsmanager/screen';

test('studio.secretsmanager-policy-save', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  await f.seed();
  await detail(page, f.name);
  const section = await openSection(page, 'Resource policy');
  await expect(section.getByText('This secret has no resource policy.', { exact: true })).toBeVisible();
  await button(section, 'Edit resource policy').click();
  await textbox(modal(page), 'Policy document').fill(POLICY);
  const [validation] = await Promise.all([
    page.waitForResponse((r) => r.request().headers()['x-amz-target']?.endsWith('.ValidateResourcePolicy') === true),
    button(modal(page), 'Validate policy').click(),
  ]);
  expect(validation.ok()).toBe(true);
  expect(validation.request().postDataJSON()).toMatchObject({ SecretId: f.name, ResourcePolicy: POLICY });
  expect(await validation.json()).toMatchObject({ PolicyValidationPassed: true });
  await expect(modal(page)).toContainText('Policy validation passed.');
  await submit(page, 'Save policy');
  const { ResourcePolicy } = await f.client.getResourcePolicy({ SecretId: f.name });
  expect(JSON.parse(ResourcePolicy!)).toEqual(JSON.parse(POLICY));
  const content = section.locator(
    ui
      .findExpandableSection()
      .findContent()
      .toSelector()
      .replace(/^body [^ ]+ /, ''),
  );
  await expect
    .poll(async () => {
      const text = (await content.innerText()).trim();
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    })
    .toEqual(JSON.parse(ResourcePolicy!));
});
