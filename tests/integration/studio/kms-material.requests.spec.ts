import { expect, test } from './support/request-check';
import type { Ctx } from './support/check';
import { request, refused } from './services/kms/regional-requests';
import { A, create, describe, external, hmac, rotate, rotations, inventory } from './services/kms/regional';
import { fresh, install, versions } from './services/kms/packages';
import { replicaFixture } from './services/kms/replica-material';

async function readAll(f: Awaited<ReturnType<typeof request>>, id: string) {
  const mat = await f.material();
  const rows = [];
  let marker: string | undefined;
  do {
    const page = await mat.listKeyMaterials(f.e, id, marker, ...f.scope);
    rows.push(...page.items);
    marker = page.next;
  } while (marker);
  const direct = await inventory(f.b, id);
  expect(rows).toEqual(direct.materials);
  return { metadata: direct.metadata, materials: rows };
}
async function readReplica(ctx: Ctx, kind: string) {
  const f = await request(ctx),
    im = await f.imports(),
    mat = await f.material();
  const pair = await replicaFixture(f.a, f.b);
  const { id, next } = pair;
  let expected;
  if (kind === 'aligned') {
    expected = await install(f.a, id, next, true);
    await install(f.b, id, next, true);
  } else {
    expected = (await pair.advance(kind !== 'behind', kind === 'behind')).target;
    if (kind === 'sync') await install(f.b, id, next);
  }
  const local = await readAll(f, id),
    primary = await inventory(f.a, id);
  expect(mat.materialToRotateTo(local.metadata, local.materials)).toBeUndefined();
  if (kind === 'sync') {
    expect(im.syncedMaterial(local, primary)).toBe(expected);
    expect(
      local.materials
        .filter((x) => x.KeyMaterialId === expected)
        .map((x) => x.KeyMaterialState)
        .sort(),
    ).toEqual(['CURRENT', 'PENDING_ROTATION']);
    return;
  }
  const action = kind === 'aligned' ? 'wait' : kind === 'behind' ? 'stage' : 'sync';
  expect(im.replicaImport(local, primary)).toMatchObject({
    action,
    target: { region: A, materialId: expected, state: kind === 'aligned' ? 'PENDING_ROTATION' : 'CURRENT' },
  });
}
async function staged(ctx: Ctx) {
  const f = await request(ctx);
  const id = await create(f.b, { ...external, MultiRegion: true });
  const original = await install(f.b, id);
  const target = (await install(f.b, id, fresh(), true))!;
  expect(target).toBeTruthy();
  expect(target).not.toEqual(original);
  const before = await rotations(f.b, id);
  return { f, id, original, target, before };
}

test('studio.kms-request-materials-sync', async ({ ctx }) => {
  await readReplica(ctx, 'sync');
});

test('studio.kms-request-materials-aligned', async ({ ctx }) => {
  await readReplica(ctx, 'aligned');
});

test('studio.kms-request-materials-behind', async ({ ctx }) => {
  await readReplica(ctx, 'behind');
});

test('studio.kms-request-materials-behind-staged', async ({ ctx }) => {
  await readReplica(ctx, 'behind-staged');
});

test('studio.kms-request-materials-staged', async ({ ctx }) => {
  const { f, id, target } = await staged(ctx);
  const { metadata, materials } = await readAll(f, id);
  const mat = await f.material();
  expect(mat.isExternal(metadata)).toBe(true);
  expect(mat.materialToRotateTo(metadata, materials)).toBe(target);
});

test('studio.kms-request-materials-completed', async ({ ctx }) => {
  const { f, id, original, target, before } = await staged(ctx);
  await rotate(f.b, id);
  const mat = await f.material();
  const { metadata, materials } = await readAll(f, id);
  const completed = await rotations(f.b, id);
  expect(metadata.CurrentKeyMaterialId).toBe(target);
  expect(materials).toContainEqual(
    expect.objectContaining({ KeyMaterialId: original, KeyMaterialState: 'NON_CURRENT' }),
  );
  expect(mat.materialRotationConfirmed(target, before, { metadata, materials, completed })).toBe(true);
  expect(mat.materialToRotateTo(metadata, materials)).toBeUndefined();
});

test('studio.kms-request-external-rotate', async ({ ctx }) => {
  const { f, id, original, target, before } = await staged(ctx);
  await (await f.rotation()).changeKeyRotation(f.e, id, 'rotate', ...f.scope);
  await expect
    .poll(async () => (await rotations(f.b, id)).map((x) => x.KeyMaterialId), { timeout: 30000 })
    .toContain(target);
  const mat = await f.material();
  const { metadata, materials } = await inventory(f.b, id);
  const completed = await rotations(f.b, id);
  expect(metadata.CurrentKeyMaterialId).toBe(target);
  expect(materials).toContainEqual(
    expect.objectContaining({ KeyMaterialId: original, KeyMaterialState: 'NON_CURRENT' }),
  );
  expect(mat.materialRotationConfirmed(target, before, { metadata, materials, completed })).toBe(true);
  expect(mat.materialToRotateTo(metadata, materials)).toBeUndefined();
});

test('studio.kms-request-external-rotate-stale', async ({ ctx }) => {
  const { f, id, target } = await staged(ctx);
  await rotate(f.b, id);
  const before = await inventory(f.b, id),
    completed = await rotations(f.b, id);
  expect(before.metadata.CurrentKeyMaterialId).toBe(target);
  await refused((await f.rotation()).changeKeyRotation(f.e, id, 'rotate', ...f.scope), 'RotateKeyOnDemand');
  expect(await inventory(f.b, id)).toEqual(before);
  expect(await rotations(f.b, id)).toEqual(completed);
});

test('studio.kms-request-external-status', async ({ ctx }) => {
  const { f, id } = await staged(ctx);
  await rotate(f.b, id);
  const { $metadata: ignored, ...actual } = await (await f.rotation()).getKeyRotationStatus(f.e, id, ...f.scope);
  const { $metadata: direct, ...expected } = await f.b.getKeyRotationStatus({ KeyId: id });
  expect(actual).toEqual(expected);
  expect((await f.material()).isExternal(await describe(f.b, id))).toBe(true);
});

test('studio.kms-request-material-delete-key', async ({ ctx }) => {
  const f = await request(ctx),
    id = await create(f.b, hmac);
  await install(f.b, id);
  expect((await describe(f.b, id)).KeyState).toBe('Enabled');
  await (await f.material()).deleteImportedKeyMaterial(f.e, id, undefined, ...f.scope);
  const m = await describe(f.b, id);
  expect(m.KeyState).toBe('PendingImport');
  expect(m.CurrentKeyMaterialId).toBeUndefined();
});

test('studio.kms-request-material-delete-current', async ({ ctx }) => {
  const f = await request(ctx);
  const id = await versions(f.b, 1);

  const before = await inventory(f.b, id);
  expect(before.metadata.KeyState).toBe('Enabled');
  const target = before.materials.find((x) => x.KeyMaterialState === 'CURRENT')!.KeyMaterialId;
  expect(target).toBeTruthy();
  await (await f.material()).deleteImportedKeyMaterial(f.e, id, target, ...f.scope);
  const { metadata, materials } = await inventory(f.b, id);
  expect(metadata.KeyState).toBe('PendingImport');
  expect(metadata.CurrentKeyMaterialId).toBeUndefined();
  expect(materials.map((x) => x.KeyMaterialId)).not.toContain(target);
  expect(materials.some((x) => x.ImportState === 'IMPORTED')).toBe(false);
});

test('studio.kms-request-material-delete-older', async ({ ctx }) => {
  const f = await request(ctx);
  const id = await versions(f.b, 2);

  const before = await inventory(f.b, id);
  expect(before.metadata.KeyState).toBe('Enabled');
  const target = before.materials.find((x) => x.KeyMaterialState === 'NON_CURRENT')!.KeyMaterialId;
  expect(target).toBeTruthy();
  await (await f.material()).deleteImportedKeyMaterial(f.e, id, target, ...f.scope);
  const { metadata, materials } = await inventory(f.b, id);
  expect(metadata.KeyState).toBe('Enabled');
  expect(metadata.CurrentKeyMaterialId).toBe(before.metadata.CurrentKeyMaterialId);
  expect(materials.map((x) => x.KeyMaterialId)).not.toContain(target);

  const control = await versions(f.b, 2);
  const prior = await inventory(f.b, control);
  const older = prior.materials.find((x) => x.KeyMaterialState === 'NON_CURRENT')!.KeyMaterialId;
  expect(older).toBeTruthy();
  await f.b.deleteImportedKeyMaterial({ KeyId: control, KeyMaterialId: older });
  const expected = await inventory(f.b, control);
  expect(expected.metadata.CurrentKeyMaterialId).toBe(prior.metadata.CurrentKeyMaterialId);
  // Preserve every row. Compare each version relative to its own key, including absent IDs.
  function remaining(rows: typeof materials, current: string | undefined) {
    expect(current).toBeTruthy();
    return rows.map((row) => ({
      version: row.KeyMaterialId === current ? 'current' : row.KeyMaterialId,
      state: row.KeyMaterialState,
      imported: row.ImportState,
      expiration: row.ExpirationModel,
      description: row.KeyMaterialDescription,
    }));
  }
  expect(remaining(materials, metadata.CurrentKeyMaterialId)).toEqual(
    remaining(expected.materials, expected.metadata.CurrentKeyMaterialId),
  );
});

test('studio.kms-request-material-delete-disabled', async ({ ctx }) => {
  const f = await request(ctx);
  const id = await versions(f.b, 1);
  await f.b.disableKey({ KeyId: id });
  const before = await inventory(f.b, id);
  expect(before.metadata.KeyState).toBe('Disabled');
  const target = before.materials.find((x) => x.KeyMaterialState === 'CURRENT')!.KeyMaterialId;
  expect(target).toBeTruthy();
  await (await f.material()).deleteImportedKeyMaterial(f.e, id, target, ...f.scope);
  const { metadata, materials } = await inventory(f.b, id);
  expect(metadata.KeyState).toBe('PendingImport');
  expect(metadata.CurrentKeyMaterialId).toBeUndefined();
  expect(materials.map((x) => x.KeyMaterialId)).not.toContain(target);
  expect(materials.some((x) => x.ImportState === 'IMPORTED')).toBe(false);
});

test('studio.kms-request-material-delete-replica', async ({ ctx }) => {
  const f = await request(ctx);
  const id = (await replicaFixture(f.a, f.b)).id;
  const peer = await inventory(f.a, id);
  const before = await inventory(f.b, id);
  expect(before.metadata.KeyState).toBe('Enabled');
  const target = before.materials.find((x) => x.KeyMaterialState === 'CURRENT')!.KeyMaterialId;
  expect(target).toBeTruthy();
  await (await f.material()).deleteImportedKeyMaterial(f.e, id, target, ...f.scope);
  const { metadata, materials } = await inventory(f.b, id);
  expect(metadata.KeyState).toBe('PendingImport');
  expect(metadata.CurrentKeyMaterialId).toBeUndefined();
  expect(materials.map((x) => x.KeyMaterialId)).not.toContain(target);
  expect(materials.some((x) => x.ImportState === 'IMPORTED')).toBe(false);
  expect(await inventory(f.a, id)).toEqual(peer);
});
