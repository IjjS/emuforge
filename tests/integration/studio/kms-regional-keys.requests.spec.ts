import { expect, test } from './support/request-check';
import type { Ctx } from './support/check';
import { request, refused } from './services/kms/regional-requests';
import {
  A,
  B,
  C,
  create,
  describe,
  member,
  pair,
  replicate,
  settled,
  documentOf,
  policy,
  tags,
  external,
  hmac,
} from './services/kms/regional';
import { fresh, future, install } from './services/kms/packages';

import type { KMS, KeyMetadata } from '@aws-sdk/client-kms';

function initial(kind: string, m: KeyMetadata, prefix: string) {
  const combined = kind === 'combined';
  const custom = combined || ['policy', 'bypass', 'lockout'].includes(kind);
  return {
    description: combined || kind === 'description' ? prefix : '',
    tags:
      combined || kind === 'tags'
        ? [
            { key: prefix, value: '' },
            { key: 'other', value: prefix },
          ]
        : [],
    policy: custom
      ? {
          document: documentOf(m, prefix, kind === 'bypass' || kind === 'lockout'),
          bypassLockoutCheck: kind === 'bypass',
        }
      : undefined,
  };
}
async function settings(k: KMS, id: string, options: ReturnType<typeof initial>, fallback: string) {
  const m = await describe(k, id);
  expect((await member(k, id))?.KeyArn).toEqual(m.Arn);
  expect(m.Description).toEqual(options.description);
  const actual = await tags(k, id);
  expect(actual).toHaveLength(options.tags.length);
  for (const t of options.tags) expect(actual).toContainEqual({ TagKey: t.key, TagValue: t.value });
  expect(JSON.parse(await policy(k, id))).toEqual(JSON.parse(options.policy?.document ?? fallback));
  return m;
}
async function make(ctx: Ctx, kind: string) {
  const { a, b, regions, prefix, api, e, scope } = await request(ctx);
  expect((await regions()).map((r) => r.RegionName)).toContain(B);
  const seed = await create(b);
  const options = initial(kind, await describe(b, seed), prefix);
  const [spec, usage] =
    kind === 'multi'
      ? (['RSA_2048', 'SIGN_VERIFY'] as const)
      : kind === 'external'
        ? (['HMAC_256', 'GENERATE_VERIFY_MAC'] as const)
        : kind === 'external-multi'
          ? (['ECC_NIST_P256', 'KEY_AGREEMENT'] as const)
          : (['SYMMETRIC_DEFAULT', 'ENCRYPT_DECRYPT'] as const);
  const origin = kind.startsWith('external') || kind === 'combined' ? 'EXTERNAL' : 'AWS_KMS';
  const multiRegion = kind.includes('multi') || kind === 'combined';
  const before = (await b.listKeys({})).Keys;
  const call = (await api()).createKeyOfKind(e, { ...options, spec, usage, origin, multiRegion }, ...scope);
  if (kind === 'lockout') {
    await refused(call, 'CreateKey');
    expect((await b.listKeys({})).Keys).toEqual(before);
    return;
  }
  const id = await call;
  const m = await settings(b, id, options, await policy(b, seed));
  expect(m).toMatchObject({
    KeyId: id,
    KeySpec: spec,
    KeyUsage: usage,
    Origin: origin,
    MultiRegion: multiRegion,
    KeyState: origin === 'EXTERNAL' ? 'PendingImport' : 'Enabled',
  });
  expect(await member(a, id)).toBeUndefined();
}
async function copy(ctx: Ctx, kind: string) {
  const { b, client, prefix, regions, e, scope, replicas } = await request(ctx);
  const region = (await regions()).find((r) =>
    kind === 'minimal' ? r.OptInStatus === 'not-opted-in' && r.RegionName !== B : r.RegionName === A,
  )!.RegionName!;
  const dest = client(region);
  const seed = await create(b);
  const fallback = await policy(b, seed);
  const id = await create(b, {
    MultiRegion: true,
    Description: prefix + '-source',
    Tags: [{ TagKey: 'source', TagValue: prefix }],
    Policy: documentOf(await describe(b, seed), prefix + '-source'),
    ...(kind === 'external' ? external : {}),
  });
  if (kind === 'external') await install(b, id);
  if (kind === 'occupied') await replicate(b, dest, id, region);
  const m = await describe(b, id);
  const options = initial(kind, m, prefix);
  const before = await member(dest, id);
  const sourcePolicy = await policy(b, id),
    sourceTags = await tags(b, id);
  const r = await replicas();
  const call = r.replicateKey(e, id, region, options, ...scope);
  if (kind === 'occupied' || kind === 'lockout') {
    await refused(call, 'ReplicateKey');
    expect(await describe(b, id)).toEqual(m);
    expect(await member(dest, id)).toEqual(before);
    expect(Boolean(before)).toBe(kind === 'occupied');
    return;
  }
  expect(before).toBeUndefined();
  await call;
  await settled(dest, id, kind === 'external' ? 'PendingImport' : 'Enabled', 'REPLICA');
  const d = await settings(dest, id, options, fallback);
  const source = await describe(b, id);
  expect(r.replicationConfirmed(source, d)).toBe(true);
  expect(d.Arn).not.toEqual(source.Arn);
  expect(d.MultiRegionConfiguration?.PrimaryKey?.Arn).toEqual(source.Arn);
  expect(source.MultiRegionConfiguration?.ReplicaKeys).toContainEqual({ Region: region, Arn: d.Arn });
  expect((await member(b, id))?.KeyArn).toEqual(m.Arn);
  expect(source.Description).toEqual(m.Description);
  expect(await policy(b, id)).toEqual(sourcePolicy);
  expect(await tags(b, id)).toEqual(sourceTags);
}
async function promotion(ctx: Ctx, byStudio: boolean) {
  const { a, b, c, prefix, e, scope, replicas, api } = await request(ctx);
  const id = await pair(b, a, prefix);
  await replicate(b, c, id, C);
  const r = await replicas();
  if (byStudio) await r.updatePrimaryRegion(e, id, A, ...scope);
  else await b.updatePrimaryRegion({ KeyId: id, PrimaryRegion: A });
  const dest = await settled(a, id, 'Enabled', 'PRIMARY');
  const old = await settled(b, id, 'Enabled', 'REPLICA');
  const source = byStudio ? old : await (await api()).describeKey(e, id, ...scope);
  expect(source).toEqual(old);
  expect(r.promotionConfirmed(source!, dest)).toBe(true);
  for (const m of [source, await describe(c, id)]) {
    expect(m!.MultiRegionConfiguration?.PrimaryKey).toEqual({ Region: A, Arn: dest.Arn });
    expect(dest.MultiRegionConfiguration?.ReplicaKeys?.map((k) => k.Arn)).toContain(m!.Arn);
  }
}
async function detail(ctx: Ctx, replica: boolean) {
  const { a, b, prefix, e, scope, replicas, api, material } = await request(ctx);
  const id = replica ? await create(a, { MultiRegion: true, Description: prefix }) : await pair(b, a, prefix);
  if (replica) await replicate(a, b, id, B);
  const local = await describe(b, id),
    peer = await describe(a, id);
  const actual = (await (await api()).describeKey(e, id, ...scope))!;
  expect(actual).toEqual(local);
  const r = await replicas();
  expect(r.relatedKeys(actual)).toEqual([
    { keyId: id, region: replica ? A : B, arn: replica ? peer.Arn : local.Arn, role: 'primary' },
    { keyId: id, region: replica ? B : A, arn: replica ? local.Arn : peer.Arn, role: 'replica' },
  ]);
  expect(r.takesRegionalChange(actual)).toBe(!replica);
  if (replica) expect((await material()).isReplica(actual)).toBe(true);
}

test('studio.kms-request-create-generated-regional', async ({ ctx }) => {
  await make(ctx, 'generated');
});

test('studio.kms-request-create-external-regional', async ({ ctx }) => {
  await make(ctx, 'external');
});

test('studio.kms-request-create-multi-regional', async ({ ctx }) => {
  await make(ctx, 'multi');
});

test('studio.kms-request-create-external-multi-regional', async ({ ctx }) => {
  await make(ctx, 'external-multi');
});

test('studio.kms-request-create-description-regional', async ({ ctx }) => {
  await make(ctx, 'description');
});

test('studio.kms-request-create-tags-regional', async ({ ctx }) => {
  await make(ctx, 'tags');
});

test('studio.kms-request-create-policy-regional', async ({ ctx }) => {
  await make(ctx, 'policy');
});

test('studio.kms-request-create-bypass-regional', async ({ ctx }) => {
  await make(ctx, 'bypass');
});

test('studio.kms-request-create-combined-regional', async ({ ctx }) => {
  await make(ctx, 'combined');
});

test('studio.kms-request-create-lockout-regional', async ({ ctx }) => {
  await make(ctx, 'lockout');
});

test('studio.kms-request-replicate-minimal', async ({ ctx }) => {
  await copy(ctx, 'minimal');
});

test('studio.kms-request-replicate-description', async ({ ctx }) => {
  await copy(ctx, 'description');
});

test('studio.kms-request-replicate-tags', async ({ ctx }) => {
  await copy(ctx, 'tags');
});

test('studio.kms-request-replicate-policy', async ({ ctx }) => {
  await copy(ctx, 'policy');
});

test('studio.kms-request-replicate-bypass', async ({ ctx }) => {
  await copy(ctx, 'bypass');
});

test('studio.kms-request-replicate-combined', async ({ ctx }) => {
  await copy(ctx, 'combined');
});

test('studio.kms-request-replicate-external', async ({ ctx }) => {
  await copy(ctx, 'external');
});

test('studio.kms-request-replicate-lockout', async ({ ctx }) => {
  await copy(ctx, 'lockout');
});

test('studio.kms-request-replicate-occupied', async ({ ctx }) => {
  await copy(ctx, 'occupied');
});

test('studio.kms-request-regional-detail', async ({ ctx }) => {
  await detail(ctx, false);
});

test('studio.kms-request-describe-replica-regional', async ({ ctx }) => {
  await detail(ctx, true);
});

test('studio.kms-request-describe-promotion-regional', async ({ ctx }) => {
  await promotion(ctx, false);
});

test('studio.kms-request-promote-regional', async ({ ctx }) => {
  await promotion(ctx, true);
});

test('studio.kms-request-promote-disabled', async ({ ctx }) => {
  const { a, b, prefix, e, scope, replicas } = await request(ctx);
  const id = await pair(b, a, prefix);
  await a.disableKey({ KeyId: id });
  const before = [await describe(b, id), await describe(a, id)];
  expect(before[1]!.KeyState).toBe('Disabled');
  await refused((await replicas()).updatePrimaryRegion(e, id, A, ...scope), 'UpdatePrimaryRegion');
  expect([await describe(b, id), await describe(a, id)]).toEqual(before);
});

test('studio.kms-request-regional-missing', async ({ ctx }) => {
  const { a, b, e, scope, api } = await request(ctx);
  const id = await create(a);
  expect(await member(b, id)).toBeUndefined();
  expect(await (await api()).describeKey(e, id, ...scope)).toBeNull();
});

test('studio.kms-request-describe-algorithms-regional', async ({ ctx }) => {
  const { b, api, imports, e, scope } = await request(ctx);
  const r = await api(),
    im = await imports();
  for (const [KeySpec, KeyUsage] of [
    ['SYMMETRIC_DEFAULT', 'ENCRYPT_DECRYPT'],
    ['RSA_2048', 'SIGN_VERIFY'],
    ['ECC_NIST_P256', 'KEY_AGREEMENT'],
    ['HMAC_256', 'GENERATE_VERIFY_MAC'],
    ...(['ML_DSA_44', 'ML_DSA_65', 'ML_DSA_87'] as const).map((k) => [k, 'SIGN_VERIFY'] as const),
    ...(['ML_KEM_512', 'ML_KEM_768', 'ML_KEM_1024'] as const).map((k) => [k, 'ENCAPSULATE_DECAPSULATE'] as const),
  ] as const) {
    const id = await create(b, { KeySpec, KeyUsage, ...external, MultiRegion: true });
    const m = await describe(b, id),
      actual = (await r.describeKey(e, id, ...scope))!;
    expect(actual).toEqual(m);
    expect(r.returnedAlgorithms(actual).map((x) => x.algorithms)).toEqual(
      [
        m.EncryptionAlgorithms,
        m.SigningAlgorithms,
        m.MacAlgorithms,
        m.KeyAgreementAlgorithms,
        m.EncapsulationAlgorithms,
      ].filter((x) => x?.length),
    );
    if (KeySpec.startsWith('ML_'))
      expect(im.importRefusal(actual)).toBe('ImportKeyMaterial — Not implemented by the emulator.');
  }
});

test('studio.kms-request-describe-pending-regional', async ({ ctx }) => {
  const { b, e, scope, api, material, imports } = await request(ctx);
  const r = await api(),
    mat = await material(),
    im = await imports();
  const KeyId = await create(b, external);

  const m = (await r.describeKey(e, KeyId, ...scope))!;
  expect(m).toEqual(await describe(b, KeyId));
  expect(r.takesDescriptionAndDeletion(m.KeyState)).toBe(true);
  expect(im.importRefusal(m)).toBeUndefined();
  expect(im.importModes(m, [])).toContain('default');
  expect(mat.hasMaterialToDelete(m, [])).toBe(false);
});

test('studio.kms-request-describe-enabled-empty-regional', async ({ ctx }) => {
  const { b, e, scope, api, material } = await request(ctx);
  const r = await api(),
    mat = await material();
  const KeyId = await create(b, external);
  await b.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 8 });
  await b.cancelKeyDeletion({ KeyId });
  await b.enableKey({ KeyId });
  const m = (await r.describeKey(e, KeyId, ...scope))!;
  expect(m).toEqual(await describe(b, KeyId));
  expect(m.KeyState).toBe('Enabled');
  expect(m.CurrentKeyMaterialId).toBeUndefined();
  expect(mat.hasMaterialToDelete(m, [])).toBe(false);
});

test('studio.kms-request-describe-hmac-regional', async ({ ctx }) => {
  const { b, e, scope, api, material, imports } = await request(ctx);
  const r = await api(),
    mat = await material(),
    im = await imports();
  const KeyId = await create(b, hmac);
  await install(b, KeyId);
  const m = (await r.describeKey(e, KeyId, ...scope))!;
  expect(m).toEqual(await describe(b, KeyId));
  expect(mat.hasMaterialRecords(m)).toBe(false);
  expect(mat.hasMaterialToDelete(m, [])).toBe(true);
  expect(mat.deletableMaterials(m, [])).toEqual([]);
  expect(im.importModes(m, [])).toEqual(['default']);
});

test('studio.kms-request-describe-expiry-regional', async ({ ctx }) => {
  const { b, e, scope, api } = await request(ctx);
  const r = await api();
  const KeyId = await create(b, external);
  const until = future();
  await install(b, KeyId, fresh(), false, until);
  const m = (await r.describeKey(e, KeyId, ...scope))!;
  expect(m).toEqual(await describe(b, KeyId));
  expect(m.CurrentKeyMaterialId).toBeTruthy();
  expect(m.ValidTo).toEqual(until);
  expect(m.ExpirationModel).toBe('KEY_MATERIAL_EXPIRES');
});
