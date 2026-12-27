import type { DomainValidationSummary } from '@aws-sdk/client-acm';
import { expect, startStack, test } from './support';
import { modalDialog } from './support/service-screens';
import { openSelect, formField } from './support/form-choices';
import { given, pem } from './services/acm/direct';
import {
  button,
  flash,
  id,
  input,
  inspect,
  item,
  list,
  main,
  ownDomain,
  receipt,
  table,
  tag,
  ui,
} from './services/acm/screen';

test('studio.acm-list-certificates', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    name = g.domain();
  const imports = [await g.imported(name), await g.imported(name)];
  const CertificateArn = await g.request(g.domain(), { ValidationMethod: 'DNS' });
  await page.goto(list);
  for (const arn of imports) await expect((await item(page, arn)).row).toContainText(name);
  // The list can omit a DNS record already present in DescribeCertificate.
  const [response] = await Promise.all([
    page.waitForResponse((answer) => {
      const request = answer.request();
      return (
        request.headers()['x-amz-target'] === 'CertificateManager.ListCertificateDomainValidations' &&
        request.postDataJSON().CertificateArn === CertificateArn
      );
    }),
    inspect(page, CertificateArn),
  ]);
  expect(response.ok()).toBe(true);
  const { DomainValidationSummaryList: domains }: { DomainValidationSummaryList: DomainValidationSummary[] } =
    await response.json();
  expect(domains).toHaveLength(1);
  const { DomainName, RequestedValidationConfiguration: requested, ActiveValidationConfiguration: active } = domains[0]!;
  const v = (await g.detail(CertificateArn)).DomainValidationOptions![0]!;
  expect(DomainName).toBe(v.DomainName);
  expect(requested).toBeDefined();
  const configurations = [{ label: 'Requested', configuration: requested! }];
  if (active) configurations.unshift({ label: 'Active', configuration: active });
  const rows = page.getByRole('table', { name: 'Domain validations' }).getByRole('row').filter({
    has: page.getByRole('rowheader'),
  });
  await expect(rows).toHaveCount(configurations.length);
  for (const [index, { label, configuration }] of configurations.entries()) {
    const row = rows.nth(index);
    await expect(row.getByRole('rowheader')).toHaveText(v.DomainName!);
    const cells = row.getByRole('cell');
    await expect(cells.nth(0)).toHaveText('Configuration' + label);
    expect(configuration.ValidationMethod).toBe('DNS');
    await expect(cells.nth(2)).toHaveAccessibleName('DNS');
    const record = configuration.ValidationChallenge?.DnsValidationChallenge?.ResourceRecord;
    if (record) {
      expect(record).toEqual(v.ResourceRecord);
      await expect(cells.nth(3)).toHaveText(
        'Record name' + record.Name + 'Record type' + record.Type + 'Record value' + record.Value,
      );
    } else {
      await expect(cells.nth(3)).toHaveText('Validation details-');
    }
  }
  await g.acm.addTagsToCertificate({ CertificateArn, Tags: [{ Key: 'team', Value: g.name() }] });
  const changed = (await g.certTags(CertificateArn))[0]!;
  await button(page, 'Refresh').click();
  await tag(page, changed.Key!, changed.Value!);
});
test('studio.acm-request-certificate', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    name = g.domain(),
    other = g.domain();
  await page.goto(list);
  await main(page).getByRole('link', { name: 'Request certificate' }).click();
  await input(page, 'Domain name').first().fill(name);
  await button(page, 'Add name').click();
  await input(page, 'Additional name 1').fill(other);
  await (await openSelect(formField(main(page), 'Validation method - optional'))).choose('DNS');
  ownDomain(g, name);
  await button(page, 'Request certificate').click();
  const d = await receipt(page, g, name);
  expect(d.DomainName).toBe(name);
  expect(d.SubjectAlternativeNames).toEqual(expect.arrayContaining([name, other]));
  for (const domain of [name, other]) {
    await expect(main(page)).toContainText(domain);
    expect(d.DomainValidationOptions?.find((v) => v.DomainName === domain)?.ValidationMethod).toBe('DNS');
  }
});
test('studio.acm-import-certificate', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    name = g.domain(),
    pair = pem(name);
  await page.goto(list);
  await main(page).getByRole('link', { name: 'Import certificate' }).click();
  await input(page, 'Certificate body').fill(pair.certificate);
  try {
    await input(page, 'Private key').fill(pair.privateKey);
  } catch {
    throw Error('Could not enter private key');
  }
  ownDomain(g, name);
  await button(page, 'Import certificate').click();
  const d = await receipt(page, g, name);
  expect(d.ImportedAt).toBeTruthy();
  expect(d.DomainName).toBe(name);
  const body = await g.acm.getCertificate({ CertificateArn: d.CertificateArn });
  expect(body.Certificate?.trim()).toBe(pair.certificate.trim());
  await button(page, 'View certificate').click();
  await expect(input(page, 'Certificate body')).toHaveValue(body.Certificate!);
});
test('studio.acm-change-certificate', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    arn = await g.imported(),
    value = g.name();
  await page.goto(list);
  await inspect(page, arn);
  await tag(page, 'team', 'first');
  await button(page, 'Edit tags').click();
  const dialog = modalDialog(page);
  await dialog.getByRole('textbox', { name: 'Value of team' }).fill(value);
  await dialog.getByRole('button', { name: 'Save tags' }).click();
  await expect(dialog).toBeHidden();
  await tag(page, 'team', value);
  expect(await g.certTags(arn)).toContainEqual({ Key: 'team', Value: value });
});
test('studio.acm-delete-certificate', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    arn = await g.imported(),
    other = await g.imported();
  await page.goto(list);
  await inspect(page, arn);
  await button(page, 'Actions').click();
  await page.locator(ui.findButtonDropdown().findItemById('delete').toSelector()).click();
  const dialog = modalDialog(page);
  await expect(dialog).toContainText(arn);
  await dialog.getByRole('textbox', { name: 'To confirm' }).fill('delete');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(flash(page)).toContainText(arn);
  await expect(flash(page)).toContainText('deleted');
  await item(page, other);
  await expect(table(page).getByRole('link', { name: id(arn) })).toHaveCount(0);
  await expect(g.detail(arn)).rejects.toMatchObject({ $metadata: { httpStatusCode: expect.any(Number) } });
  expect((await g.detail(other)).CertificateArn).toBe(other);
  expect((await g.inventory()).some((r) => r.CertificateArn === arn)).toBe(false);
});
