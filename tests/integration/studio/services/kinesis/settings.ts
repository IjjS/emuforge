import { KMS } from '@aws-sdk/client-kms';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { given, reported } from './kinesis';

// Only used on a private emulator. Its teardown removes even keys that cannot be deleted immediately.
export function keys(ctx: Ctx, port: number, prefix: string) {
  const dir = emulatorDir(ctx.home, port);
  const files = readEmulatorFiles(dir);
  if (!files) throw new EnvError('Local emulator credentials unavailable');
  const kms = new KMS({
    endpoint: 'https://127.0.0.1:' + port,
    region: 'us-east-1',
    credentials: { accessKeyId: files.accessKeyId, secretAccessKey: files.secretAccessKey },
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
    maxAttempts: 1,
  });
  ctx.own({ dispose: async () => kms.destroy() });

  async function make(tag: string, signing = false) {
    const key = await kms.createKey({
      Description: prefix + '-' + tag,
      ...(signing ? ({ KeySpec: 'RSA_2048', KeyUsage: 'SIGN_VERIFY' } as const) : {}),
    });
    const id = reported(key.KeyMetadata?.KeyId, 'key ID');
    const arn = reported(key.KeyMetadata?.Arn, 'key ARN');
    return { id, arn };
  }

  async function aliased(tag: string) {
    const key = await make(tag);
    const alias = 'alias/' + prefix + '-' + tag;
    await kms.createAlias({ AliasName: alias, TargetKeyId: key.id });
    const list = await kms.listAliases({ KeyId: key.id });
    const aliasArn = reported(list.Aliases?.find((a) => a.AliasName === alias)?.AliasArn, 'alias ARN');
    return { ...key, alias, aliasArn };
  }
  return { kms, make, aliased };
}

export async function settingsStream(ctx: Ctx, port: number, tag: string, demand = false) {
  const g = given(ctx, port, tag);
  const name = g.prefix + '-stream';
  const initial = await g.stream(name, demand ? { StreamModeDetails: { StreamMode: 'ON_DEMAND' } } : { ShardCount: 1 });
  const arn = reported(initial.StreamARN, 'stream ARN');
  async function settled() {
    const summary = await g.active(name);
    if (!summary) throw new Error(name + ' did not return to ACTIVE');
    return summary;
  }
  async function encrypt(KeyId: string) {
    await g.kinesis.startStreamEncryption({ StreamARN: arn, EncryptionType: 'KMS', KeyId });
    const direct = await settled();
    if (direct.KeyId !== KeyId || direct.EncryptionType !== 'KMS') throw new EnvError('External encryption failed');
    return direct;
  }
  async function policy() {
    return reported((await g.kinesis.getResourcePolicy({ ResourceARN: arn })).Policy, 'policy');
  }
  async function put(Policy: string) {
    await g.kinesis.putResourcePolicy({ ResourceARN: arn, Policy });
  }
  return { ...g, name, arn, initial, settled, encrypt, policy, put };
}
