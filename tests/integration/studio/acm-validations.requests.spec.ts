import { test, expect } from './support/request-check';
import { setup, absent, type Fixture } from './services/acm/requests';
import { tags, rows, token, until } from './services/acm/direct';
const scope = { ExactDomain: 'ENABLED', Subdomains: 'DISABLED', Wildcards: 'ENABLED' } as const;
async function read(g: Fixture, AcmeDomainValidationArn: string) {
  return (await g.acm.describeAcmeDomainValidation({ AcmeDomainValidationArn })).AcmeDomainValidation!;
}
function check(held: any, dns: any) {
  const { ResourceRecord, DomainScope, HostedZoneId } = held.PrevalidationDetails.DnsPrevalidation;
  expect(ResourceRecord).toBeTruthy();
  expect(DomainScope).toEqual(dns.DomainScope);
  expect(HostedZoneId).toBe(dns.HostedZoneId);
  expect(held.Status).toBeTruthy();
}
async function create(g: Fixture, dns: object, tagged = false) {
  const parent = await g.endpoint(),
    domain = g.domain(),
    id = token();
  const arn = await g.call('createAcmeDomainValidation', parent, { domain, dns, tags: tagged ? rows : [] }, id);
  g.wire('CreateAcmeDomainValidation', {
    AcmeEndpointArn: parent,
    DomainName: domain,
    PrevalidationOptions: { DnsPrevalidation: dns },
    IdempotencyToken: id,
    ...(tagged && { Tags: tags }),
  });
  const held = await read(g, arn);
  expect(held).toMatchObject({ AcmeDomainValidationArn: arn, AcmeEndpointArn: parent, DomainName: domain });
  check(held, dns);
  if (tagged) expect(await g.resourceTags(arn)).toEqual(expect.arrayContaining(tags));
}
async function change(g: Fixture, kind: string) {
  const HostedZoneId = await g.zone(),
    empty = kind === 'keep-empty-scope';
  const arn = await g.validation(await g.endpoint(), { HostedZoneId, DomainScope: empty ? {} : scope });
  const initial = await until(
    () => read(g, arn),
    (v) => v.Status === 'VALID',
  );
  check(initial, { HostedZoneId, DomainScope: empty ? {} : scope });
  const dns = empty
    ? { DomainScope: {}, HostedZoneId: await g.zone() }
    : kind === 'clear-zone'
      ? { DomainScope: scope }
      : kind === 'clear-scope'
        ? { HostedZoneId }
        : kind === 'clear-validation'
          ? {}
          : { HostedZoneId, DomainScope: { ...scope, Subdomains: 'ENABLED' } };
  await g.call('updateAcmeDomainValidation', arn, dns);
  g.wire('UpdateAcmeDomainValidation', {
    AcmeDomainValidationArn: arn,
    PrevalidationOptions: { DnsPrevalidation: dns },
  });
  check(await read(g, arn), dns);
}
test('studio.acm-request-lost-parent', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const AcmeEndpointArn = await g.endpoint();
  await g.acm.deleteAcmeEndpoint({ AcmeEndpointArn });
  await g.denial(
    'ListAcmeDomainValidations',
    g.acm.listAcmeDomainValidations({ AcmeEndpointArn, MaxResults: 10 }),
    g.call('listAcmeDomainValidations', AcmeEndpointArn, undefined),
  );
});
test('studio.acm-request-validation', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, {});
});
test('studio.acm-request-validation-scope', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, { DomainScope: { Wildcards: 'ENABLED' } });
});
test('studio.acm-request-validation-zone', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, { HostedZoneId: await g.zone() });
});
test('studio.acm-request-validation-full', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await create(g, { HostedZoneId: await g.zone(), DomainScope: scope }, true);
});
test('studio.acm-request-validation-detail', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.validation(await g.endpoint(), { DomainScope: scope, HostedZoneId: await g.zone() });
  const validation = await until(
    () => read(g, arn),
    (r) => r.Status === 'VALID',
  );
  expect(await g.call('describeAcmeDomainValidation', arn)).toEqual({ found: true, validation });
});
test('studio.acm-request-missing-validation', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.validation(await g.endpoint());
  await g.acm.deleteAcmeDomainValidation({ AcmeDomainValidationArn: arn });
  await absent(read(g, arn));
  expect(await g.call('describeAcmeDomainValidation', arn)).toEqual({ found: false });
});
test('studio.acm-request-edit-validation', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await change(g, 'edit-validation');
});
test('studio.acm-request-clear-zone', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await change(g, 'clear-zone');
});
test('studio.acm-request-clear-scope', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await change(g, 'clear-scope');
});
test('studio.acm-request-keep-empty-scope', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await change(g, 'keep-empty-scope');
});
test('studio.acm-request-clear-validation', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await change(g, 'clear-validation');
});
test('studio.acm-request-delete-validation', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const AcmeEndpointArn = await g.endpoint(),
    arn = await g.validation(AcmeEndpointArn),
    other = await g.validation(AcmeEndpointArn);
  await g.call('deleteAcmeDomainValidation', arn);
  g.wire('DeleteAcmeDomainValidation', { AcmeDomainValidationArn: arn });
  await absent(read(g, arn));
  expect((await read(g, other)).AcmeDomainValidationArn).toBe(other);
  expect(
    (await g.acm.listAcmeDomainValidations({ AcmeEndpointArn })).AcmeDomainValidations!.map(
      (v) => v.AcmeDomainValidationArn,
    ),
  ).toEqual([other]);
});
test('studio.acm-request-validation-invalid-domain', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const AcmeEndpointArn = await g.endpoint(),
    domain = 'bad ' + g.domain(),
    id = token(),
    dns = { DomainScope: scope };
  const input = {
    AcmeEndpointArn,
    DomainName: domain,
    IdempotencyToken: id,
    PrevalidationOptions: { DnsPrevalidation: dns },
  };
  const list = async () => (await g.acm.listAcmeDomainValidations({ AcmeEndpointArn })).AcmeDomainValidations;
  const before = await list();
  await g.denial(
    'CreateAcmeDomainValidation',
    g.acm.createAcmeDomainValidation(input),
    g.call('createAcmeDomainValidation', AcmeEndpointArn, { domain, dns, tags: [] }, id),
  );
  g.wire('CreateAcmeDomainValidation', input);
  expect(await list()).toEqual(before);
});
