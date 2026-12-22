import type { StudioCode } from '../../support/request-check';
import { failureOf } from './kinesis-requests';

type Streams = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/streams-api');
type Updates = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/settings-updates');
type Availability = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/settings-state');
type Encryption = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/encryption-api');
type Policy = typeof import('../../../../../studio/src/providers/aws/area/services/kinesis/policy-api');
type Choices = typeof import('../../../../../studio/src/providers/aws/area/components/kms-key-choices');
type References = typeof import('../../../../../studio/src/providers/aws/area/components/kms-key-reference');

export async function settingsApi(studio: StudioCode) {
  const area = 'providers/aws/area/';
  const base = area + 'services/kinesis/';
  const streams = await studio.load<Streams>(base + 'streams-api.ts');
  const { endpoint, signal } = studio;
  async function read(name: string) {
    const result = await streams.readStream(endpoint, name, signal);
    if (!result.found) throw new Error('Studio did not find ' + name);
    return result.stream;
  }
  return {
    endpoint,
    signal,
    read,
    ...streams,
    ...(await studio.load<Updates>(base + 'settings-updates.ts')),
    ...(await studio.load<Availability>(base + 'settings-state.ts')),
    ...(await studio.load<Encryption>(base + 'encryption-api.ts')),
    ...(await studio.load<Policy>(base + 'policy-api.ts')),
  };
}

export async function choicesApi(studio: StudioCode) {
  const base = 'providers/aws/area/components/';
  return {
    ...(await studio.load<Choices>(base + 'kms-key-choices.ts')),
    ...(await studio.load<References>(base + 'kms-key-reference.ts')),
  };
}

export async function refused(write: Promise<void>) {
  try {
    await write;
  } catch (error) {
    failureOf(error);
    return (error as { failure: Parameters<Streams['isMissingKinesisResource']>[0] }).failure;
  }
  throw new Error('Studio accepted a refused change');
}
