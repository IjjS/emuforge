import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page, Locator } from '@playwright/test';
import { startStack, expect } from '../../support';
import type { Ctx } from '../../support/check';
import { ACTION } from '../../support/frame';
import { button, expectPolicyShown, expectRows, READ_BOUND_MS, sectionOf, tableOf, TABLE } from './ecr';
import { registry, basic, blob, scope } from './registry-fixtures';

const ui = createWrapper();
export function headerLink(page: Page, name: string) {
  return page.locator(ui.findHeader().findActions().toSelector()).getByRole('link', { name, exact: true });
}
export const settings = '/aws/ecr/registry-settings';
export const title = 'Pull time update exclusions';
export const next = ui
  .findPagination()
  .findNextPageButton()
  .toSelector()
  .replace(/^body /, '');
export const policySection = (page: Page) => sectionOf(page.getByRole('main'), 'Registry policy');
export const exclusionTable = (page: Page) => tableOf(page.getByRole('main'), title);

export async function setup(ctx: Ctx) {
  return registry(ctx, (await startStack(ctx, { ownEmulator: true })).emulatorPort);
}
type Given = Awaited<ReturnType<typeof setup>>;

export async function listed(page: Page, arns: string[]) {
  await expectRows(
    exclusionTable(page),
    arns.map((arn) => ({ 'Principal ARN': arn })),
    'ordered exclusions',
  );
}

export async function documentShown(page: Page, text: string) {
  await expectPolicyShown(policySection(page), (shown) => shown === text, 'verbatim registry policy');
}

async function replication(page: Page, g: Given) {
  const direct = await g.ecr.describeRegistry({});
  const rules = direct.replicationConfiguration!.rules!;
  const section = sectionOf(page.getByRole('main'), 'Replication');
  await expect(section).toContainText('Registry ID ' + direct.registryId, { useInnerText: true });
  await expect(section.getByRole('region')).toHaveCount(rules.length);
  for (const [i, rule] of rules.entries()) {
    const group = section.getByRole('region', { name: 'Rule ' + (i + 1), exact: true });
    await expectRows(
      group.locator(TABLE),
      rule.destinations!.map((d) => ({ Region: d.region!, 'Registry ID': d.registryId! })),
      'ordered destinations',
    );
    if (rule.repositoryFilters)
      await expect(group.getByRole('listitem')).toHaveText(rule.repositoryFilters.map((f) => f.filter!));
    else await expect(group).toContainText('No repository filters');
  }
}

// Compare all visible content in order, retaining repeated rules and filters.
async function content(section: Locator, parts: string[]) {
  const wrapper = ui.findContainer();
  const body = section.locator(wrapper.findContent().toSelector().slice(wrapper.toSelector().length).trim());
  await expect
    .poll(async () => (await body.innerText()).replace(/\s+/g, ' ').trim(), { timeout: READ_BOUND_MS })
    .toBe(parts.join(' '));
}
function filters(values?: { filter?: string | undefined; filterType?: string | undefined }[]) {
  return values?.length
    ? ['Repository filters', ...values.map((f) => f.filter + ' (' + f.filterType + ')')]
    : ['No repository filters'];
}
export async function inspect(page: Page, g: Given) {
  const main = page.getByRole('main');
  const policy = await g.ecr.getRegistryPolicy({});
  await documentShown(page, policy.policyText!);
  await expect(policySection(page)).toContainText('Registry ID ' + policy.registryId, { useInnerText: true });
  await replication(page, g);
  const scan = await g.ecr.getRegistryScanningConfiguration({});
  const configuration = scan.scanningConfiguration!;
  await content(sectionOf(main, 'Registry scanning'), [
    'Registry ID',
    scan.registryId!,
    'Scan type',
    configuration.scanType!,
    ...configuration.rules!.flatMap((r, i) => [
      'Rule ' + (i + 1),
      'Scan frequency',
      r.scanFrequency!,
      ...filters(r.repositoryFilters),
    ]),
  ]);
  const sign = await g.ecr.getSigningConfiguration({});
  await content(sectionOf(main, 'Signing configuration'), [
    'Registry ID',
    sign.registryId!,
    ...sign.signingConfiguration!.rules!.flatMap((r, i) => [
      'Rule ' + (i + 1),
      'Signing profile ARN',
      r.signingProfileArn!,
      ...filters(r.repositoryFilters),
    ]),
  ]);
  const account = sectionOf(main, 'Account settings');
  const names = { [basic]: 'Basic scan version', [scope]: 'Registry policy scope', [blob]: 'Blob mounting' };
  for (const row of await g.accounts()) {
    const group = account.getByRole('region', { name: names[row.name as keyof typeof names], exact: true });
    await expect(group).toContainText(row.value!, { useInnerText: true });
    if (row.name === scope) await expect(button(group, 'Change to V2')).toHaveCount(row.value === 'V1' ? 1 : 0);
  }
  await g.replicate([{ destinations: [{ region: 'eu-west-1', registryId: g.registryId }] }]);
  await button(main, 'Refresh replication').click(ACTION);
  await replication(page, g);
}
