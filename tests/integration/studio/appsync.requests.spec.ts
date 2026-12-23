import { expect, ownEmulatorStudio, test, type StudioCode } from './support/request-check';
import type { Ctx } from './support/check';
import {
  absent,
  authorizer,
  given,
  logging,
  metrics,
  oidc,
  outcome,
  remaining,
  type Input,
} from './services/appsync/direct';
import {
  actions,
  components,
  create,
  fields,
  forms,
  inspect,
  reads,
  refused,
  retained,
  update,
} from './services/appsync/requests';

async function listing(ctx: Ctx, second: boolean) {
  const { studio: s, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = given(ctx, emulatorPort);
  for (let i = 0; i < 12; i++) await g.seed({ ...g.minimal, name: g.name + i, apiType: i % 2 ? 'GRAPHQL' : 'MERGED' });
  const api = await reads(s);
  const first = await api.listGraphqlApis(s.endpoint, undefined, s.signal);
  const direct = await g.client.listGraphqlApis({ maxResults: 10 });
  expect(first.items).toHaveLength(10);
  expect(first.items).toEqual(direct.graphqlApis);
  expect(first.next).toBeTruthy();
  const rest = await g.client.listGraphqlApis({ maxResults: 10, nextToken: first.next });
  expect(rest.graphqlApis).toHaveLength(2);
  if (second) {
    const page = await api.listGraphqlApis(s.endpoint, first.next, s.signal);
    expect(page.items).toEqual(rest.graphqlApis);
    expect(page.next).toEqual(rest.nextToken);
  }
}
test('studio.appsync-request-list', async ({ ctx }) => listing(ctx, false));
test('studio.appsync-request-list-next', async ({ ctx }) => listing(ctx, true));

test('studio.appsync-request-get', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await g.seed(await g.populated());
  expect(await inspect(g, s, api.apiId!)).toEqual(api);
});
test('studio.appsync-request-get-missing', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { apiId } = await g.deleted();
  await absent(g, apiId!);
  expect(await (await reads(s)).getGraphqlApi(s.endpoint, apiId!, s.signal)).toEqual({ found: false });
});
test('studio.appsync-request-tags', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn } = await g.seed({ ...g.minimal, tags: { team: 'local', empty: '' } });
  const direct = await g.tags(arn!);
  expect(direct).toEqual({ team: 'local', empty: '' });
  expect(await (await actions(s)).listTagsForResource(s.endpoint, arn!, s.signal)).toEqual(direct);
});
test('studio.appsync-request-tags-gone', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn } = await g.deleted();
  const api = await actions(s);
  await refused(g.tags(arn!), 'ListTagsForResource', () => api.listTagsForResource(s.endpoint, arn!, s.signal));
});
test('studio.appsync-request-tag', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn } = await g.seed({ ...g.minimal, tags: { team: 'local' } });
  await expect(
    (await actions(s)).tagResource(s.endpoint, arn!, { key: 'extra', value: '' }, s.signal),
  ).resolves.toBeUndefined();
  expect(await g.tags(arn!)).toEqual({ team: 'local', extra: '' });
});
test('studio.appsync-request-retag', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn } = await g.seed({ ...g.minimal, tags: { team: 'local', stage: 'qa' } });
  await expect(
    (await actions(s)).tagResource(s.endpoint, arn!, { key: 'team', value: 'new' }, s.signal),
  ).resolves.toBeUndefined();
  expect(await g.tags(arn!)).toEqual({ team: 'new', stage: 'qa' });
});
test('studio.appsync-request-tag-refused', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn } = await g.seed({ ...g.minimal, tags: { stage: 'qa' } });
  const api = await actions(s);
  await refused(g.client.tagResource({ resourceArn: arn, tags: { 'a@b': 'local' } }), 'TagResource', () =>
    api.tagResource(s.endpoint, arn!, { key: 'a@b', value: 'local' }, s.signal),
  );
  expect(await g.tags(arn!)).toEqual({ stage: 'qa' });
});
test('studio.appsync-request-untag', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn } = await g.seed({ ...g.minimal, tags: { 'a/b+c': 'local', stage: 'qa' } });
  await expect((await actions(s)).untagResource(s.endpoint, arn!, 'a/b+c', s.signal)).resolves.toBeUndefined();
  expect(await g.tags(arn!)).toEqual({ stage: 'qa' });
});
test('studio.appsync-request-untag-absent', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn } = await g.seed({ ...g.minimal, tags: { team: 'local', stage: 'qa' } });
  const api = await actions(s);
  expect((await api.listTagsForResource(s.endpoint, arn!, s.signal)).team).toBe('local');
  await g.client.untagResource({ resourceArn: arn, tagKeys: ['team'] });
  await expect(api.untagResource(s.endpoint, arn!, 'team', s.signal)).resolves.toBeUndefined();
  expect(await g.tags(arn!)).toEqual({ stage: 'qa' });
});
test('studio.appsync-request-untag-gone', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { arn, apiId } = await g.deleted();
  const reason = await outcome(g.client.untagResource({ resourceArn: arn, tagKeys: ['team'] }));
  const call = (await actions(s)).untagResource(s.endpoint, arn!, 'team', s.signal);
  if (reason) await expect(call).rejects.toMatchObject({ failure: { operation: 'UntagResource', ...reason } });
  else await expect(call).resolves.toBeUndefined();
  await absent(g, apiId!);
});
test('studio.appsync-request-delete', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const target = await g.seed(),
    sibling = await g.seed();
  await expect((await actions(s)).deleteGraphqlApi(s.endpoint, target.apiId!, s.signal)).resolves.toBeUndefined();
  await remaining(g, target, sibling);
});
test('studio.appsync-request-delete-gone', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const { apiId } = await g.deleted();
  const api = await actions(s);
  await refused(g.client.deleteGraphqlApi({ apiId }), 'DeleteGraphqlApi', () =>
    api.deleteGraphqlApi(s.endpoint, apiId!, s.signal),
  );
  await absent(g, apiId!);
});

type Choice = { name: string; arn: string; description?: string; path?: string; runtime?: string };
type Page<T> = { items: T[]; next?: string };
async function roles(ctx: Ctx, s: StudioCode, next: boolean) {
  const g = given(ctx);
  const arns = [await g.role(), await g.role('nested', '/service/')];
  const Marker = next ? (await g.iam.listRoles({ MaxItems: 1 })).Marker : undefined;
  if (next) expect(Marker).toBeTruthy();
  const direct = await g.iam.listRoles({ MaxItems: 50, Marker });
  const api = await s.load<{
    readRolePage: (
      at: string,
      marker: string | undefined,
      signal: AbortSignal,
    ) => Promise<{ roles: Choice[]; nextMarker?: string }>;
  }>(components + 'role-choices.ts');
  const page = await api.readRolePage(s.endpoint, Marker, s.signal);
  expect(page.roles.map(({ name, arn, path, description }) => ({ name, arn, path, description }))).toEqual(
    direct.Roles!.map((r) => ({ name: r.RoleName, arn: r.Arn, path: r.Path, description: r.Description || undefined })),
  );
  expect(page.roles.some((r) => arns.includes(r.arn))).toBe(true);
  expect(page.nextMarker).toEqual(direct.IsTruncated ? direct.Marker : undefined);
}
test('studio.appsync-request-roles', async ({ ctx, studio }) => roles(ctx, studio, false));
test('studio.appsync-request-roles-next', async ({ ctx, studio }) => roles(ctx, studio, true));

async function functions(ctx: Ctx, s: StudioCode, next: boolean) {
  const g = given(ctx);
  const role = await g.role();
  const arns = [await g.fn(role), await g.fn(role, 'other')];
  const Marker = next ? (await g.lambda.listFunctions({ MaxItems: 1 })).NextMarker : undefined;
  if (next) expect(Marker).toBeTruthy();
  const direct = await g.lambda.listFunctions({ Marker });
  const api = await s.load<{
    lambdaFunctionChoices: (at: string) => {
      read: (at: string, text: string, marker: string | undefined, signal: AbortSignal) => Promise<Page<Choice>>;
    };
  }>(components + 'lambda-function-choices.ts');
  const page = await api.lambdaFunctionChoices(s.endpoint).read(s.endpoint, '', Marker, s.signal);
  expect(page.items).toEqual(
    direct.Functions!.map((f) => ({
      name: f.FunctionName,
      arn: f.FunctionArn,
      runtime: f.Runtime,
      description: f.Description || undefined,
    })),
  );
  expect(page.items.some((f) => arns.includes(f.arn))).toBe(true);
  expect(page.next).toEqual(direct.NextMarker);
}
test('studio.appsync-request-functions', async ({ ctx, studio }) => functions(ctx, studio, false));
test('studio.appsync-request-functions-next', async ({ ctx, studio }) => functions(ctx, studio, true));

async function pools(ctx: Ctx, s: StudioCode, next: boolean) {
  const g = given(ctx);
  const seeded = [await g.pool(), await g.pool('other')];
  const token = next ? (await g.pools.listUserPools({ MaxResults: 1 })).NextToken : undefined;
  if (next) expect(token).toBeTruthy();
  const direct = await g.pools.listUserPools({ MaxResults: 25, NextToken: token });
  const api = await s.load<{
    listUserPools: (
      at: string,
      token: string | undefined,
      signal: AbortSignal,
    ) => Promise<Page<{ id: string; name: string }>>;
  }>(components + 'cognito-pools.ts');
  const page = await api.listUserPools(s.endpoint, token, s.signal);
  expect(page.items.map(({ id, name }) => ({ id, name }))).toEqual(
    direct.UserPools!.map((p) => ({ id: p.Id, name: p.Name })),
  );
  expect(page.next).toEqual(direct.NextToken);
  const selected = page.items.find((p) => seeded.some((pool) => pool.userPoolId === p.id))!;
  expect(selected).toBeDefined();
  expect((await fields(s)).poolRegion(selected.id)).toBe(seeded.find((p) => p.userPoolId === selected.id)!.awsRegion);
}
test('studio.appsync-request-pools', async ({ ctx, studio }) => pools(ctx, studio, false));
test('studio.appsync-request-pools-next', async ({ ctx, studio }) => pools(ctx, studio, true));

test('studio.appsync-request-create-minimal', async ({ ctx, studio }) => {
  const g = given(ctx);
  await create(g, studio, g.minimal);
});
test('studio.appsync-request-create-merged', async ({ ctx, studio }) => {
  const g = given(ctx);
  const arn = await g.role();
  await create(g, studio, {
    name: g.name,
    apiType: 'MERGED',
    visibility: 'PRIVATE',
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { ...(await g.pool()), defaultAction: 'DENY', appIdClientRegex: 'client.*' },
    additionalAuthenticationProviders: [
      { authenticationType: 'AMAZON_COGNITO_USER_POOLS', userPoolConfig: await g.pool('second') },
      { authenticationType: 'AWS_IAM' },
    ],
    mergedApiExecutionRoleArn: arn,
    ownerContact: 'local',
    logConfig: logging(arn),
    xrayEnabled: true,
    introspectionConfig: 'DISABLED',
    queryDepthLimit: 4,
    resolverCountLimit: 73,
    enhancedMetricsConfig: metrics,
    tags: { stage: 'dev', team: '' },
  });
});
test('studio.appsync-request-create-iam', async ({ ctx, studio }) => {
  const g = given(ctx);
  const arn = await g.role();
  await create(g, studio, {
    name: g.name,
    apiType: 'GRAPHQL',
    visibility: 'GLOBAL',
    authenticationType: 'AWS_IAM',
    mergedApiExecutionRoleArn: arn,
    additionalAuthenticationProviders: [
      { authenticationType: 'API_KEY' },
      { authenticationType: 'AWS_LAMBDA', lambdaAuthorizerConfig: authorizer(await g.fn(arn)) },
    ],
    xrayEnabled: false,
    queryDepthLimit: 0,
    resolverCountLimit: 0,
  });
});
test('studio.appsync-request-create-oidc', async ({ ctx, studio }) => {
  const g = given(ctx);
  await create(g, studio, {
    name: g.name,
    authenticationType: 'OPENID_CONNECT',
    openIDConnectConfig: oidc,
    enhancedMetricsConfig: {
      resolverLevelMetricsBehavior: 'PER_RESOLVER_METRICS',
      dataSourceLevelMetricsBehavior: 'PER_DATA_SOURCE_METRICS',
      operationLevelMetricsConfig: 'DISABLED',
    },
  });
});
test('studio.appsync-request-create-lambda', async ({ ctx, studio }) => {
  const g = given(ctx);
  await create(g, studio, {
    name: g.name,
    authenticationType: 'AWS_LAMBDA',
    lambdaAuthorizerConfig: authorizer(await g.fn(await g.role()), 45),
    additionalAuthenticationProviders: [
      { authenticationType: 'OPENID_CONNECT', openIDConnectConfig: { issuer: oidc.issuer } },
    ],
  });
});
test('studio.appsync-request-create-refused', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const input = { ...g.minimal, tags: { 'a@b': 'stage' } };
  const api = await forms(s);
  expect((await g.list()).map((a) => a.name)).not.toContain(g.name);
  g.trackCreation();
  await refused(g.client.createGraphqlApi(input), 'CreateGraphqlApi', () =>
    api.createGraphqlApi(s.endpoint, input, s.signal),
  );
  expect((await g.list()).map((a) => a.name)).not.toContain(g.name);
});
test('studio.appsync-request-create-pool', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await create(g, studio, {
    name: g.name,
    apiType: 'MERGED',
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { ...(await g.pool()), defaultAction: 'ALLOW' },
  });
  expect(api.mergedApiExecutionRoleArn).toBeUndefined();
});
test('studio.appsync-request-create-function-minimal', async ({ ctx, studio }) => {
  const g = given(ctx);
  await create(g, studio, {
    name: g.name,
    authenticationType: 'AWS_LAMBDA',
    lambdaAuthorizerConfig: { authorizerUri: await g.fn(await g.role()) },
  });
});
test('studio.appsync-request-create-issuer-minimal', async ({ ctx, studio }) => {
  const g = given(ctx);
  await create(g, studio, {
    name: g.name,
    authenticationType: 'OPENID_CONNECT',
    openIDConnectConfig: { issuer: oidc.issuer },
  });
});

test('studio.appsync-request-update-retain', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const input = await g.populated();
  const api = await g.seed(input);
  const name = g.name + 'edited';
  expect(await update(g, s, api, { ...retained(input, api.apiId!), name })).toEqual({ ...api, name });
});
test('studio.appsync-request-update-iam', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const input: Input = {
    name: g.name,
    authenticationType: 'OPENID_CONNECT',
    openIDConnectConfig: oidc,
    mergedApiExecutionRoleArn: await g.role(),
    xrayEnabled: false,
    queryDepthLimit: 0,
    resolverCountLimit: 0,
    ownerContact: '',
    additionalAuthenticationProviders: [{ authenticationType: 'API_KEY' }],
  };
  const api = await g.seed(input);
  const { openIDConnectConfig, ...keep } = retained(input, api.apiId!);
  await update(g, s, api, { ...keep, introspectionConfig: api.introspectionConfig, authenticationType: 'AWS_IAM' });
});
test('studio.appsync-request-update-oidc', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await g.seed({
    name: g.name,
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { ...(await g.pool()), defaultAction: 'ALLOW' },
  });
  await update(g, s, api, {
    ...defaults(api),
    authenticationType: 'OPENID_CONNECT',
    openIDConnectConfig: oidc,
    additionalAuthenticationProviders: [
      {
        authenticationType: 'AMAZON_COGNITO_USER_POOLS',
        userPoolConfig: { ...(await g.pool('extra')), appIdClientRegex: 'client.*' },
      },
    ],
  });
});
test('studio.appsync-request-update-lambda', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const role = await g.role();
  const api = await g.seed({
    name: g.name,
    authenticationType: 'OPENID_CONNECT',
    openIDConnectConfig: oidc,
    mergedApiExecutionRoleArn: role,
  });
  await update(g, s, api, {
    ...defaults(api),
    authenticationType: 'AWS_LAMBDA',
    lambdaAuthorizerConfig: authorizer(await g.fn(role)),
    mergedApiExecutionRoleArn: await g.role('new'),
    logConfig: logging(role),
    enhancedMetricsConfig: metrics,
    queryDepthLimit: 6,
    resolverCountLimit: 55,
    additionalAuthenticationProviders: [{ authenticationType: 'OPENID_CONNECT', openIDConnectConfig: oidc }],
  });
});
test('studio.appsync-request-update-clear', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await g.seed(await g.populated());
  await update(g, s, api, { ...g.minimal, apiId: api.apiId });
});
test('studio.appsync-request-update-odd', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await g.seed({ ...g.minimal, name: '', additionalAuthenticationProviders: [{}] });
  expect(api.name).toBe('');
  expect(api.additionalAuthenticationProviders).toEqual([{}]);
  await update(g, s, api, {
    ...defaults(api),
    authenticationType: api.authenticationType,
    additionalAuthenticationProviders: api.additionalAuthenticationProviders,
    ownerContact: g.name,
  });
});
test('studio.appsync-request-update-gone', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await g.seed();
  const held = await inspect(g, s, api.apiId!);
  const input = { ...defaults(held), authenticationType: held.authenticationType, name: g.name + 'edited' };
  await g.client.deleteGraphqlApi({ apiId: api.apiId });
  const form = await forms(s);
  await refused(g.client.updateGraphqlApi(input), 'UpdateGraphqlApi', () =>
    form.updateGraphqlApi(s.endpoint, input, s.signal),
  );
  await absent(g, api.apiId!);
});
test('studio.appsync-request-update-pool', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await g.seed();
  await update(g, s, api, {
    ...defaults(api),
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { ...(await g.pool()), defaultAction: 'DENY', appIdClientRegex: 'app.*' },
    additionalAuthenticationProviders: [
      { authenticationType: 'AMAZON_COGNITO_USER_POOLS', userPoolConfig: await g.pool('other') },
      { authenticationType: 'AWS_LAMBDA', lambdaAuthorizerConfig: { authorizerUri: await g.fn(await g.role()) } },
    ],
  });
});
test('studio.appsync-request-update-partial-clear', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const input = await g.populated();
  const api = await g.seed(input);
  const { ownerContact, logConfig, ...keep } = retained(input, api.apiId!);
  const { ownerContact: oldContact, logConfig: oldLog, ...expected } = api;
  expect(await update(g, s, api, keep)).toEqual(expected);
});

function defaults({
  apiId,
  name,
  xrayEnabled,
  introspectionConfig,
  queryDepthLimit,
  resolverCountLimit,
}: import('@aws-sdk/client-appsync').GraphqlApi) {
  return { apiId, name, xrayEnabled, introspectionConfig, queryDepthLimit, resolverCountLimit };
}
