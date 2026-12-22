import type { Ctx } from '../../support/check';
import { ownEmulatorStudio, expect, type StudioCode } from '../../support/request-check';
import { sentBodies } from '../../support/sent-bodies';
import { registry } from './registry-fixtures';
import { sent } from './template-requests';

const root = 'providers/aws/area/services/ecr/';
type Modules = {
  'registry-policy-api': typeof import('../../../../../studio/src/providers/aws/area/services/ecr/registry-policy-api');
  'registry-replication-api': typeof import('../../../../../studio/src/providers/aws/area/services/ecr/registry-replication-api');
  'registry-scanning-api': typeof import('../../../../../studio/src/providers/aws/area/services/ecr/registry-scanning-api');
  'registry-signing-api': typeof import('../../../../../studio/src/providers/aws/area/services/ecr/registry-signing-api');
  'registry-account-api': typeof import('../../../../../studio/src/providers/aws/area/services/ecr/registry-account-api');
  'exclusions-api': typeof import('../../../../../studio/src/providers/aws/area/services/ecr/exclusions-api');
  'exclusions-choices': typeof import('../../../../../studio/src/providers/aws/area/services/ecr/exclusions-choices');
};
export function load<K extends keyof Modules>(studio: StudioCode, key: K) {
  return studio.load<Modules[K]>(root + key + '.ts');
}
export async function given<K extends keyof Modules>(ctx: Ctx, key: K) {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = await registry(ctx, emulatorPort);
  const api = await load(studio, key);
  return {
    g,
    api,
    endpoint: studio.endpoint,
    signal: studio.signal,
    check: <T>(input: object, call: () => Promise<T>) => sent(ctx, input, call),
  };
}

export async function query<T>(ctx: Ctx, action: string, input: object, call: () => Promise<T>) {
  const requests = sentBodies(ctx);
  const result = await call();
  const bodies = requests.map((r) => new URLSearchParams(r.text)).filter((p) => p.has('Action'));
  expect(bodies).toHaveLength(1);
  const params = bodies[0]!;
  params.delete('Version');
  expect([...params.entries()].sort()).toEqual(Object.entries({ Action: action, ...input }).sort());
  return result;
}
