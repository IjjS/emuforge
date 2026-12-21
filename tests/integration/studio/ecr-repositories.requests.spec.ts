// Request checks of ECR's repositories (issue 74, test-criteria/ecr.md, "Request checks"): `repositories-api.ts`
// (the list and its pages, the read of one and its reading of a repository not held, the tags, the delete) and
// `create-api.ts` with what S2 sends for a form (`repository-form.ts`).
//
// The run's emulator is shared and lists every repository in the order they were made, so a check asserts of the
// repositories it made and of the direct answer, never of how many the emulator holds. Every value of the
// emulator's a line compares is read from it in the run (`services/ecr/ecr-direct.ts`).

import { expect, test } from './support/request-check';
import { filtersOf, tagLines } from './services/ecr/ecr-direct';
import { createApi, formModule, given, pagesOf, repositoriesApi, time } from './services/ecr/ecr-requests';

test('studio.ecr-request-list-repositories', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await repositoriesApi(studio);
  const name = `${g.prefix}-rl`;
  await g.make(name, {
    imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: [{ filterType: 'WILDCARD', filter: 'rc-*' }],
  });

  const named = (page: { items: { repositoryName?: string }[] }) => page.items.some((row) => row.repositoryName === name);
  const pages = await pagesOf((token) => api.listRepositories(studio.endpoint, token, studio.signal), named);
  for (const page of pages) expect(page.items.length, 'no page holds more than 25 rows').toBeLessThanOrEqual(25);
  const rows = pages.flatMap((page) => page.items).filter((row) => row.repositoryName === name);
  expect(rows.length, `the pages hold one row of ${name}`).toBe(1);

  const row = rows[0]!;
  const direct = await g.repository(name);
  expect({
    uri: row.repositoryUri,
    arn: row.repositoryArn,
    registry: row.registryId,
    created: time(row.createdAt),
    mutability: row.imageTagMutability,
    filters: filtersOf(row),
    scanOnPush: row.imageScanningConfiguration?.scanOnPush,
    encryption: row.encryptionConfiguration?.encryptionType,
  }).toEqual({
    uri: direct.repositoryUri,
    arn: direct.repositoryArn,
    registry: direct.registryId,
    created: time(direct.createdAt),
    mutability: direct.imageTagMutability,
    filters: filtersOf(direct),
    scanOnPush: direct.imageScanningConfiguration?.scanOnPush,
    encryption: direct.encryptionConfiguration?.encryptionType,
  });
  expect(row.createdAt, 'the creation time is a date').toBeInstanceOf(Date);
  expect([row.imageTagMutability, filtersOf(row)], 'the tag mutability and the filter given').toEqual([
    'IMMUTABLE_WITH_EXCLUSION',
    ['rc-*'],
  ]);
});

test('studio.ecr-request-list-repositories-next-page', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await repositoriesApi(studio);
  const made: string[] = [];
  for (let n = 0; n < 26; n++) {
    const name = `${g.prefix}-pg-${String(n).padStart(2, '0')}`;
    await g.make(name);
    made.push(name);
  }

  const pages = await pagesOf((token) => api.listRepositories(studio.endpoint, token, studio.signal));
  expect(pages.length, 'the first page gives a token').toBeGreaterThan(1);
  for (const page of pages.slice(0, -1)) expect(page.next, 'every page but the last gives a token').toBeTruthy();
  expect(pages.at(-1)!.next, 'the last page gives none').toBeUndefined();
  for (const name of made) {
    expect(
      pages.filter((page) => page.items.some((row) => row.repositoryName === name)).length,
      `${name} is in exactly one page`,
    ).toBe(1);
  }
  const mine = (names: (string | undefined)[]) => names.filter((name) => name !== undefined && made.includes(name));
  expect(
    mine(pages.flatMap((page) => page.items.map((row) => row.repositoryName))),
    'the 26, in the order the emulator reports them in for the whole list',
  ).toEqual(mine(await g.names()));
});

test('studio.ecr-request-read-repository', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await repositoriesApi(studio);
  const name = `${g.prefix}-rd/one`;
  await g.make(name, { imageScanningConfiguration: { scanOnPush: true } });

  const read = await api.readRepository(studio.endpoint, name, studio.signal);
  expect(read.kind, 'the repository found').toBe('found');
  const found = read.kind === 'found' ? read.repository : {};
  const direct = await g.repository(name);
  expect({
    name: found.repositoryName,
    uri: found.repositoryUri,
    arn: found.repositoryArn,
    created: time(found.createdAt),
    mutability: found.imageTagMutability,
    scanOnPush: found.imageScanningConfiguration?.scanOnPush,
    encryption: found.encryptionConfiguration?.encryptionType,
  }).toEqual({
    name,
    uri: direct.repositoryUri,
    arn: direct.repositoryArn,
    created: time(direct.createdAt),
    mutability: direct.imageTagMutability,
    scanOnPush: direct.imageScanningConfiguration?.scanOnPush,
    encryption: direct.encryptionConfiguration?.encryptionType,
  });
  expect(found.imageScanningConfiguration?.scanOnPush, 'scan on push is on').toBe(true);
});

test('studio.ecr-request-read-repository-not-held', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await repositoriesApi(studio);
  const name = `${g.prefix}-rd-none`;
  expect(await g.names(), `the emulator holds no repository named ${name}`).not.toContain(name);

  expect(await api.readRepository(studio.endpoint, name, studio.signal), '"not found", not a failure').toEqual({
    kind: 'not-found',
  });
});

test('studio.ecr-request-list-repository-tags', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await repositoriesApi(studio);
  const tagged = `${g.prefix}-tg`;
  const bare = `${g.prefix}-tg-none`;
  await g.make(tagged, {
    tags: [
      { Key: 'b', Value: '2' },
      { Key: 'a', Value: '1' },
      { Key: '', Value: 'e' },
    ],
  });
  await g.make(bare);
  const arnOf = async (name: string) => {
    const read = await api.readRepository(studio.endpoint, name, studio.signal);
    expect(read.kind, `${name} is found`).toBe('found');
    const arn = read.kind === 'found' ? read.repository.repositoryArn : undefined;
    expect(arn, `the read gives the ARN of ${name}`).toBeTruthy();
    return arn!;
  };

  const arn = await arnOf(tagged);
  const pairs = (tags: { Key?: string; Value?: string }[]) => tags.map((tag) => [tag.Key, tag.Value]);
  const listed = await api.listRepositoryTags(studio.endpoint, arn, studio.signal);
  expect(pairs(listed), 'the tags in the order the emulator reports them').toEqual(pairs(await g.tags(arn)));
  expect(tagLines(listed), 'the three tags, the one with an empty key among them').toEqual(['=e', 'a=1', 'b=2']);

  expect(await api.listRepositoryTags(studio.endpoint, await arnOf(bare), studio.signal), 'an empty list').toEqual([]);
});

test('studio.ecr-request-delete-repository', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await repositoriesApi(studio);
  const name = `${g.prefix}-dr`;
  await g.make(name);
  await g.image(name, 'v1');
  expect((await g.images(name)).length, 'the repository holds an image').toBe(1);

  expect(await api.deleteRepository(studio.endpoint, name, studio.signal), 'it resolves').toBeUndefined();
  expect(await g.names(), 'the emulator reports no repository of that name').not.toContain(name);
});

test('studio.ecr-request-create-repository-with-defaults', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await createApi(studio);
  const form = await formModule(studio);
  const name = g.own(`${g.prefix}-cd`);
  expect(await g.names(), `the emulator holds no repository named ${name}`).not.toContain(name);

  const created = await api.createRepository(
    studio.endpoint,
    form.createRepositoryInput({ ...form.initialRepositoryForm, name }),
    studio.signal,
  );
  expect(created.repositoryName, 'the result names the repository').toBe(name);
  const direct = await g.repository(name);
  expect({
    mutability: direct.imageTagMutability,
    filters: filtersOf(direct),
    scanOnPush: direct.imageScanningConfiguration?.scanOnPush,
    encryption: direct.encryptionConfiguration?.encryptionType,
    tags: tagLines(await g.tags(direct.repositoryArn)),
  }).toEqual({ mutability: 'MUTABLE', filters: [], scanOnPush: false, encryption: 'AES256', tags: [] });
});

test('studio.ecr-request-create-repository-with-every-option', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await createApi(studio);
  const form = await formModule(studio);
  const name = g.own(`${g.prefix}-ce/all`);
  const key = await g.key();
  expect(await g.names(), `the emulator holds no repository named ${name}`).not.toContain(name);

  const created = await api.createRepository(
    studio.endpoint,
    form.createRepositoryInput({
      name,
      mutability: 'IMMUTABLE_WITH_EXCLUSION',
      filters: ['dev-*', 'rc.1'],
      scanOnPush: true,
      encryptionType: 'KMS_DSSE',
      kmsKey: { id: key.id, arn: key.arn, aliases: [] },
      tags: [
        { key: 'team', value: 'core' },
        { key: 'empty', value: '' },
      ],
    }),
    studio.signal,
  );
  expect(created.repositoryName, 'the result names the repository').toBe(name);
  const direct = await g.repository(name);
  expect({
    mutability: direct.imageTagMutability,
    filters: filtersOf(direct),
    scanOnPush: direct.imageScanningConfiguration?.scanOnPush,
    encryption: direct.encryptionConfiguration?.encryptionType,
    key: direct.encryptionConfiguration?.kmsKey,
    tags: tagLines(await g.tags(direct.repositoryArn)),
  }).toEqual({
    mutability: 'IMMUTABLE_WITH_EXCLUSION',
    filters: ['dev-*', 'rc.1'],
    scanOnPush: true,
    encryption: 'KMS_DSSE',
    key: key.arn,
    tags: ['empty=', 'team=core'],
  });
});

test('studio.ecr-request-create-repository-with-exclusions-and-no-filter', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await createApi(studio);
  const form = await formModule(studio);
  const name = g.own(`${g.prefix}-cx`);
  expect(await g.names(), `the emulator holds no repository named ${name}`).not.toContain(name);

  const input = form.createRepositoryInput({
    ...form.initialRepositoryForm,
    name,
    mutability: 'IMMUTABLE_WITH_EXCLUSION',
    filters: [],
  });
  expect(
    [input.imageTagMutability, 'imageTagMutabilityExclusionFilters' in input],
    'S2 sends the value and no filters member',
  ).toEqual(['IMMUTABLE_WITH_EXCLUSION', false]);

  const refused = await g.refusal('direct CreateRepository without filters', () => g.ecr.createRepository(input));
  await expect(api.createRepository(studio.endpoint, input, studio.signal)).rejects.toMatchObject({
    failure: { code: refused.name, message: refused.message },
  });
  expect(await g.names(), 'the refused create left no repository').not.toContain(name);
});

test('studio.ecr-request-create-repository-with-the-emulators-key', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await createApi(studio);
  const repositories = await repositoriesApi(studio);
  const form = await formModule(studio);
  const name = g.own(`${g.prefix}-ck`);
  expect(await g.names(), `the emulator holds no repository named ${name}`).not.toContain(name);

  const input = form.createRepositoryInput({
    ...form.initialRepositoryForm,
    name,
    encryptionType: 'KMS',
    kmsKey: undefined,
  });
  expect(input.encryptionConfiguration, 'S2 sends the type and no key').toEqual({ encryptionType: 'KMS' });

  const created = await api.createRepository(studio.endpoint, input, studio.signal);
  expect(created.repositoryName, 'the result names the repository').toBe(name);
  const read = await repositories.readRepository(studio.endpoint, name, studio.signal);
  expect(read.kind, 'the repository found').toBe('found');
  const encryption = read.kind === 'found' ? read.repository.encryptionConfiguration : undefined;
  const direct = (await g.repository(name)).encryptionConfiguration;
  expect(direct?.kmsKey, 'the emulator reports a key for the repository').toBeTruthy();
  expect([encryption?.encryptionType, encryption?.kmsKey], 'KMS, with the key ARN the emulator reports').toEqual([
    'KMS',
    direct?.kmsKey,
  ]);
});
