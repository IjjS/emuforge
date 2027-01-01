import { expect, test } from './support/request-check';

import { policyPresence, request } from './services/kms/regional-requests';
import { create, describe, pair, root, documentOf, policy, tags, external, rotations } from './services/kms/regional';

test('studio.kms-request-regional-alias-create', async ({ ctx }) => {
  const { b, prefix, e, scope, labels } = await request(ctx);
  const AliasName = 'alias/' + prefix,
    id = await create(b);

  await (await labels()).createAlias(e, AliasName, id, ...scope);
  const target = (await b.listAliases({})).Aliases?.find((a) => a.AliasName === AliasName);
  expect(target?.TargetKeyId).toEqual(id);
});

test('studio.kms-request-regional-alias-update', async ({ ctx }) => {
  const { b, prefix, e, scope, labels } = await request(ctx);
  const AliasName = 'alias/' + prefix,
    id = await create(b);
  await b.createAlias({ AliasName, TargetKeyId: id });
  const replacement = await create(b);
  await (await labels()).updateAlias(e, AliasName, replacement, ...scope);
  const target = (await b.listAliases({})).Aliases?.find((a) => a.AliasName === AliasName);
  expect(target?.TargetKeyId).toEqual(replacement);
});

test('studio.kms-request-regional-alias-delete', async ({ ctx }) => {
  const { b, prefix, e, scope, labels } = await request(ctx);
  const AliasName = 'alias/' + prefix,
    id = await create(b);
  await b.createAlias({ AliasName, TargetKeyId: id });

  await (await labels()).deleteAlias(e, AliasName, ...scope);
  const target = (await b.listAliases({})).Aliases?.find((a) => a.AliasName === AliasName);
  expect(target).toEqual(undefined);
});

test('studio.kms-request-regional-tag', async ({ ctx }) => {
  const { b, a, e, scope, prefix, labels } = await request(ctx);
  const id = await pair(b, a, prefix);
  const value = prefix;
  await (await labels()).tagKey(e, id, { name: prefix, value }, ...scope);
  expect(await tags(b, id)).toEqual([{ TagKey: prefix, TagValue: value }]);
  expect(await tags(a, id)).toEqual([]);
});

test('studio.kms-request-regional-tag-empty', async ({ ctx }) => {
  const { b, a, e, scope, prefix, labels } = await request(ctx);
  const id = await pair(b, a, prefix);
  const value = '';
  await (await labels()).tagKey(e, id, { name: prefix, value }, ...scope);
  expect(await tags(b, id)).toEqual([{ TagKey: prefix, TagValue: value }]);
  expect(await tags(a, id)).toEqual([]);
});

test('studio.kms-request-regional-untag', async ({ ctx }) => {
  const { b, prefix, e, scope, labels } = await request(ctx);
  const id = await create(b, { Tags: [{ TagKey: prefix, TagValue: 'remove' }] });
  expect(await tags(b, id)).toHaveLength(1);
  await (await labels()).untagKey(e, id, prefix, ...scope);
  expect(await tags(b, id)).toEqual([]);
});

test('studio.kms-request-regional-policy-present', async ({ ctx }) => {
  const { b, a, e, scope, prefix, access } = await request(ctx);
  const id = await pair(b, a, prefix);
  const peer = await policy(a, id);
  const api = await access();
  expect(await policyPresence(() => api.hasDefaultPolicy(e, id, ...scope))).toEqual(
    (await b.listKeyPolicies({ KeyId: id })).PolicyNames!.includes('default'),
  );
  expect(await policy(a, id)).toEqual(peer);
});

test('studio.kms-request-regional-policy-read', async ({ ctx }) => {
  const { b, a, e, scope, prefix, access } = await request(ctx);
  const id = await pair(b, a, prefix);
  const peer = await policy(a, id);
  await b.putKeyPolicy({ KeyId: id, PolicyName: 'default', Policy: documentOf(await describe(b, id), prefix) });
  const local = await policy(b, id);
  expect(local).not.toBe(peer);
  expect(await (await access()).getDefaultPolicy(e, id, ...scope)).toEqual(local);
  expect(await policy(a, id)).toEqual(peer);
});

test('studio.kms-request-regional-policy-write', async ({ ctx }) => {
  const { b, a, e, scope, prefix, access } = await request(ctx);
  const id = await pair(b, a, prefix);
  const peer = await policy(a, id);
  const doc = documentOf(await describe(b, id), prefix);
  await (await access()).putDefaultPolicy(e, id, doc, ...scope);
  expect(JSON.parse(await policy(b, id))).toEqual(JSON.parse(doc));
  expect(await policy(a, id)).toEqual(peer);
});

test('studio.kms-request-regional-revoke', async ({ ctx }) => {
  const { b, e, scope, access } = await request(ctx);
  const KeyId = await create(b),
    grantee = root(await describe(b, KeyId));
  const g = await b.createGrant({ KeyId, GranteePrincipal: grantee, Operations: ['Encrypt'] });
  expect(g.GrantId).toBeTruthy();
  await (await access()).revokeGrant(e, KeyId, g.GrantId!, ...scope);
  expect((await b.listGrants({ KeyId })).Grants ?? []).toEqual([]);
});

test('studio.kms-request-regional-grant-basic', async ({ ctx }) => {
  const { b, e, scope, access } = await request(ctx);
  const KeyId = await create(b),
    grantee = root(await describe(b, KeyId));
  // Compare the representation of an omitted name with the same direct grant on a separate key.
  const control = await create(b);
  await b.createGrant({
    KeyId: control,
    GranteePrincipal: grantee,
    Operations: ['Encrypt'],
  });
  const unnamed = (await b.listGrants({ KeyId: control })).Grants![0]!;
  await (await access()).createGrant(e, KeyId, { grantee, operations: ['Encrypt'] }, ...scope);
  const grants = (await b.listGrants({ KeyId })).Grants!;
  expect(grants).toHaveLength(1);
  const g = grants[0]!;
  expect([g.GranteePrincipal, g.Operations, g.Name, g.RetiringPrincipal]).toEqual([
    grantee,
    ['Encrypt'],
    unnamed.Name,
    undefined,
  ]);
});

test('studio.kms-request-regional-grant-named', async ({ ctx }) => {
  const { b, prefix, e, scope, access } = await request(ctx);
  const KeyId = await create(b),
    grantee = root(await describe(b, KeyId));
  await (await access()).createGrant(e, KeyId, { grantee, operations: ['Encrypt'], name: prefix }, ...scope);
  const grants = (await b.listGrants({ KeyId })).Grants!;
  expect(grants).toHaveLength(1);
  const g = grants[0]!;
  expect([g.GranteePrincipal, g.Operations, g.Name, g.RetiringPrincipal]).toEqual([
    grantee,
    ['Encrypt'],
    prefix,
    undefined,
  ]);
});

test('studio.kms-request-regional-grant-retiring', async ({ ctx }) => {
  const { b, e, scope, access } = await request(ctx);
  const KeyId = await create(b),
    grantee = root(await describe(b, KeyId));
  // Compare the representation of an omitted name with the same direct grant on a separate key.
  const control = await create(b);
  await b.createGrant({
    KeyId: control,
    GranteePrincipal: grantee,
    Operations: ['Encrypt'],
    RetiringPrincipal: grantee,
  });
  const unnamed = (await b.listGrants({ KeyId: control })).Grants![0]!;
  await (await access()).createGrant(e, KeyId, { grantee, operations: ['Encrypt'], retiring: grantee }, ...scope);
  const grants = (await b.listGrants({ KeyId })).Grants!;
  expect(grants).toHaveLength(1);
  const g = grants[0]!;
  expect([g.GranteePrincipal, g.Operations, g.Name, g.RetiringPrincipal]).toEqual([
    grantee,
    ['Encrypt'],
    unnamed.Name,
    grantee,
  ]);
});

test('studio.kms-request-regional-grant-both', async ({ ctx }) => {
  const { b, prefix, e, scope, access } = await request(ctx);
  const KeyId = await create(b),
    grantee = root(await describe(b, KeyId));
  await (
    await access()
  ).createGrant(e, KeyId, { grantee, operations: ['Encrypt'], name: prefix, retiring: grantee }, ...scope);
  const grants = (await b.listGrants({ KeyId })).Grants!;
  expect(grants).toHaveLength(1);
  const g = grants[0]!;
  expect([g.GranteePrincipal, g.Operations, g.Name, g.RetiringPrincipal]).toEqual([
    grantee,
    ['Encrypt'],
    prefix,
    grantee,
  ]);
});

test('studio.kms-request-regional-edit', async ({ ctx }) => {
  const { b, e, scope, prefix, life } = await request(ctx);
  const KeyId = await create(b, external);

  await (await life()).updateKeyDescription(e, KeyId, prefix, ...scope);
  const m = await describe(b, KeyId);
  expect(m.Description).toBe(prefix);
});

test('studio.kms-request-regional-clear', async ({ ctx }) => {
  const { b, e, scope, prefix, life } = await request(ctx);
  const KeyId = await create(b, { Description: prefix });

  await (await life()).updateKeyDescription(e, KeyId, '', ...scope);
  const m = await describe(b, KeyId);
  expect(m.Description ?? '').toBe('');
});

test('studio.kms-request-regional-schedule', async ({ ctx }) => {
  const { b, e, scope, life } = await request(ctx);
  const KeyId = await create(b, external);

  // Bracket the submitted date with two independent schedules for the same waiting period.
  async function referenceDate() {
    const control = await create(b, external);
    await b.scheduleKeyDeletion({ KeyId: control, PendingWindowInDays: 12 });
    return (await describe(b, control)).DeletionDate!.getTime();
  }
  const earliest = await referenceDate();
  await (await life()).scheduleKeyDeletion(e, KeyId, 12, ...scope);
  const latest = await referenceDate();
  const m = await describe(b, KeyId);
  expect(m.KeyState).toBe('PendingDeletion');
  expect(m.DeletionDate!.getTime()).toBeGreaterThanOrEqual(earliest);
  expect(m.DeletionDate!.getTime()).toBeLessThanOrEqual(latest);
});

test('studio.kms-request-regional-cancel', async ({ ctx }) => {
  const { b, e, scope, life } = await request(ctx);
  const KeyId = await create(b, external);
  await b.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 10 });

  await (await life()).cancelKeyDeletion(e, KeyId, ...scope);
  const m = await describe(b, KeyId);
  expect(m.KeyState).toBe('Disabled');
  expect(m.DeletionDate).toBeUndefined();
});

test('studio.kms-request-regional-enable', async ({ ctx }) => {
  const { b, e, scope, life } = await request(ctx);
  const KeyId = await create(b, external);
  await b.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 10 });
  await b.cancelKeyDeletion({ KeyId });
  expect((await describe(b, KeyId)).KeyState).toBe('Disabled');
  await (await life()).enableKey(e, KeyId, ...scope);
  const m = await describe(b, KeyId);
  expect(m.KeyState).toBe('Enabled');
  expect(m.CurrentKeyMaterialId).toBeUndefined();
});

test('studio.kms-request-regional-disable', async ({ ctx }) => {
  const { b, e, scope, life } = await request(ctx);
  const KeyId = await create(b, {});

  await (await life()).disableKey(e, KeyId, ...scope);
  const m = await describe(b, KeyId);
  expect(m.KeyState).toBe('Disabled');
});

test('studio.kms-request-regional-rotation-on', async ({ ctx }) => {
  const { b, e, scope, rotation } = await request(ctx);
  const KeyId = await create(b);

  await (await rotation()).changeKeyRotation(e, KeyId, 'enable', ...scope);
  expect((await b.getKeyRotationStatus({ KeyId })).KeyRotationEnabled).toBe(true);
});

test('studio.kms-request-regional-rotation-off', async ({ ctx }) => {
  const { b, e, scope, rotation } = await request(ctx);
  const KeyId = await create(b);
  await b.enableKeyRotation({ KeyId });
  await (await rotation()).changeKeyRotation(e, KeyId, 'disable', ...scope);
  expect((await b.getKeyRotationStatus({ KeyId })).KeyRotationEnabled).toBe(false);
});

test('studio.kms-request-regional-rotate', async ({ ctx }) => {
  const { b, e, scope, rotation } = await request(ctx);
  const KeyId = await create(b);

  await (await rotation()).changeKeyRotation(e, KeyId, 'rotate', ...scope);
  await expect.poll(async () => (await rotations(b, KeyId)).length, { timeout: 30000 }).toBe(1);
});

test('studio.kms-request-regional-rotation-status', async ({ ctx }) => {
  const { b, e, scope, rotation } = await request(ctx);
  const KeyId = await create(b);
  await b.enableKeyRotation({ KeyId });
  const r = await (await rotation()).getKeyRotationStatus(e, KeyId, ...scope);
  const d = await b.getKeyRotationStatus({ KeyId });
  expect([r.KeyRotationEnabled, r.NextRotationDate]).toEqual([d.KeyRotationEnabled, d.NextRotationDate]);
});
