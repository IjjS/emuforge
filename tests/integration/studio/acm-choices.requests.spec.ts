import { test, expect } from './support/request-check';
import { setup, pages, type Fixture } from './services/acm/requests';
import { until } from './services/acm/direct';
async function choices(g: Fixture, kind: string, more: boolean) {
  const { api, studio } = g;
  const count = more ? ({ roles: 51, zones: 101 }[kind] ?? 11) : 2;
  const parent = ['bindings', 'validations'].includes(kind) ? await g.endpoint() : '';
  if (parent) {
    const other = await g.endpoint();
    if (kind === 'bindings') await g.binding(other);
    else await g.validation(other);
  }
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    switch (kind) {
      case 'roles':
        keys.push(await g.role(i !== 0));
        break;
      case 'zones':
        keys.push(await g.zone(g.domain(), i !== 0));
        break;
      case 'authorities':
        keys.push(await g.authority());
        break;
      case 'endpoints':
        keys.push(await g.endpoint());
        break;
      case 'bindings':
        keys.push(await g.binding(parent));
        break;
      case 'validations':
        keys.push(await g.validation(parent));
        break;
    }
  }
  // Compare the two pages only after every new root has finished creating its key.
  if (kind === 'authorities')
    for (const CertificateAuthorityArn of keys)
      await until(
        () => g.pca.describeCertificateAuthority({ CertificateAuthorityArn }),
        (r) => r.CertificateAuthority?.Status === 'PENDING_CERTIFICATE',
      );
  if (kind === 'bindings') await g.acm.revokeAcmeExternalAccountBinding({ AcmeExternalAccountBindingArn: keys[0] });
  if (kind === 'validations')
    for (const AcmeDomainValidationArn of keys)
      await until(
        () => g.acm.describeAcmeDomainValidation({ AcmeDomainValidationArn }),
        (r) => r.AcmeDomainValidation?.Status === 'VALID',
      );
  const read = async (t?: string) => {
    switch (kind) {
      case 'roles':
        return api.roleChoices(studio.endpoint).read(studio.endpoint, '', t, studio.signal);
      case 'authorities':
        return api.authorityChoices(studio.endpoint).read(studio.endpoint, '', t, studio.signal);
      case 'zones':
        return g.call('listHostedZones', t);
      case 'endpoints':
        return g.call('listAcmeEndpoints', t);
      case 'validations':
        return g.call('listAcmeDomainValidations', parent, t);
      case 'bindings':
        return g.call('listAcmeExternalAccountBindings', parent, t);
    }
  };
  const actual = await pages(more, read, async (NextToken) => {
    const input = { MaxResults: 10, NextToken },
      child = { ...input, AcmeEndpointArn: parent };
    switch (kind) {
      case 'roles': {
        const p = await g.iam.listRoles({ MaxItems: 50, Marker: NextToken });
        return {
          items: p.Roles!.map((r) => ({
            arn: r.Arn,
            name: r.RoleName,
            path: r.Path,
            description: r.Description || undefined,
            trustPolicy: r.AssumeRolePolicyDocument,
          })),
          next: p.IsTruncated ? p.Marker : undefined,
        };
      }
      case 'zones': {
        const p = await g.dns.listHostedZones({ MaxItems: 100, Marker: NextToken });
        return {
          items: p.HostedZones!.map((r) => ({
            id: r.Id!.split('/').pop(),
            name: r.Name,
            private: !!r.Config?.PrivateZone,
            comment: r.Config?.Comment,
            recordCount: r.ResourceRecordSetCount,
          })),
          next: p.IsTruncated ? p.NextMarker : undefined,
        };
      }
      case 'authorities': {
        const p = await g.pca.listCertificateAuthorities(input);
        return {
          items: p.CertificateAuthorities!.map((r) => ({
            arn: r.Arn,
            commonName: r.CertificateAuthorityConfiguration?.Subject?.CommonName,
            type: r.Type,
            status: r.Status,
            keyAlgorithm: r.CertificateAuthorityConfiguration?.KeyAlgorithm,
          })),
          next: p.NextToken,
        };
      }
      case 'endpoints': {
        const p = await g.acm.listAcmeEndpoints(input);
        return {
          items: p.AcmeEndpoints!.map((r) => ({
            arn: r.AcmeEndpointArn,
            url: r.EndpointUrl,
            created: r.CreatedAt,
            status: r.Status,
          })),
          next: p.NextToken,
        };
      }
      case 'validations': {
        const p = await g.acm.listAcmeDomainValidations(child);
        return {
          items: p.AcmeDomainValidations!.map((r) => ({
            arn: r.AcmeDomainValidationArn,
            domain: r.DomainName,
            type: r.PrevalidationType,
            endpointArn: r.AcmeEndpointArn,
            status: r.Status,
          })),
          next: p.NextToken,
        };
      }
      case 'bindings': {
        const p = await g.acm.listAcmeExternalAccountBindings(child);
        return {
          items: p.ExternalAccountBindings!.map((r) => ({
            arn: r.AcmeExternalAccountBindingArn,
            roleArn: r.RoleArn,
            expires: r.ExpiresAt,
            revoked: r.RevokedAt,
          })),
          next: p.NextToken,
        };
      }
      default:
        throw Error('Unknown choice');
    }
  });
  expect(actual.map((r) => r.arn ?? r.id)).toEqual(expect.arrayContaining(keys));
  if (parent) expect(actual).toHaveLength(keys.length);
}
test('studio.acm-request-roles', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'roles', false);
});
test('studio.acm-request-roles-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'roles', true);
});
test('studio.acm-request-zones', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'zones', false);
});
test('studio.acm-request-zones-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'zones', true);
});
test('studio.acm-request-authorities', async ({ ctx }) => {
  const g = await setup(ctx);
  await choices(g, 'authorities', false);
});
test('studio.acm-request-authorities-next', async ({ ctx }) => {
  const g = await setup(ctx);
  await choices(g, 'authorities', true);
});
test('studio.acm-request-endpoints', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'endpoints', false);
});
test('studio.acm-request-endpoints-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'endpoints', true);
});
test('studio.acm-request-validations', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'validations', false);
});
test('studio.acm-request-validations-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'validations', true);
});
test('studio.acm-request-bindings', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'bindings', false);
});
test('studio.acm-request-bindings-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await choices(g, 'bindings', true);
});
