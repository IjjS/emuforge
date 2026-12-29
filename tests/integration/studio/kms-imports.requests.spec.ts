import { expect, test } from './support/request-check';
import type { Ctx } from './support/check';
import { request } from './services/kms/regional-requests';
import { A, create, describe, external, hmac, rotations, inventory } from './services/kms/regional';
import { fresh, future, install, prepare } from './services/kms/packages';
import { replicaFixture } from './services/kms/replica-material';
import { isDeepStrictEqual } from 'node:util';
type Fixture = Awaited<ReturnType<typeof request>>;
type Target = Parameters<Awaited<ReturnType<Fixture['imports']>>['importKeyMaterial']>[3];
async function send(
  f: Fixture,
  id: string,
  bytes: ReturnType<typeof fresh>,
  target: Target = { mode: 'default' },
  validTo?: Date,
) {
  const p = await prepare(f.b, id, bytes);
  const r = await (
    await f.imports()
  )
    .importKeyMaterial(
      f.e,
      id,
      p,
      target,
      validTo ? { model: 'KEY_MATERIAL_EXPIRES', validTo } : { model: 'KEY_MATERIAL_DOES_NOT_EXPIRE' },
      ...f.scope,
    )
    .catch(() => {
      throw new Error('Studio import was refused');
    });
  const m = await describe(f.b, id);
  expect(m.KeyState).toBe('Enabled');
  expect(m.Arn).toBeTruthy();
  expect(r.keyId).toBe(m.Arn);
  return { m, returned: r.materialId };
}
async function ordinary(ctx: Ctx, kind: string) {
  const f = await request(ctx);
  const bytes = fresh(),
    id = await create(f.b, kind === 'hmac' ? hmac : external);
  let original;
  if (kind === 'recovery' || kind === 'expiry-clear') {
    await install(f.b, id, bytes, false, kind === 'expiry-clear' ? future() : undefined);
    original = (await describe(f.b, id)).CurrentKeyMaterialId;
    expect(original).toBeTruthy();
    if (kind === 'recovery') await f.b.deleteImportedKeyMaterial({ KeyId: id });
    const before = await describe(f.b, id);
    if (kind === 'recovery') expect(before.KeyState).toBe('PendingImport');
    else expect(before.ValidTo).toBeTruthy();
  }
  const validTo = kind === 'expiring-default' ? future() : undefined;
  const { m, returned } = await send(f, id, bytes, { mode: 'default' }, validTo);
  expect(m.ValidTo).toEqual(validTo);
  expect(m.ExpirationModel).toEqual(validTo ? 'KEY_MATERIAL_EXPIRES' : 'KEY_MATERIAL_DOES_NOT_EXPIRE');
  if (kind === 'hmac') {
    expect(m.KeySpec).toBe('HMAC_256');
    expect(returned).toEqual(m.CurrentKeyMaterialId);
    return;
  }
  expect(m.CurrentKeyMaterialId).toBeTruthy();
  expect(returned).toEqual(m.CurrentKeyMaterialId);
  if (kind === 'recovery' || kind === 'expiry-clear') expect(returned).toBe(original);
  expect(await rotations(f.b, id, true)).toContainEqual(
    expect.objectContaining({ KeyMaterialId: returned, KeyMaterialState: 'CURRENT' }),
  );
}
async function explicit(ctx: Ctx, mode: 'new' | 'existing', expires: boolean, described: boolean) {
  const f = await request(ctx),
    id = await create(f.b, external),
    bytes = fresh();
  const validTo = expires ? future() : undefined;
  const existing = mode === 'existing';
  if (existing || described)
    await install(f.b, id, existing ? bytes : fresh(), false, existing && !expires ? future() : undefined);
  const before = await inventory(f.b, id);
  const original = before.metadata.CurrentKeyMaterialId;
  if (existing) {
    expect(before.materials[0]!.KeyMaterialId).toBe(original);
    expect(Boolean(before.materials[0]!.ValidTo)).toBe(!expires);
  }
  const target: Target = existing
    ? { mode: 'existing', materialId: original!, ...(described ? { description: f.prefix } : {}) }
    : { mode: 'new', description: described ? f.prefix : '' };
  const { m, returned } = await send(f, id, bytes, target, validTo);
  const pending = !existing && described;
  expect(returned).toBeTruthy();
  if (existing) expect(returned).toBe(original);
  if (pending) expect(returned).not.toBe(original);
  expect(m.CurrentKeyMaterialId).toBe(pending ? original : returned);
  const rows = await rotations(f.b, id, true);
  const row = rows.find((x) => x.KeyMaterialId === returned)!;
  expect(row.KeyMaterialState).toBe(pending ? 'PENDING_ROTATION' : 'CURRENT');
  expect(row.ValidTo).toEqual(validTo);
  expect(row.ExpirationModel).toBe(expires ? 'KEY_MATERIAL_EXPIRES' : 'KEY_MATERIAL_DOES_NOT_EXPIRE');
  expect(row.KeyMaterialDescription ?? '').toBe(described ? f.prefix : '');
}
async function regionalImport(ctx: Ctx, kind: string) {
  const f = await request(ctx),
    im = await f.imports();
  const sync = kind.startsWith('sync');
  const pair = await replicaFixture(f.a, f.b, sync || kind === 'replica-reimport');
  const { id, read } = pair;
  const next = kind === 'sync-next';
  const pending = sync ? (await pair.advance(true, next)).pending : undefined;
  const prior = await read();
  if (sync || kind === 'replica-reimport')
    expect(im.replicaImport(prior.replica, prior.primary).action).toBe(sync ? 'sync' : 'reimport');
  else expect(prior.replica.metadata.KeyState).toBe('PendingImport');
  const validTo = kind === 'expiring-replica' ? future() : undefined;
  const { m, returned } = await send(f, id, sync ? pair.next : pair.original, { mode: 'default' }, validTo);
  const { primary, replica } = await read();
  expect(primary).toEqual(prior.primary);
  expect(returned).toBeTruthy();
  expect(m.ValidTo).toEqual(validTo);
  expect(m.CurrentKeyMaterialId).toBe(primary.metadata.CurrentKeyMaterialId);
  expect(im.syncedMaterial(replica, primary)).toEqual(returned);
  if (sync) {
    expect(
      replica.materials
        .filter((x) => x.KeyMaterialId === returned)
        .map((x) => x.KeyMaterialState)
        .sort(),
    ).toEqual(['CURRENT', 'PENDING_ROTATION']);
    expect(await rotations(f.b, id)).toEqual([]);
    expect((await rotations(f.a, id)).map((x) => x.KeyMaterialId)).toContain(returned);
    if (next)
      expect(im.replicaImport(replica, primary)).toMatchObject({ action: 'stage', target: { materialId: pending } });
  }
}
async function stage(ctx: Ctx, kind: string) {
  const f = await request(ctx),
    im = await f.imports();
  const pair = await replicaFixture(f.a, f.b);
  const { id, read } = pair;
  const current = kind === 'stage-current',
    wrong = kind === 'stage-wrong';
  const target = current ? (await pair.advance(false, true)).target : await install(f.a, id, pair.next, true);
  const displaced = kind === 'stage-replace' ? await install(f.b, id, fresh(), true) : undefined;
  const before = await read();
  const action = im.replicaImport(before.replica, before.primary);
  if (action.action !== 'stage') throw new Error('Expected a staging target');
  expect(action.target).toEqual({ region: A, materialId: target, state: current ? 'CURRENT' : 'PENDING_ROTATION' });
  expect(action.displaced).toEqual(displaced ? [displaced] : []);
  const { returned } = await send(f, id, wrong ? fresh() : pair.next, { mode: 'new', description: '' });
  const { primary, replica } = await read();
  expect(primary).toEqual(before.primary);
  expect(replica.metadata.CurrentKeyMaterialId).toEqual(before.replica.metadata.CurrentKeyMaterialId);
  expect(
    replica.materials.filter((x) => x.KeyMaterialState === 'PENDING_ROTATION').map((x) => x.KeyMaterialId),
  ).toEqual([returned]);
  expect(returned === target).toBe(!wrong);
  expect(im.stagingConfirmed(action.target, replica, primary)).toBe(!wrong);
  expect(im.replicaImport(replica, primary).action).toBe(wrong ? 'stage' : current ? 'sync' : 'wait');
}
async function refusal(ctx: Ctx, kind: string) {
  const f = await request(ctx),
    im = await f.imports();
  const replica = kind === 'replica-mismatch',
    unsupported = kind === 'unsupported';
  const id = replica ? (await replicaFixture(f.a, f.b, false)).id : await create(f.b, external);
  if (kind === 'mismatch' || kind === 'existing-mismatch') await install(f.b, id);
  const prior = await inventory(f.b, id);
  const peer = replica ? await inventory(f.a, id) : undefined;
  const p = await prepare(f.b, id, fresh(), unsupported);
  if (kind === 'token') p.importToken = (await prepare(f.b, await create(f.b, external))).importToken;
  const target: Target =
    kind === 'existing-mismatch'
      ? { mode: 'existing', materialId: prior.materials[0]!.KeyMaterialId! }
      : { mode: 'default' };
  const expected = unsupported
    ? { kind: 'not-implemented', operation: 'ImportKeyMaterial' }
    : { kind: 'other', operation: 'ImportKeyMaterial', code: 'Check the files, key and Region.' };
  const sanitized = await im
    .importKeyMaterial(f.e, id, p, target, { model: 'KEY_MATERIAL_DOES_NOT_EXPIRE' }, ...f.scope)
    .then(
      () => false,
      (err) =>
        isDeepStrictEqual(err?.failure, expected) && err.message === 'ImportKeyMaterial failed: ' + expected.kind + '.',
    );
  expect(sanitized, 'only the fixed failure is exposed').toBe(true);
  expect(await inventory(f.b, id)).toEqual(prior);
  if (peer) expect(await inventory(f.a, id)).toEqual(peer);
}

test('studio.kms-request-import-first', async ({ ctx }) => {
  await ordinary(ctx, 'first');
});

test('studio.kms-request-import-hmac', async ({ ctx }) => {
  await ordinary(ctx, 'hmac');
});

test('studio.kms-request-import-recovery', async ({ ctx }) => {
  await ordinary(ctx, 'recovery');
});

test('studio.kms-request-import-expiry-clear', async ({ ctx }) => {
  await ordinary(ctx, 'expiry-clear');
});

test('studio.kms-request-import-replica-first', async ({ ctx }) => {
  await regionalImport(ctx, 'replica-first');
});

test('studio.kms-request-import-replica-reimport', async ({ ctx }) => {
  await regionalImport(ctx, 'replica-reimport');
});

test('studio.kms-request-import-sync', async ({ ctx }) => {
  await regionalImport(ctx, 'sync');
});

test('studio.kms-request-import-sync-next', async ({ ctx }) => {
  await regionalImport(ctx, 'sync-next');
});

test('studio.kms-request-import-expiring-default', async ({ ctx }) => {
  await ordinary(ctx, 'expiring-default');
});

test('studio.kms-request-import-expiring-replica', async ({ ctx }) => {
  await regionalImport(ctx, 'expiring-replica');
});

test('studio.kms-request-import-new-never', async ({ ctx }) => {
  await explicit(ctx, 'new', false, false);
});

test('studio.kms-request-import-new-never-described', async ({ ctx }) => {
  await explicit(ctx, 'new', false, true);
});

test('studio.kms-request-import-new-expires', async ({ ctx }) => {
  await explicit(ctx, 'new', true, false);
});

test('studio.kms-request-import-new-expires-described', async ({ ctx }) => {
  await explicit(ctx, 'new', true, true);
});

test('studio.kms-request-import-existing-never', async ({ ctx }) => {
  await explicit(ctx, 'existing', false, false);
});

test('studio.kms-request-import-existing-never-described', async ({ ctx }) => {
  await explicit(ctx, 'existing', false, true);
});

test('studio.kms-request-import-existing-expires', async ({ ctx }) => {
  await explicit(ctx, 'existing', true, false);
});

test('studio.kms-request-import-existing-expires-described', async ({ ctx }) => {
  await explicit(ctx, 'existing', true, true);
});

test('studio.kms-request-import-replace', async ({ ctx }) => {
  const f = await request(ctx),
    id = await create(f.b, external);
  const current = await install(f.b, id),
    old = await install(f.b, id, fresh(), true);
  expect((await rotations(f.b, id, true)).map((x) => x.KeyMaterialId)).toContain(old);
  const { m, returned } = await send(f, id, fresh(), { mode: 'new', description: '' });
  expect(returned).toBeTruthy();
  expect(returned).not.toEqual(old);
  expect(m.CurrentKeyMaterialId).toBe(current);
  expect((await rotations(f.b, id, true)).map((x) => [x.KeyMaterialState, x.KeyMaterialId])).toEqual([
    ['CURRENT', current],
    ['PENDING_ROTATION', returned],
  ]);
});

test('studio.kms-request-import-stage', async ({ ctx }) => {
  await stage(ctx, 'stage');
});

test('studio.kms-request-import-stage-current', async ({ ctx }) => {
  await stage(ctx, 'stage-current');
});

test('studio.kms-request-import-stage-wrong', async ({ ctx }) => {
  await stage(ctx, 'stage-wrong');
});

test('studio.kms-request-import-stage-replace', async ({ ctx }) => {
  await stage(ctx, 'stage-replace');
});

test('studio.kms-request-import-refused-token', async ({ ctx }) => {
  await refusal(ctx, 'token');
});

test('studio.kms-request-import-refused-mismatch', async ({ ctx }) => {
  await refusal(ctx, 'mismatch');
});

test('studio.kms-request-import-refused-existing-mismatch', async ({ ctx }) => {
  await refusal(ctx, 'existing-mismatch');
});

test('studio.kms-request-import-refused-replica-mismatch', async ({ ctx }) => {
  await refusal(ctx, 'replica-mismatch');
});

test('studio.kms-request-import-refused-unsupported', async ({ ctx }) => {
  await refusal(ctx, 'unsupported');
});
