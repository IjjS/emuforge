import { observe } from './observed';
import { expect, type StudioCode } from '../../support/request-check';
import type { Ctx } from '../../support/check';
import { world } from './direct';
import type { Cluster } from '@aws-sdk/client-eks';

// Dynamic exports of the checkout, loaded only after the request fixture has installed its guards.
export type Data = Record<string, any>;
export async function setup(ctx: Ctx, studio: StudioCode, port = ctx.emulatorPort) {
  const root = 'providers/aws/area/services/eks/';
  const load = (file: string) => studio.load<Data>(root + file + '.ts');
  const api = await load('api');
  const e = studio.endpoint,
    s = studio.signal;
  const observed = observe(ctx, studio);
  const call = (method: string, ...args: unknown[]) => observed.request(method, args, () => api[method](e, ...args, s));
  return { ...world(ctx, port), api, e, s, load, call, studio, observed };
}
export type Fixture = Awaited<ReturnType<typeof setup>>;

export async function pages(read: (token?: string) => Promise<Data>) {
  const result = [];
  let token: string | undefined;
  const seen = new Set<string>();
  let page = await read();
  for (;;) {
    result.push(...(page.items ?? page.choices));
    token = page.next ?? page.nextToken;
    if (!token) return result;
    expect(seen.has(token)).toBe(false);
    seen.add(token);
    page = await read(token);
  }
}

export async function refusal(request: Promise<unknown>, operation: string) {
  const error = await request.then(
    () => undefined,
    (reason) => reason,
  );
  expect(error?.failure?.operation).toBe(operation);
  expect(error.failure.kind).toBe('other');
  expect(error.failure.code).toBeTruthy();
  return error.failure;
}

// The independent call must itself be refused. Compare the service code and complete reason.
export async function sameRefusal(
  operation: string,
  direct: () => Promise<unknown>,
  throughStudio: () => Promise<unknown>,
) {
  const error = await direct().then(
    () => undefined,
    (e) => e,
  );
  expect(error?.$metadata?.httpStatusCode).toBeGreaterThanOrEqual(400);
  expect(error.message).toBeTruthy();
  const failure = await refusal(throughStudio(), operation);
  expect(failure.code).toBe(error.name);
  expect(failure.message).toBe(error.message);
}

// No cluster object is ever an assertion operand. Even a failed comparison must not print CA or connector material.
export function settings(record: Data) {
  const {
    name,
    version,
    roleArn,
    resourcesVpcConfig,
    kubernetesNetworkConfig,
    logging,
    tags,
    encryptionConfig,
    accessConfig,
    upgradePolicy,
    zonalShiftConfig,
    deletionProtection,
    remoteNetworkConfig,
    controlPlaneScalingConfig,
    computeConfig,
    storageConfig,
    kubeApiServerConfig,
    kubeSchedulerConfig,
    kubeControllerManagerConfig,
    outpostConfig,
  } = record;
  return {
    name,
    version,
    roleArn,
    resourcesVpcConfig,
    kubernetesNetworkConfig,
    logging,
    tags,
    encryptionConfig,
    accessConfig,
    upgradePolicy,
    zonalShiftConfig,
    deletionProtection,
    remoteNetworkConfig,
    controlPlaneScalingConfig,
    computeConfig,
    storageConfig,
    kubeApiServerConfig,
    kubeSchedulerConfig,
    kubeControllerManagerConfig,
    outpostConfig,
  };
}
export function compare(record: Data, direct: Cluster) {
  expect(settings(record)).toEqual(settings(direct));
  for (const key of ['arn', 'createdAt', 'endpoint', 'platformVersion', 'status', 'identity', 'health', 'id']) {
    expect(record[key], key).toEqual((direct as Data)[key]);
  }
  expect(Boolean(record.certificateAuthority?.data)).toBe(false);
  expect(record.certificateAuthority?.active?.id).toEqual(direct.certificateAuthority?.active?.id);
  expect(record.certificateAuthority?.active?.activatedBy).toEqual(direct.certificateAuthority?.active?.activatedBy);
  expect(Boolean(record.connectorConfig?.activationCode)).toBe(false);
  if (direct.connectorConfig) {
    for (const key of ['provider', 'roleArn', 'activationExpiry'])
      expect(record.connectorConfig[key]).toEqual((direct.connectorConfig as Data)[key]);
    expect(Boolean(record.connectorConfig.activationId)).toBe(Boolean(direct.connectorConfig.activationId));
  }
}
export async function detail(w: Fixture, direct: Cluster) {
  const read = await w.call('describeCluster', direct.name);
  expect(read.found).toBe(true);
  compare(read.value, direct);
  expect(w.api.isRegisteredCluster(read.value)).toBe(Boolean(direct.connectorConfig));
  return read.value;
}
