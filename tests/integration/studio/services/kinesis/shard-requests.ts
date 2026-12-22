import { expect } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { failureOf } from './kinesis-requests';

type Limits = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/limits-api');
type Shards = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/stream-api');
type Reshard = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/reshard-api');
type Records = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/records-api');

export async function shardApi(studio: StudioCode) {
  const base = 'providers/aws/area/services/kinesis/';
  return {
    ...(await studio.load<Limits>(base + 'limits-api.ts')),
    ...(await studio.load<Shards>(base + 'stream-api.ts')),
    ...(await studio.load<Reshard>(base + 'reshard-api.ts')),
    ...(await studio.load<Records>(base + 'records-api.ts')),
  };
}

export async function expectRefusal(direct: Promise<unknown>, submit: () => Promise<unknown>) {
  const reason = await direct.then(
    () => {
      throw new Error('The emulator accepted the direct request');
    },
    (error: Error) => ({ code: error.name, message: error.message }),
  );
  const failure = await submit().then(() => {
    throw new Error('Studio accepted the refused request');
  }, failureOf);
  expect(failure).toMatchObject(reason);
}
