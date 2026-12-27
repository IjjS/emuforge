import { test, expect } from './support/request-check';
import { setup, absent, type Fixture } from './services/acm/requests';
import { tags, rows, token, secret } from './services/acm/direct';
import { registerAccount } from './services/acm/accounts';
async function read(g: Fixture, AcmeExternalAccountBindingArn: string) {
  return (await g.acm.describeAcmeExternalAccountBinding({ AcmeExternalAccountBindingArn })).ExternalAccountBinding!;
}
async function create(g: Fixture, duration: boolean, tagged: boolean) {
  const parent = await g.endpoint(),
    roleArn = await g.role(),
    id = token(),
    expiration = duration ? { Value: 3, Type: 'DAYS' } : undefined;
  const arn = await g.call(
    'createAcmeExternalAccountBinding',
    parent,
    { roleArn, expiration, tags: tagged ? rows : [] },
    id,
  );
  g.wire('CreateAcmeExternalAccountBinding', {
    AcmeEndpointArn: parent,
    RoleArn: roleArn,
    IdempotencyToken: id,
    ...(expiration && { Expiration: expiration }),
    ...(tagged && { Tags: tags }),
  });
  const held = await read(g, arn);
  expect(held).toMatchObject({ AcmeExternalAccountBindingArn: arn, AcmeEndpointArn: parent, RoleArn: roleArn });
  if (duration) expect(held.ExpiresAt!.getTime() - held.CreatedAt!.getTime()).toBeCloseTo(3 * 86400000, -3);
  else expect(held.ExpiresAt).toBeUndefined();
  const saved = await g.resourceTags(arn);
  expect(saved).toHaveLength(tagged ? tags.length : 0);
  if (tagged) expect(saved).toEqual(expect.arrayContaining(tags));
}
async function resources(g: Fixture) {
  const p = await g.endpoint({ Tags: tags });
  return [p, await g.validation(p), await g.binding(p)];
}
test('studio.acm-request-binding', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, false, false);
});
test('studio.acm-request-binding-duration', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, true, true);
});
test('studio.acm-request-binding-duration-only', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, true, false);
});
test('studio.acm-request-binding-tags-only', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, false, true);
});
test('studio.acm-request-role-denied', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const AcmeEndpointArn = await g.endpoint(),
    roleArn = await g.role(false),
    id = token();
  const input = { AcmeEndpointArn, RoleArn: roleArn, IdempotencyToken: id };
  await g.denial(
    'CreateAcmeExternalAccountBinding',
    g.acm.createAcmeExternalAccountBinding(input),
    g.call('createAcmeExternalAccountBinding', AcmeEndpointArn, { roleArn, tags: [] }, id),
  );
  g.wire('CreateAcmeExternalAccountBinding', input);
  expect((await g.acm.listAcmeExternalAccountBindings({ AcmeEndpointArn })).ExternalAccountBindings ?? []).toEqual([]);
});
async function matchingCredentials(g: Fixture, arn: string) {
  const ref = await g.acm.getAcmeExternalAccountBindingCredentials({ AcmeExternalAccountBindingArn: arn });
  const id = secret(ref.KeyId!),
    mac = secret(ref.MacKey!);
  const result = await g.call('getAcmeExternalAccountBindingCredentials', arn);
  const keyId = secret(result.keyId),
    macKey = secret(result.macKey);
  expect(!!id && !!mac && keyId === id && macKey === mac).toBe(true);
}
async function refusedCredentials(g: Fixture, arn: string) {
  const input = { AcmeExternalAccountBindingArn: arn };
  const failure = await g.denial(
    'GetAcmeExternalAccountBindingCredentials',
    g.acm.getAcmeExternalAccountBindingCredentials(input),
    g.call('getAcmeExternalAccountBindingCredentials', input.AcmeExternalAccountBindingArn),
  );
  expect('macKey' in failure || 'keyId' in failure).toBe(false);
}
test('studio.acm-request-binding-detail', async ({ ctx }) => {
  const g = await setup(ctx);
  const parent = await g.endpoint(),
    { binding: used } = await registerAccount(g, parent),
    revoked = await g.binding(parent);
  await g.acm.revokeAcmeExternalAccountBinding({ AcmeExternalAccountBindingArn: revoked });
  for (const arn of [used, revoked]) {
    const binding = await read(g, arn),
      actual = await g.call('describeAcmeExternalAccountBinding', arn);
    expect(actual).toEqual({ found: true, binding });
    expect(!!actual.binding.RevokedAt).toBe(arn === revoked);
    if (arn === used) {
      expect(binding.LastUsedAt).toBeTruthy();
      await matchingCredentials(g, arn);
    } else {
      await refusedCredentials(g, arn);
    }
    g.wire('GetAcmeExternalAccountBindingCredentials', { AcmeExternalAccountBindingArn: arn });
  }
});
test('studio.acm-request-missing-binding', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.binding(await g.endpoint());
  await g.acm.deleteAcmeExternalAccountBinding({ AcmeExternalAccountBindingArn: arn });
  await absent(read(g, arn));
  expect(await g.call('describeAcmeExternalAccountBinding', arn)).toEqual({ found: false });
});
test('studio.acm-request-credentials', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.binding(await g.endpoint());
  await matchingCredentials(g, arn);
});
test('studio.acm-request-revoked-credentials', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const input = { AcmeExternalAccountBindingArn: await g.binding(await g.endpoint()) };
  await g.acm.revokeAcmeExternalAccountBinding(input);
  await refusedCredentials(g, input.AcmeExternalAccountBindingArn);
});
test('studio.acm-request-revoke-binding', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.binding(await g.endpoint()),
    input = { AcmeExternalAccountBindingArn: arn };
  expect((await read(g, arn)).RevokedAt).toBeUndefined();
  await g.call('revokeAcmeExternalAccountBinding', arn);
  g.wire('RevokeAcmeExternalAccountBinding', input);
  expect((await read(g, arn)).RevokedAt).toBeTruthy();
  await absent(g.acm.getAcmeExternalAccountBindingCredentials(input));
});
test('studio.acm-request-delete-binding', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const AcmeEndpointArn = await g.endpoint(),
    arn = await g.binding(AcmeEndpointArn),
    other = await g.binding(AcmeEndpointArn);
  await g.call('deleteAcmeExternalAccountBinding', arn);
  g.wire('DeleteAcmeExternalAccountBinding', { AcmeExternalAccountBindingArn: arn });
  await absent(read(g, arn));
  expect((await read(g, other)).AcmeExternalAccountBindingArn).toBe(other);
  expect(
    (await g.acm.listAcmeExternalAccountBindings({ AcmeEndpointArn })).ExternalAccountBindings!.map(
      (b) => b.AcmeExternalAccountBindingArn,
    ),
  ).toEqual([other]);
});
test('studio.acm-request-resource-tags', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  for (const arn of await resources(g))
    expect(await g.call('listTagsForResource', arn)).toEqual(await g.resourceTags(arn));
});
test('studio.acm-request-save-resource-tags', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  for (const ResourceArn of await resources(g)) {
    await g.call('tagResource', ResourceArn, [{ key: 'team', value: 'next' }, { key: 'new' }]);
    g.wire('TagResource', { ResourceArn, Tags: [{ Key: 'team', Value: 'next' }, { Key: 'new' }] });
    const actual = await g.resourceTags(ResourceArn);
    expect(actual).toHaveLength(3);
    expect(actual).toEqual(
      expect.arrayContaining([tags[1], { Key: 'team', Value: 'next' }, expect.objectContaining({ Key: 'new' })]),
    );
  }
});
test('studio.acm-request-remove-resource-tag', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  for (const ResourceArn of await resources(g)) {
    await g.call('untagResource', ResourceArn, 'team');
    g.wire('UntagResource', { ResourceArn, TagKeys: ['team'] });
    expect(await g.resourceTags(ResourceArn)).toEqual([tags[1]]);
  }
});
