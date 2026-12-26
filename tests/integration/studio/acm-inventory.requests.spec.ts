import { test, expect } from './support/request-check';
import { setup, absent, pages, type Fixture } from './services/acm/requests';
import { tags } from './services/acm/direct';
import { isDeepStrictEqual } from 'node:util';
async function certificates(g: Fixture, mode: string, more: boolean) {
  const inventory = mode === 'inventory',
    common = mode === 'common-name';
  const suffix = g.domain(),
    text = common ? suffix : 'shared.' + suffix;
  const wanted = [];
  if (inventory) wanted.push(await g.request());
  else await g.imported(common ? g.domain() : suffix);
  for (let i = 0; i < (more ? 11 : 2); i++) {
    const name = g.name() + '.' + suffix;
    wanted.push(await g.imported(name, tags, false, common || inventory ? name : text));
  }
  const search = (value: string, token?: string) => {
    const filter = common
      ? { Subject: { CommonName: { Value: value, ComparisonOperator: 'CONTAINS' as const } } }
      : { SubjectAlternativeName: { DnsName: { Value: value, ComparisonOperator: 'EQUALS' as const } } };
    return {
      FilterStatement: { Filter: { X509AttributeFilter: filter } },
      MaxResults: 10,
      ...(token !== undefined && { NextToken: token }),
    };
  };
  const read = async (value: string, t?: string) => {
    const input = inventory ? g.api.inventoryInput(t) : g.api.searchInput({ mode, text: value }, t);
    const answer = await g.call(inventory ? 'listCertificates' : 'searchCertificates', input);
    if (inventory) g.wire('ListCertificates', { Includes: {}, MaxItems: 10, ...(t !== undefined && { NextToken: t }) });
    else g.wire('SearchCertificates', search(value, t));
    return {
      items: inventory ? answer.CertificateSummaryList.map(g.api.inventoryRow) : answer.Results.map(g.api.searchRow),
      next: answer.NextToken,
    };
  };
  const direct = async (value: string, NextToken?: string) => {
    const p = inventory
      ? await g.acm.listCertificates({ Includes: {}, MaxItems: 10, NextToken })
      : await g.acm.searchCertificates(search(value, NextToken));
    const items = (
      ('CertificateSummaryList' in p ? p.CertificateSummaryList : 'Results' in p ? p.Results : []) ?? []
    ).map((r: any) => {
      const meta = inventory ? r : r.CertificateMetadata?.AcmCertificateMetadata,
        x = inventory ? r : r.X509Attributes;
      return {
        arn: r.CertificateArn,
        domainName: inventory ? r.DomainName : x?.Subject?.CommonName,
        status: meta?.Status,
        type: meta?.Type,
        inUse: meta?.InUse,
        exportOption: meta?.ExportOption,
        exported: meta?.Exported,
        keyAlgorithm: x?.KeyAlgorithm,
        expires: x?.NotAfter,
      };
    });
    return { items, next: p.NextToken };
  };
  const items = await pages(
    more,
    (t) => read(text, t),
    (t) => direct(text, t),
  );
  const arns = items.map((r) => r.arn);
  expect(arns).toEqual(expect.arrayContaining(wanted));
  if (!inventory) expect(arns).toHaveLength(wanted.length);
  if (mode === 'alternative-name' && !more) {
    const missing = g.domain();
    expect(
      await pages(
        false,
        (t) => read(missing, t),
        (t) => direct(missing, t),
      ),
    ).toEqual([]);
  }
}
function validations(summary: any) {
  const active = summary.ActiveValidationConfiguration,
    requested = summary.RequestedValidationConfiguration;
  const entries =
    active && requested && isDeepStrictEqual(active, requested)
      ? [['Active and requested', active]]
      : [
          ['Active', active],
          ['Requested', requested],
        ].filter(([, v]) => v);
  if (!entries.length) return [{ domainName: summary.DomainName }];
  return entries.map(([configuration, v]) => {
    const email = v.ValidationChallenge?.EmailValidationChallenge,
      rr = v.ValidationChallenge?.DnsValidationChallenge?.ResourceRecord;
    return {
      domainName: summary.DomainName,
      configuration,
      status: v.ValidationStatus,
      method: v.ValidationMethod,
      validationDomain: email?.ValidationDomain,
      emails: email?.ValidationEmails,
      record: rr && { name: rr.Name, type: rr.Type, value: rr.Value },
    };
  });
}
async function domains(g: Fixture, more: boolean) {
  const names = Array.from({ length: more ? 11 : 2 }, () => g.domain());
  const arn = await g.request(names[0], {
    SubjectAlternativeNames: names.slice(1),
    ValidationMethod: more ? 'DNS' : 'EMAIL',
  });
  const compare = (CertificateArn: string, next: boolean) =>
    pages(
      next,
      (t) => g.call('listCertificateDomainValidations', CertificateArn, t),
      async (NextToken) => {
        const r = await g.acm.listCertificateDomainValidations({ CertificateArn, MaxItems: 10, NextToken });
        return { items: (r.DomainValidationSummaryList ?? []).flatMap(validations), next: r.NextToken };
      },
    );
  expect((await compare(arn, more)).map((r) => r.domainName)).toEqual(expect.arrayContaining(names));
  if (!more) expect(await compare(await g.imported(), false)).toEqual([]);
}

test('studio.acm-request-inventory', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await certificates(g, 'inventory', false);
});
test('studio.acm-request-inventory-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await certificates(g, 'inventory', true);
});
test('studio.acm-request-common-name', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await certificates(g, 'common-name', false);
});
test('studio.acm-request-common-name-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await certificates(g, 'common-name', true);
});
test('studio.acm-request-alternative-name', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await certificates(g, 'alternative-name', false);
});
test('studio.acm-request-alternative-name-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await certificates(g, 'alternative-name', true);
});
test('studio.acm-request-domain-pages', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await domains(g, false);
});
test('studio.acm-request-domain-pages-next', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await domains(g, true);
});
test('studio.acm-request-detail', async ({ ctx }) => {
  const g = await setup(ctx);
  const enabled = await g.issued(),
    disabled = await g.issued('DISABLED'),
    privateArn = await g.privateCert(),
    revoked = await g.issued(),
    imported = await g.imported();
  await g.exportForLifecycle(revoked);
  await g.acm.revokeCertificate({ CertificateArn: revoked, RevocationReason: 'SUPERSEDED' });
  const http = await g.request(g.domain(), { ValidationMethod: 'HTTP', SubjectAlternativeNames: [g.domain()] }),
    dns = await g.request(g.domain(), { ValidationMethod: 'DNS' });
  for (const arn of [http, dns, enabled, disabled, privateArn, revoked, imported]) {
    const certificate = await g.detail(arn),
      answer = await g.call('describeCertificate', arn);
    expect(answer).toEqual({ found: true, certificate });
    const c = answer.certificate;
    const redirects = certificate.DomainValidationOptions?.filter((v) => !!v.HttpRedirect) ?? [];
    if (arn === http) expect(redirects.length).toBeGreaterThan(0);
    expect(g.api.httpRedirects(c.DomainValidationOptions)).toEqual(redirects);
    expect(g.api.isImportedCertificate(c)).toBe(arn === imported);
    const exportablePublic = [enabled, disabled].includes(arn) && certificate.Options?.Export === 'ENABLED';
    expect(g.api.whyUnavailable('export', c) === undefined).toBe(arn === privateArn || exportablePublic);
    expect(g.api.whyUnavailable('revoke', c) === undefined).toBe(exportablePublic);
    expect(g.api.whyUnavailable('renew', c) === undefined).toBe(arn === privateArn);
    expect(g.api.whyUnavailable('options', c) === undefined).toBe([privateArn, enabled, disabled].includes(arn));
    expect(g.api.whyUnavailable('resend', c)).toBeTruthy();
    expect(g.api.whyUnavailable('delete', c)).toBeUndefined();
  }
});
test('studio.acm-request-missing', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const CertificateArn = await g.imported();
  await g.acm.deleteCertificate({ CertificateArn });
  await absent(g.detail(CertificateArn));
  expect(await g.call('describeCertificate', CertificateArn)).toEqual({ found: false });
});
test('studio.acm-request-pem', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const CertificateArn = await g.imported(g.domain(), tags, true),
    ref = await g.acm.getCertificate({ CertificateArn });
  expect(ref.CertificateChain).toBeTruthy();
  expect(await g.call('getCertificate', CertificateArn)).toEqual({
    certificate: ref.Certificate,
    chain: ref.CertificateChain,
  });
});
test('studio.acm-request-pending', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const CertificateArn = await g.request();
  await g.denial('GetCertificate', g.acm.getCertificate({ CertificateArn }), g.call('getCertificate', CertificateArn));
});
