import { test, expect } from './support/request-check';
import { setup, absent, pages, type Fixture } from './services/acm/requests';
import { tags, rows, token } from './services/acm/direct';
import { registerAccount } from './services/acm/accounts';
const certificateTags = [{ Key: 'issuer', Value: 'local' }];
const authority = (algorithms: string[]) => ({
  PublicCertificateAuthority: algorithms.length ? { AllowedKeyAlgorithms: algorithms } : {},
});
const configured = {
  Contact: 'REQUIRED',
  CertificateAuthority: authority(['RSA_2048']),
  CertificateTags: certificateTags,
};
async function describe(g: Fixture, AcmeEndpointArn: string) {
  return (await g.acm.describeAcmeEndpoint({ AcmeEndpointArn })).AcmeEndpoint!;
}
async function create(g: Fixture, options: boolean, resource: boolean, cert: boolean) {
  const id = token(),
    algorithms = options ? ['RSA_2048', 'EC_prime256v1'] : [];
  const input = {
    AuthorizationBehavior: 'PRE_APPROVED',
    CertificateAuthority: authority(algorithms),
    IdempotencyToken: id,
    ...(options && { Contact: 'NOT_REQUIRED' }),
    ...(resource && { Tags: tags }),
    ...(cert && { CertificateTags: certificateTags }),
  };
  const arn = g.parent(
    await g.call(
      'createAcmeEndpoint',
      {
        contact: input.Contact,
        algorithms,
        endpointTags: resource ? rows : [],
        certificateTags: cert ? [{ key: 'issuer', value: 'local' }] : [],
      },
      id,
    ),
  );
  g.wire('CreateAcmeEndpoint', input);
  const held = await describe(g, arn),
    defaults = await describe(g, await g.endpoint());
  expect(held).toMatchObject({
    AcmeEndpointArn: arn,
    AuthorizationBehavior: input.AuthorizationBehavior,
    Contact: input.Contact ?? defaults.Contact,
    CertificateAuthority: input.CertificateAuthority,
    Status: defaults.Status,
  });
  expect(held.EndpointUrl).toBeTruthy();
  expect(held.CreatedAt).toBeTruthy();
  expect((held.CertificateTags ?? []).map(({ Key, Value }) => ({ Key, Value }))).toEqual(input.CertificateTags ?? []);
  const heldTags = await g.resourceTags(arn);
  expect(heldTags).toHaveLength(input.Tags?.length ?? 0);
  expect(heldTags).toEqual(expect.arrayContaining(input.Tags ?? []));
}
async function update(g: Fixture, contact?: string, algorithms?: string[]) {
  const arn = await g.endpoint(configured);
  const before = await describe(g, arn);
  expect(before.CertificateTags?.map(({ Key, Value }) => ({ Key, Value }))).toEqual(certificateTags);
  await g.call('updateAcmeEndpoint', arn, { contact, algorithms });
  g.wire('UpdateAcmeEndpoint', {
    AcmeEndpointArn: arn,
    ...(contact && { Contact: contact }),
    ...(algorithms && { CertificateAuthority: authority(algorithms) }),
  });
  const held = await describe(g, arn);
  expect(held.Contact).toBe(contact ?? configured.Contact);
  expect(held.CertificateAuthority).toEqual(algorithms ? authority(algorithms) : configured.CertificateAuthority);
  expect(held.CertificateTags).toEqual(before.CertificateTags);
}
async function accounts(g: Fixture, more: boolean) {
  const parent = await g.endpoint();
  const control = await registerAccount(g, await g.endpoint());
  const urls = [];
  for (let i = 0; i < (more ? 11 : 2); i++) urls.push((await registerAccount(g, parent)).url);
  const items = await pages(
    more,
    (t) => g.call('listAcmeAccounts', parent, t),
    async (NextToken) => {
      const r = await g.acm.listAcmeAccounts({ AcmeEndpointArn: parent, NextToken, MaxResults: 10 });
      return { items: r.AcmeAccounts!.map((a) => ({ url: a.AccountUrl, status: a.Status })), next: r.NextToken };
    },
  );
  expect(items.map((a) => a.url)).not.toContain(control.url);
  expect(items.map((a) => a.url).sort()).toEqual(urls.sort());
}
async function account(g: Fixture) {
  const AcmeEndpointArn = await g.endpoint(),
    { url: AccountUrl, binding } = await registerAccount(g, AcmeEndpointArn);
  const input = { AcmeEndpointArn, AccountUrl };
  const read = async () => (await g.acm.describeAcmeAccount(input)).AcmeAccount!;
  return { input, binding, read, args: [AcmeEndpointArn, AccountUrl] };
}
test('studio.acm-request-endpoint', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, false, false, false);
});
test('studio.acm-request-endpoint-options', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, true, true, true);
});
test('studio.acm-request-endpoint-tags-only', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, false, true, false);
});
test('studio.acm-request-endpoint-certificate-tags-only', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, false, false, true);
});
test('studio.acm-request-endpoint-detail', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.endpoint(configured);
  expect(await g.call('describeAcmeEndpoint', arn)).toEqual({ found: true, endpoint: await describe(g, arn) });
});
test('studio.acm-request-missing-endpoint', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.endpoint();
  await g.acm.deleteAcmeEndpoint({ AcmeEndpointArn: arn });
  await absent(describe(g, arn));
  expect(await g.call('describeAcmeEndpoint', arn)).toEqual({ found: false });
});
test('studio.acm-request-contact', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await update(g, 'NOT_REQUIRED');
});
test('studio.acm-request-algorithms', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await update(g, undefined, ['EC_secp384r1']);
});
test('studio.acm-request-clear-algorithms', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await update(g, undefined, []);
});
test('studio.acm-request-endpoint-both', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await update(g, 'NOT_REQUIRED', ['EC_secp384r1']);
});
test('studio.acm-request-accounts', async ({ ctx }) => {
  const g = await setup(ctx);
  await accounts(g, false);
});
test('studio.acm-request-accounts-next', async ({ ctx }) => {
  const g = await setup(ctx);
  await accounts(g, true);
});
test('studio.acm-request-account', async ({ ctx }) => {
  const g = await setup(ctx);
  const { args, read, binding } = await account(g);
  const held = await read();
  expect(held.AcmeExternalAccountBindingArn).toBe(binding);
  expect(await g.call('describeAcmeAccount', ...args)).toEqual({ found: true, account: held });
});
test('studio.acm-request-revoke-account', async ({ ctx }) => {
  const g = await setup(ctx);
  const { args, read, input } = await account(g),
    before = await read();
  await g.call('revokeAcmeAccount', ...args);
  g.wire('RevokeAcmeAccount', input);
  const after = await read();
  expect(after.Status).not.toBe(before.Status);
  expect(g.api.isAccountRevoked(after)).toBe(true);
  expect((await g.acm.listAcmeAccounts({ AcmeEndpointArn: input.AcmeEndpointArn })).AcmeAccounts).toContainEqual(
    expect.objectContaining({ AccountUrl: input.AccountUrl, Status: after.Status }),
  );
});
test('studio.acm-request-lost-account', async ({ ctx }) => {
  const g = await setup(ctx);
  const { args, read, input } = await account(g);
  await g.acm.deleteAcmeEndpoint({ AcmeEndpointArn: input.AcmeEndpointArn });
  await g.denial('RevokeAcmeAccount', g.acm.revokeAcmeAccount(input), g.call('revokeAcmeAccount', ...args));
  g.wire('RevokeAcmeAccount', input);
  await absent(read());
});
test('studio.acm-request-delete-endpoint', async ({ ctx }) => {
  const g = await setup(ctx);
  const { input, read } = await account(g),
    parent = { AcmeEndpointArn: input.AcmeEndpointArn };
  const v = { AcmeDomainValidationArn: await g.validation(parent.AcmeEndpointArn) },
    b = { AcmeExternalAccountBindingArn: await g.binding(parent.AcmeEndpointArn) };
  await read();
  await g.acm.describeAcmeDomainValidation(v);
  await g.acm.describeAcmeExternalAccountBinding(b);
  await g.call('deleteAcmeEndpoint', parent.AcmeEndpointArn);
  g.wire('DeleteAcmeEndpoint', parent);
  await absent(g.acm.describeAcmeEndpoint(parent));
  await absent(g.acm.describeAcmeDomainValidation(v));
  await absent(g.acm.describeAcmeExternalAccountBinding(b));
  await absent(read());
  await absent(g.acm.listAcmeAccounts(parent));
});
