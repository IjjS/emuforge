import { KMS, type CreateKeyCommandInput, type KeyMetadata, type RotationsListEntry } from '@aws-sdk/client-kms';
import { EC2 } from '@aws-sdk/client-ec2';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { checkPrefix } from '../../support/service-screens';

export const A = 'us-east-1',
  B = 'us-west-2',
  C = 'eu-west-1';
export const external = { Origin: 'EXTERNAL' } as const;
export const hmac = { ...external, KeySpec: 'HMAC_256', KeyUsage: 'GENERATE_VERIFY_MAC' } as const;

export function regional(ctx: Ctx, port: number) {
  const dir = emulatorDir(ctx.home, port),
    files = readEmulatorFiles(dir);
  if (!files) throw new EnvError('Local emulator credentials unavailable');
  const config = {
    endpoint: 'https://127.0.0.1:' + port,
    credentials: { accessKeyId: files.accessKeyId, secretAccessKey: files.secretAccessKey },
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
    maxAttempts: 1,
  };
  function client(region: string) {
    const kms = new KMS({ ...config, region });
    ctx.own({ dispose: async () => kms.destroy() });
    return kms;
  }
  async function regions() {
    const ec2 = new EC2({ ...config, region: A });
    try {
      return (await ec2.describeRegions({ AllRegions: true })).Regions ?? [];
    } finally {
      ec2.destroy();
    }
  }
  const prefix = checkPrefix(ctx, ctx.id.slice('studio.kms-'.length));
  return { a: client(A), b: client(B), c: client(C), client, regions, prefix };
}
export async function create(k: KMS, options: CreateKeyCommandInput = {}) {
  const key = (await k.createKey(options)).KeyMetadata;
  if (!key?.KeyId) throw new EnvError('No seed key ID');
  return key.KeyId;
}
export async function describe(k: KMS, KeyId: string) {
  const m = (await k.describeKey({ KeyId })).KeyMetadata;
  if (!m?.KeyId) throw new EnvError('No key metadata');
  return m;
}
export async function member(k: KMS, id: string) {
  return (await k.listKeys({})).Keys?.find((x) => x.KeyId === id);
}
export async function policy(k: KMS, KeyId: string) {
  return (await k.getKeyPolicy({ KeyId, PolicyName: 'default' })).Policy!;
}
export function documentOf(m: KeyMetadata, Id: string, lock = false) {
  return JSON.stringify({
    Version: '2012-10-17',
    Id,
    Statement: [
      {
        Sid: 'root',
        Effect: 'Allow',
        Principal: { AWS: root(m) },
        Action: lock ? 'kms:DescribeKey' : 'kms:*',
        Resource: '*',
      },
    ],
  });
}
export const root = (m: KeyMetadata) => 'arn:aws:iam::' + m.AWSAccountId + ':root';
export async function tags(k: KMS, KeyId: string) {
  return (await k.listResourceTags({ KeyId })).Tags ?? [];
}
export async function settled(k: KMS, id: string, state: string, role: string) {
  await expect
    .poll(
      async () => {
        const m = await describe(k, id);
        return [m.KeyState, m.MultiRegionConfiguration?.MultiRegionKeyType];
      },
      { timeout: 30000 },
    )
    .toEqual([state, role]);
  return describe(k, id);
}
export async function replicate(k: KMS, peer: KMS, KeyId: string, ReplicaRegion: string, Description = 'peer') {
  const m = await describe(k, KeyId);
  await k.replicateKey({ KeyId, ReplicaRegion, Description });
  await settled(peer, KeyId, m.Origin === 'EXTERNAL' ? 'PendingImport' : 'Enabled', 'REPLICA');
}
export async function pair(b: KMS, a: KMS, prefix: string) {
  const id = await create(b, { MultiRegion: true, Description: prefix });
  await replicate(b, a, id, A, prefix + '-peer');
  return id;
}
export async function rotations(k: KMS, KeyId: string, all = false) {
  const rows: RotationsListEntry[] = [];
  let Marker: string | undefined;
  do {
    const r = await k.listKeyRotations({
      KeyId,
      Marker,
      ...(all ? { IncludeKeyMaterial: 'ALL_KEY_MATERIAL' as const } : {}),
    });
    rows.push(...(r.Rotations ?? []));
    Marker = r.Truncated ? r.NextMarker : undefined;
  } while (Marker);
  return rows;
}
export async function inventory(k: KMS, id: string) {
  return { metadata: await describe(k, id), materials: await rotations(k, id, true) };
}
export async function rotate(k: KMS, KeyId: string) {
  const n = (await rotations(k, KeyId)).length;
  await k.rotateKeyOnDemand({ KeyId });
  await expect.poll(async () => (await rotations(k, KeyId)).length, { timeout: 30000 }).toBe(n + 1);
}
