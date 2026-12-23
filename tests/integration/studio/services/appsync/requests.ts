import type { GraphqlApi, UpdateGraphqlApiRequest } from '@aws-sdk/client-appsync';
import { expect, type StudioCode } from '../../support/request-check';
import { outcome, type Given, type Input } from './direct';

type Call<A extends unknown[], T = void> = (endpoint: string, ...args: [...A, AbortSignal]) => Promise<T>;
type Page<T> = { items: T[]; next?: string };
const base = 'providers/aws/area/services/appsync/';
export const components = 'providers/aws/area/components/';
export const reads = (s: StudioCode) =>
  s.load<{
    getGraphqlApi: Call<[string], { found: boolean; api?: GraphqlApi }>;
    listGraphqlApis: Call<[string | undefined], Page<GraphqlApi>>;
  }>(base + 'api.ts');
export const fields = (s: StudioCode) =>
  s.load<{
    providerFields: (value: unknown) => unknown;
    poolRegion: (id: string) => string;
  }>(base + 'forms/fields-api.ts');
export const actions = (s: StudioCode) =>
  s.load<{
    listTagsForResource: Call<[string], Record<string, string>>;
    tagResource: Call<[string, { key: string; value: string }]>;
    untagResource: Call<[string, string]>;
    deleteGraphqlApi: Call<[string]>;
  }>(base + 'actions-api.ts');
export const forms = (s: StudioCode) =>
  s.load<{
    createGraphqlApi: Call<[Input], string | undefined>;
    updateGraphqlApi: Call<[UpdateGraphqlApiRequest]>;
  }>(base + 'form-api.ts');

export async function refused(direct: Promise<unknown>, operation: string, send: () => Promise<unknown>) {
  const reason = await outcome(direct);
  expect(reason).toBeDefined();
  await expect(send()).rejects.toMatchObject({ failure: { kind: 'other', operation, ...reason } });
}

export async function inspect(g: Given, s: StudioCode, id: string) {
  const direct = await g.get(id);
  const read = await (await reads(s)).getGraphqlApi(s.endpoint, id, s.signal);
  expect(read).toEqual({ found: true, api: direct });
  const { providerFields } = await fields(s);
  const providers = (api: GraphqlApi) => [api, ...(api.additionalAuthenticationProviders ?? [])];
  expect(providers(read.api!).map((p) => providerFields(p))).toEqual(
    providers(direct).map(({ authenticationType, userPoolConfig, openIDConnectConfig, lambdaAuthorizerConfig }) => ({
      authenticationType,
      userPoolConfig,
      openIDConnectConfig,
      lambdaAuthorizerConfig,
    })),
  );
  return direct;
}

// Compare defaults against an independent creation. IDs, ARN and allocated listeners are per API.
function configuration({ apiId, arn, uris, dns, ...settings }: GraphqlApi) {
  return settings;
}
export async function create(g: Given, s: StudioCode, input: Input) {
  const reference = await g.seed(input);
  const id = await (await forms(s)).createGraphqlApi(s.endpoint, input, s.signal);
  expect(id).toBeTruthy();
  expect(id).not.toBe(reference.apiId);
  const actual = await inspect(g, s, id!);
  expect(actual.apiId).toBe(id);
  expect(actual).toMatchObject(input);
  expect(configuration(actual)).toEqual(configuration(reference));
  expect(await g.tags(actual.arn!)).toEqual(input.tags ?? {});
  expect(await g.get(reference.apiId!)).toEqual(reference);
  return actual;
}

export function retained({ apiType, visibility, tags, ...values }: Input, apiId: string) {
  return { ...values, apiId };
}
export async function update(g: Given, s: StudioCode, before: GraphqlApi, input: UpdateGraphqlApiRequest) {
  const tags = await g.tags(before.arn!);
  const baseline = await g.seed(g.minimal);
  // A provider with only a Lambda ARN acquires a default TTL. Read nested defaults
  // from the same replacement made independently on the reference API.
  let providers = input.additionalAuthenticationProviders;
  if (
    providers?.some(
      (p) => p.lambdaAuthorizerConfig && p.lambdaAuthorizerConfig.authorizerResultTtlInSeconds === undefined,
    )
  ) {
    await g.client.updateGraphqlApi({ ...input, apiId: baseline.apiId });
    providers = (await g.get(baseline.apiId!)).additionalAuthenticationProviders;
    expect(providers).toMatchObject(input.additionalAuthenticationProviders!);
  }
  await expect((await forms(s)).updateGraphqlApi(s.endpoint, input, s.signal)).resolves.toBeUndefined();
  const actual = await inspect(g, s, before.apiId!);
  expect(actual).toEqual({
    ...baseline,
    apiId: before.apiId,
    arn: before.arn,
    uris: before.uris,
    dns: before.dns,
    apiType: before.apiType,
    visibility: before.visibility,
    tags,
    ...input,
    additionalAuthenticationProviders: providers,
  });
  expect(await g.tags(before.arn!)).toEqual(tags);
  return actual;
}
