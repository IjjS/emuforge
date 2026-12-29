import { expect, test } from './support/request-check';
import type { Ctx } from './support/check';
import { request } from './services/kms/regional-requests';
import { B, create, describe, root, rotate } from './services/kms/regional';
import { versions } from './services/kms/packages';

import type { KMS, AliasListEntry } from '@aws-sdk/client-kms';
async function populate(b: KMS, prefix: string, count: number) {
  await b.listAliases({});
  for (let i = 0; i < count; i++) {
    const Description = prefix + '-' + i;
    const TargetKeyId = await create(b, { Description });
    await b.createAlias({ TargetKeyId, AliasName: 'alias/' + Description });
  }
}
async function keys(ctx: Ctx, next: boolean) {
  const { b, e, scope, api, prefix } = await request(ctx);
  await populate(b, prefix, 25);
  const first = await b.listKeys({ Limit: 20 });
  expect(first.NextMarker).toBeTruthy();
  const Marker = next ? first.NextMarker : undefined;
  const page = next ? await b.listKeys({ Limit: 20, Marker }) : first;
  const items = [];
  let managed = false;
  for (const { KeyId } of page.Keys!) {
    const m = await describe(b, KeyId!);
    if (m.KeyManager === 'AWS') {
      managed = true;
      continue;
    }
    const aliases = (await b.listAliases({ KeyId })).Aliases!.map((a) => a.AliasName);
    items.push({ id: KeyId, aliases, description: m.Description, state: m.KeyState });
  }
  if (!next) expect(managed).toBe(true);
  expect(items.length).toBeGreaterThan(0);
  expect(await (await api()).listCustomerKeys(e, Marker, ...scope)).toEqual({ items, next: page.NextMarker });
}
async function grants(ctx: Ctx, next: boolean) {
  const { b, prefix, e, scope, access } = await request(ctx);
  const KeyId = await create(b),
    GranteePrincipal = root(await describe(b, KeyId));
  for (let i = 0; i < 21; i++)
    await b.createGrant({ KeyId, GranteePrincipal, Name: prefix + '-' + i, Operations: ['Encrypt'] });
  const first = await b.listGrants({ KeyId, Limit: 20 });
  expect(first.NextMarker).toBeTruthy();
  const Marker = next ? first.NextMarker : undefined;
  const page = next ? await b.listGrants({ KeyId, Limit: 20, Marker }) : first;
  expect(await (await access()).listGrants(e, KeyId, Marker, ...scope)).toEqual({
    next: page.NextMarker,
    items: page.Grants!.map((g) => ({ id: g.GrantId, grantee: g.GranteePrincipal, operations: g.Operations })),
  });
}
async function materials(ctx: Ctx, next: boolean) {
  const { b, e, scope, material } = await request(ctx);
  const KeyId = await versions(b, 3);
  const input = { KeyId, IncludeKeyMaterial: 'ALL_KEY_MATERIAL', Limit: 2 } as const;
  const first = await b.listKeyRotations(input);
  expect(first.NextMarker).toBeTruthy();
  const Marker = next ? first.NextMarker : undefined;
  const page = next ? await b.listKeyRotations({ ...input, Marker }) : first;
  expect(await (await material()).listKeyMaterials(e, KeyId, Marker, ...scope)).toEqual({
    items: page.Rotations,
    next: page.NextMarker,
  });
}
async function choices(ctx: Ctx, next: boolean) {
  const { b, e, s, prefix, targets } = await request(ctx);
  await populate(b, prefix, next ? 110 : 55);
  await create(b, { KeySpec: 'RSA_2048', KeyUsage: 'SIGN_VERIFY' });
  await create(b, { KeySpec: 'RSA_2048', KeyUsage: 'ENCRYPT_DECRYPT' });
  await b.scheduleKeyDeletion({ KeyId: await create(b), PendingWindowInDays: 10 });
  await b.disableKey({ KeyId: await create(b) });
  const first = await b.listAliases({});
  expect(first.NextMarker).toBeTruthy();
  const aliases: AliasListEntry[] = [...first.Aliases!];
  let Marker = first.NextMarker;
  while (Marker) {
    const p = await b.listAliases({ Marker });
    aliases.push(...p.Aliases!);
    Marker = p.NextMarker;
  }
  const target = aliases.slice(first.Aliases!.length).find((a) => a.AliasName?.startsWith('alias/' + prefix))!;
  const present = await describe(b, target.TargetKeyId!);
  const source = (await targets()).aliasTargetChoices(e, target.AliasName!, B);
  const opening = await source.read(e, '', undefined, s);
  let direct = await b.listKeys({});
  expect(opening.next).toEqual(direct.NextMarker);
  if (next) {
    expect(direct.NextMarker).toBeTruthy();
    direct = await b.listKeys({ Marker: direct.NextMarker });
  }
  const result = next ? await opening.readNext!(s) : opening;
  const items = [];
  for (const { KeyId } of direct.Keys!) {
    const m = await describe(b, KeyId!);
    if (
      m.KeyManager !== 'CUSTOMER' ||
      m.KeyState === 'PendingDeletion' ||
      m.KeyId === present.KeyId ||
      m.KeyUsage !== present.KeyUsage ||
      m.KeySpec !== present.KeySpec
    )
      continue;
    items.push({
      id: KeyId,
      arn: m.Arn,
      aliases: aliases.filter((a) => a.TargetKeyId === KeyId).map((a) => a.AliasName),
      spec: m.KeySpec,
      state: m.KeyState,
      description: m.Description || undefined,
    });
  }
  expect(items.length).toBeGreaterThan(0);
  expect(result.items).toEqual(items);
  expect(result.next).toEqual(direct.NextMarker);
}

test('studio.kms-request-regional-keys', async ({ ctx }) => {
  await keys(ctx, false);
});

test('studio.kms-request-regional-keys-next', async ({ ctx }) => {
  await keys(ctx, true);
});

test('studio.kms-request-regional-grants', async ({ ctx }) => {
  await grants(ctx, false);
});

test('studio.kms-request-regional-grants-next', async ({ ctx }) => {
  await grants(ctx, true);
});

test('studio.kms-request-regional-materials', async ({ ctx }) => {
  await materials(ctx, false);
});

test('studio.kms-request-regional-materials-next', async ({ ctx }) => {
  await materials(ctx, true);
});

test('studio.kms-request-regional-targets', async ({ ctx }) => {
  await choices(ctx, false);
});

test('studio.kms-request-regional-targets-next', async ({ ctx }) => {
  await choices(ctx, true);
});

test('studio.kms-request-regional-aliases', async ({ ctx }) => {
  const { b, prefix, e, scope, api } = await request(ctx);
  const KeyId = await create(b);
  for (const suffix of ['one', 'two'])
    await b.createAlias({ AliasName: 'alias/' + prefix + suffix, TargetKeyId: KeyId });
  const page = await b.listAliases({ KeyId });
  expect(await (await api()).listKeyAliases(e, KeyId, undefined, ...scope)).toEqual({
    items: page.Aliases!.filter((a) => a.TargetKeyId === KeyId).map((a) => a.AliasName),
    next: page.NextMarker,
  });
});

test('studio.kms-request-regional-tags', async ({ ctx }) => {
  const { b, prefix, e, scope, labels } = await request(ctx);
  const KeyId = await create(b, {
    Tags: [
      { TagKey: prefix, TagValue: '' },
      { TagKey: 'other', TagValue: prefix },
    ],
  });
  const page = await b.listResourceTags({ KeyId });
  expect(await (await labels()).listKeyTags(e, KeyId, undefined, ...scope)).toEqual({
    items: page.Tags!.map((t) => ({ name: t.TagKey, value: t.TagValue })),
    next: page.NextMarker,
  });
});

test('studio.kms-request-regional-history', async ({ ctx }) => {
  const { b, e, scope, rotation } = await request(ctx);
  const KeyId = await create(b);
  await rotate(b, KeyId);
  const page = await b.listKeyRotations({ KeyId });
  expect(await (await rotation()).listKeyRotations(e, KeyId, undefined, ...scope)).toEqual({
    items: page.Rotations,
    next: page.NextMarker,
  });
});
