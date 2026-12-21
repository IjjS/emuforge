// Request checks of the changes S4 makes to a repository (issue 74, test-criteria/ecr.md, "Request checks"):
// `update-api.ts`, the tag mutability with and without its exclusion filters, scan on push, and the resource tags
// put and removed by the ARN `readRepository` gave. Each ends with what the emulator reports for the repository,
// asked directly (`services/ecr/ecr-direct.ts`).

import { expect, test } from './support/request-check';
import type { StudioCode } from './support/request-check';
import { filtersOf, tagLines } from './services/ecr/ecr-direct';
import { given, repositoriesApi, updateApi } from './services/ecr/ecr-requests';

const wildcards = (...filters: string[]) => filters.map((filter) => ({ filterType: 'WILDCARD' as const, filter }));

/** The ARN `readRepository` gives for a repository, as S4 has it. */
async function arnRead(studio: StudioCode, name: string): Promise<string> {
  const read = await (await repositoriesApi(studio)).readRepository(studio.endpoint, name, studio.signal);
  expect(read.kind, `${name} is found`).toBe('found');
  const arn = read.kind === 'found' ? read.repository.repositoryArn : undefined;
  expect(arn, `the read gives the ARN of ${name}`).toBeTruthy();
  return arn!;
}

test('studio.ecr-request-put-tag-mutability', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await updateApi(studio);
  const name = `${g.prefix}-pm`;
  await g.make(name, {
    imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: wildcards('dev-*'),
  });

  expect(await api.putTagMutability(studio.endpoint, name, 'MUTABLE', [], studio.signal), 'it resolves').toBeUndefined();
  const direct = await g.repository(name);
  expect([direct.imageTagMutability, filtersOf(direct)], 'the emulator reports MUTABLE and no filter').toEqual([
    'MUTABLE',
    [],
  ]);
});

test('studio.ecr-request-put-tag-mutability-with-filters', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await updateApi(studio);
  const name = `${g.prefix}-pf`;
  await g.make(name, { imageTagMutability: 'MUTABLE' });

  expect(
    await api.putTagMutability(studio.endpoint, name, 'MUTABLE_WITH_EXCLUSION', ['rel-*', 'v1'], studio.signal),
    'it resolves',
  ).toBeUndefined();
  const direct = await g.repository(name);
  expect([direct.imageTagMutability, filtersOf(direct)], 'the value and the two filters in order').toEqual([
    'MUTABLE_WITH_EXCLUSION',
    ['rel-*', 'v1'],
  ]);
});

test('studio.ecr-request-put-tag-mutability-with-exclusions-and-no-filter', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await updateApi(studio);
  const name = `${g.prefix}-px`;
  await g.make(name, {
    imageTagMutability: 'MUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: wildcards('rel-*'),
  });
  const before = await g.repository(name);
  expect([before.imageTagMutability, before.imageTagMutabilityExclusionFilters]).toEqual([
    'MUTABLE_WITH_EXCLUSION',
    wildcards('rel-*'),
  ]);
  const refused = await g.refusal('direct PutImageTagMutability without filters', () =>
    g.ecr.putImageTagMutability({ repositoryName: name, imageTagMutability: 'MUTABLE_WITH_EXCLUSION' }),
  );
  await expect(
    api.putTagMutability(studio.endpoint, name, 'MUTABLE_WITH_EXCLUSION', [], studio.signal),
  ).rejects.toMatchObject({ failure: { code: refused.name, message: refused.message } });
  const direct = await g.repository(name);
  expect([direct.imageTagMutability, direct.imageTagMutabilityExclusionFilters], 'mode and wildcard unchanged').toEqual([
    before.imageTagMutability,
    before.imageTagMutabilityExclusionFilters,
  ]);
});

test('studio.ecr-request-put-scan-on-push', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await updateApi(studio);
  const name = `${g.prefix}-ps`;
  await g.make(name, { imageScanningConfiguration: { scanOnPush: false } });
  const reported = async () => (await g.repository(name)).imageScanningConfiguration?.scanOnPush;

  expect(await api.putScanOnPush(studio.endpoint, name, true, studio.signal), 'on: it resolves').toBeUndefined();
  expect(await reported(), 'the emulator reports scanOnPush true').toBe(true);

  expect(await api.putScanOnPush(studio.endpoint, name, false, studio.signal), 'off: it resolves').toBeUndefined();
  expect(await reported(), 'the emulator reports scanOnPush false').toBe(false);
});

test('studio.ecr-request-tag-repository', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await updateApi(studio);
  const name = `${g.prefix}-tr`;
  await g.make(name, { tags: [{ Key: 'change', Value: 'old' }] });
  const arn = await arnRead(studio, name);

  expect(
    await api.tagRepository(
      studio.endpoint,
      arn,
      [
        { key: 'change', value: 'new' },
        { key: 'added', value: 'y' },
      ],
      studio.signal,
    ),
    'it resolves',
  ).toBeUndefined();
  expect(tagLines(await g.tags(arn)), 'the emulator reports exactly the two tags').toEqual(['added=y', 'change=new']);
});

test('studio.ecr-request-untag-repository', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await updateApi(studio);
  const name = `${g.prefix}-ur`;
  await g.make(name, {
    tags: [
      { Key: 'keep', Value: '1' },
      { Key: 'drop', Value: 'x' },
      { Key: '', Value: 'e' },
    ],
  });
  const arn = await arnRead(studio, name);
  expect(tagLines(await g.tags(arn)), 'the repository has the three tags').toEqual(['=e', 'drop=x', 'keep=1']);

  expect(await api.untagRepository(studio.endpoint, arn, ['drop', ''], studio.signal), 'it resolves').toBeUndefined();
  expect(tagLines(await g.tags(arn)), 'the emulator reports exactly keep = 1').toEqual(['keep=1']);
});
