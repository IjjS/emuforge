import type {
  CreateRepositoryCreationTemplateCommandInput as Create,
  UpdateRepositoryCreationTemplateCommandInput as Update,
} from '@aws-sdk/client-ecr';
import { expect, test } from './support/request-check';
import { templates, filters, expectUpdated } from './services/ecr/template-fixtures';
import { api, choices, refusal, sent } from './services/ecr/template-requests';

const id = 'studio.ecr-request-template-';
for (const next of [false, true]) {
  test(id + (next ? 'next' : 'list'), async ({ ctx, studio }) => {
    const g = templates(ctx);
    for (let i = 0; i < 26; i++) await g.make({ prefix: g.prefix + '-' + i, appliedFor: [] });
    const first = await g.ecr.describeRepositoryCreationTemplates({ maxResults: 25 });
    expect(first.nextToken).toBeTruthy();
    const input = next ? { maxResults: 25, nextToken: first.nextToken } : { maxResults: 25 };
    const direct = next ? await g.ecr.describeRepositoryCreationTemplates(input) : first;
    const client = await api(studio);
    expect(
      await sent(ctx, input, () =>
        client.listTemplates(studio.endpoint, next ? first.nextToken : undefined, studio.signal),
      ),
    ).toEqual({ items: direct.repositoryCreationTemplates, next: direct.nextToken });
  });
}

for (const shape of ['read', 'read-minimal', 'read-missing', 'read-mismatch']) {
  test(id + shape, async ({ ctx, studio }) => {
    const g = templates(ctx);
    if (shape === 'read') await g.make({ prefix: g.prefix + '-neighbor', appliedFor: [] });
    await g.make(shape === 'read' ? await g.populated() : undefined);
    if (shape === 'read-missing') await g.remove();
    const prefix = shape === 'read-mismatch' ? g.prefix + '/' : g.prefix;
    const direct = await g.describe(prefix);
    const template = direct.repositoryCreationTemplates?.[0];
    if (shape === 'read-missing') expect(template).toBeUndefined();
    else expect(template?.prefix).toBe(g.prefix);
    if (shape === 'read-minimal') expect(template?.appliedFor).toEqual([]);
    const client = await api(studio);
    expect(
      await sent(ctx, { prefixes: [prefix] }, () => client.readTemplate(studio.endpoint, prefix, studio.signal)),
    ).toEqual(
      shape === 'read-mismatch' || shape === 'read-missing'
        ? { kind: 'missing' }
        : { kind: 'found', registryId: direct.registryId, template },
    );
  });
}

test(id + 'keys', async ({ ctx, studio }) => {
  const g = templates(ctx);
  const eligible = [await g.key('alias'), await g.key()];
  const fixtures = [...eligible, await g.key('disabled'), await g.key('rsa')];
  const { items, optionOf } = await choices(studio);
  const own = items.filter((item) => fixtures.includes(item.arn));
  expect(own.map((item) => item.arn).sort()).toEqual([...eligible].sort());
  for (const item of own) {
    const { KeyMetadata: m } = await g.kms.describeKey({ KeyId: item.arn });
    expect(m?.Arn).toBe(item.arn);
    const aliases =
      (await g.kms.listAliases({ KeyId: m!.KeyId })).Aliases?.filter((a) => a.TargetKeyId === m!.KeyId).map(
        (a) => a.AliasName,
      ) ?? [];
    expect(aliases).toHaveLength(item.arn === eligible[0] ? 1 : 0);
    expect(item).toEqual({
      arn: m!.Arn,
      id: m!.KeyId,
      aliases,
      spec: m!.KeySpec,
      usage: m!.KeyUsage,
      description: m!.Description,
    });
    expect(optionOf(item)).toMatchObject({ label: aliases[0] ?? m!.KeyId, value: m!.Arn });
  }
});

const tags = [
  { Key: 'owner', Value: 'dev' },
  { Key: 'empty', Value: '' },
];
const repositoryPolicy = '  repository\n  not JSON  ';
const lifecyclePolicy = '  lifecycle\n  not JSON  ';
type Fixture = ReturnType<typeof templates>;
const creates: Record<string, (g: Fixture) => Partial<Create> | Promise<Partial<Create>>> = {
  minimal: () => ({ appliedFor: [] }),
  single: () => ({}),
  applications: () => ({ appliedFor: ['REPLICATION', 'PULL_THROUGH_CACHE', 'CREATE_ON_PUSH'] }),
  description: () => ({ description: '  keep spaces  ' }),
  immutable: () => ({ imageTagMutability: 'IMMUTABLE' }),
  mutablefilters: () => ({
    imageTagMutability: 'MUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: filters('dev*'),
  }),
  immutablefilters: () => ({
    imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: filters('dev*', 'prod*', 'dev*'),
  }),
  kms: () => ({ encryptionConfiguration: { encryptionType: 'KMS' } }),
  key: async (g) => ({ encryptionConfiguration: { encryptionType: 'KMS', kmsKey: await g.key() } }),
  tags: () => ({ resourceTags: tags }),
  repository: () => ({ repositoryPolicy }),
  lifecycle: () => ({ lifecyclePolicy }),
  role: async (g) => ({ customRoleArn: await g.role() }),
  combined: async (g) => ({ ...(await g.populated()), prefix: g.prefix + '/' }),
};
for (const [shape, build] of Object.entries(creates)) {
  test(id + 'create-' + shape, async ({ ctx, studio }) => {
    const g = templates(ctx);
    await g.absent();
    const input: Create = { prefix: g.own(), appliedFor: ['REPLICATION'], ...(await build(g)) };
    const client = await api(studio);
    const created = await sent(ctx, input, () => client.createTemplate(studio.endpoint, input, studio.signal));
    const { template } = await g.read();
    expect(created).toEqual(template);
    expect(template).toMatchObject({ ...input, prefix: g.prefix });
  });
}

test(id + 'create-duplicate', async ({ ctx, studio }) => {
  const g = templates(ctx);
  const before = await g.make();
  const input: Create = { prefix: g.prefix + '/', appliedFor: ['CREATE_ON_PUSH'] };
  const failure = await refusal(g.ecr.createRepositoryCreationTemplate(input));
  const client = await api(studio);
  await sent(ctx, input, () =>
    expect(client.createTemplate(studio.endpoint, input, studio.signal)).rejects.toMatchObject({ failure }),
  );
  expect(await g.read()).toEqual(before);
});

const replacement = { imageTagMutabilityExclusionFilters: filters('test*', 'v*') };
const updates: Record<string, (g: Fixture) => Omit<Update, 'prefix'> | Promise<Omit<Update, 'prefix'>>> = {
  'update-description': () => ({ description: 'replacement' }),
  'update-applications': () => ({ appliedFor: ['CREATE_ON_PUSH'] }),
  'update-tags': () => ({ resourceTags: tags }),
  'update-repository': () => ({ repositoryPolicy }),
  'update-lifecycle': () => ({ lifecyclePolicy }),
  'update-role': async (g) => ({ customRoleArn: await g.role() }),
  'update-aes': () => ({ encryptionConfiguration: { encryptionType: 'AES256' } }),
  'update-key': async (g) => ({ encryptionConfiguration: { encryptionType: 'KMS', kmsKey: await g.key() } }),
  'update-kms': () => ({ encryptionConfiguration: { encryptionType: 'KMS' } }),
  'update-plain': () => ({ imageTagMutability: 'MUTABLE' }),
  'update-exclusion': () => ({ imageTagMutability: 'MUTABLE_WITH_EXCLUSION' }),
  'update-filters': () => replacement,
  'update-filters-add': () => ({ imageTagMutabilityExclusionFilters: filters('new*') }),
  'update-filters-plain': () => replacement,
  'update-plain-pair': () => ({ imageTagMutability: 'IMMUTABLE', ...replacement }),
  'update-exclusion-pair': () => ({ imageTagMutability: 'MUTABLE_WITH_EXCLUSION', ...replacement }),
  'update-combined': async (g) => ({
    description: 'changed',
    appliedFor: ['CREATE_ON_PUSH'],
    resourceTags: tags,
    repositoryPolicy,
    lifecyclePolicy,
    customRoleArn: await g.role(),
    encryptionConfiguration: { encryptionType: 'AES256' },
    imageTagMutability: 'MUTABLE_WITH_EXCLUSION',
    ...replacement,
  }),
  'clear-description': () => ({ description: '' }),
  'clear-applications': () => ({ appliedFor: [] }),
  'clear-tags': () => ({ resourceTags: [] }),
  'clear-role': () => ({ customRoleArn: '' }),
  'clear-repository': () => ({ repositoryPolicy: '' }),
  'clear-lifecycle': () => ({ lifecyclePolicy: '' }),
};
for (const [shape, build] of Object.entries(updates)) {
  test(id + shape, async ({ ctx, studio }) => {
    const g = templates(ctx);
    const minimal = shape === 'update-filters-add' || shape === 'update-exclusion-pair';
    const initial = await g.make(minimal ? undefined : await g.populated());
    if (shape === 'update-filters-plain')
      await g.ecr.updateRepositoryCreationTemplate({ prefix: g.prefix, imageTagMutability: 'IMMUTABLE' });
    const before = await g.read();
    if (shape === 'update-filters-plain') {
      expect(before.template.imageTagMutability).toBe('IMMUTABLE');
      expect(initial.template.imageTagMutabilityExclusionFilters).toHaveLength(2);
      expect(before.template.imageTagMutabilityExclusionFilters).toEqual(
        initial.template.imageTagMutabilityExclusionFilters,
      );
    }
    const input: Update = { prefix: g.prefix, ...(await build(g)) };
    const client = await api(studio);
    const result = await sent(ctx, input, () => client.updateTemplate(studio.endpoint, input, studio.signal));
    const { template } = await g.read();
    expect(result).toEqual({ kind: 'success', template });
    expectUpdated(before.template, input, template);
  });
}

test(id + 'delete', async ({ ctx, studio }) => {
  const g = templates(ctx);
  const { template } = await g.make(await g.populated());
  const client = await api(studio);
  expect(
    await sent(ctx, { prefix: g.prefix }, () => client.deleteTemplate(studio.endpoint, g.prefix, studio.signal)),
  ).toEqual({ kind: 'success', template });
  await g.absent();
});

for (const update of [true, false]) {
  test(id + (update ? 'update-missing' : 'delete-missing'), async ({ ctx, studio }) => {
    const g = templates(ctx);
    await g.make();
    await g.remove();
    const input = { prefix: g.prefix, ...(update ? { description: 'changed' } : {}) };
    const failure = await refusal(
      update ? g.ecr.updateRepositoryCreationTemplate(input) : g.ecr.deleteRepositoryCreationTemplate(input),
    );
    const client = await api(studio);
    const result = await sent(ctx, input, () =>
      update
        ? client.updateTemplate(studio.endpoint, input, studio.signal)
        : client.deleteTemplate(studio.endpoint, g.prefix, studio.signal),
    );
    expect(result).toMatchObject({ kind: 'missing', failure });
    await g.absent();
  });
}
