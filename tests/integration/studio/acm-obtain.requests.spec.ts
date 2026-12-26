import { test, expect } from './support/request-check';
import { setup, absent, type Fixture } from './services/acm/requests';
import { tags, rows, token, pem, material } from './services/acm/direct';
async function request(g: Fixture, kind: string) {
  const parent = g.domain(),
    DomainName = kind === 'invalid' ? g.name() : 'www.' + parent,
    id = token();
  const full = kind === 'public',
    privateRequest = kind === 'private',
    logging = kind === 'transparency',
    exp = kind === 'export-option';
  const names = full ? ['alt.' + parent] : [];
  const pairs = full ? [DomainName, ...names].map((name) => ({ name, destination: parent })) : [];
  const authority = privateRequest ? await g.authority(true) : undefined;
  const method = full ? 'EMAIL' : logging || privateRequest ? 'DNS' : exp ? 'HTTP' : undefined;
  const key = full || privateRequest ? 'EC_prime256v1' : undefined;
  const manager = exp ? 'CLOUDFRONT' : undefined;
  const transparency = full || logging ? 'DISABLED' : undefined,
    exportOption = full || exp ? 'ENABLED' : undefined;
  const issuer = authority
    ? { kind: 'private', authorityArn: authority }
    : { kind: 'public', transparency, exportOption };
  const draft = {
    domainName: DomainName,
    alternativeNames: names,
    validationDomains: pairs,
    validationMethod: method,
    keyAlgorithm: key,
    managedBy: manager,
    issuer,
    tags: full ? rows : [],
  };
  const extra = {
    ...(full && {
      SubjectAlternativeNames: names,
      DomainValidationOptions: [DomainName, ...names].map((d) => ({ DomainName: d, ValidationDomain: parent })),
      Tags: tags,
    }),
    ...(authority && { CertificateAuthorityArn: authority }),
    ...(method && { ValidationMethod: method }),
    ...(key && { KeyAlgorithm: key }),
    ...(manager && { ManagedBy: manager }),
    ...((full || logging || exp) && {
      Options: {
        ...(transparency && { CertificateTransparencyLoggingPreference: transparency }),
        ...(exportOption && { Export: exportOption }),
      },
    }),
  };
  const input = { DomainName, IdempotencyToken: id, ...extra };
  if (kind === 'invalid') {
    await g.denial(
      'RequestCertificate',
      g.acm.requestCertificate({ DomainName, IdempotencyToken: id }),
      g.call('requestCertificate', draft, id),
    );
    g.wire('RequestCertificate', input);
    expect((await g.inventory()).some((r) => r.DomainName === DomainName)).toBe(false);
    return;
  }
  const arn = g.hold(await g.call('requestCertificate', draft, id));
  g.wire('RequestCertificate', input);
  const held = await g.detail(arn);
  expect(held.CertificateArn).toBe(arn);
  expect(held.DomainName).toBe(DomainName);
  const reference = await g.detail(await g.request(DomainName, extra));
  expect(held.Options).toEqual(reference.Options);
  expect(held.KeyAlgorithm).toEqual(reference.KeyAlgorithm);
  expect(held.CertificateAuthorityArn).toBe(authority);
  expect(held.ManagedBy).toBe(manager);
  expect(held.SubjectAlternativeNames).toEqual(reference.SubjectAlternativeNames);
  expect(held.DomainValidationOptions?.map((v) => v.ValidationMethod)).toEqual(
    reference.DomainValidationOptions?.map((v) => v.ValidationMethod),
  );
  if (method) expect(held.DomainValidationOptions?.[0]?.ValidationMethod).toBe(method);
  if (full) {
    expect(held.SubjectAlternativeNames).toContain(names[0]);
    expect(held.DomainValidationOptions?.map((v) => v.ValidationDomain)).toEqual([parent, parent]);
    expect(await g.certTags(arn)).toEqual(expect.arrayContaining(tags));
  }
  if (exp) expect(held.DomainValidationOptions?.[0]?.HttpRedirect).toBeTruthy();
  if (logging) expect(held.DomainValidationOptions?.[0]?.ResourceRecord).toBeTruthy();
}
async function importPair(g: Fixture, kind: string, chain: boolean, tagged: boolean) {
  const name = g.domain(),
    replacement = kind.startsWith('replace');
  const original = replacement ? await g.imported(name, tags, !chain) : undefined;
  const old = original ? await g.acm.getCertificate({ CertificateArn: original }) : undefined;
  const bundle = pem(name, chain);
  if (kind === 'mismatch') bundle.privateKey = pem(g.domain()).privateKey;
  const target = original ? { kind: 'replacement', arn: original } : { kind: 'new', tags: tagged ? rows : [] };
  const input = { ...material(bundle), ...(original && { CertificateArn: original }), ...(tagged && { Tags: tags }) };
  const wire = () =>
    g.wire('ImportCertificate', {
      ...input,
      Certificate: input.Certificate.toString('base64'),
      PrivateKey: input.PrivateKey.toString('base64'),
      ...(chain && { CertificateChain: Buffer.from(bundle.chain).toString('base64') }),
    });
  if (kind === 'replace-missing' || kind === 'mismatch') {
    if (original) await g.acm.deleteCertificate({ CertificateArn: original });
    await g.denial('ImportCertificate', g.acm.importCertificate(input), g.call('importCertificate', bundle, target));
    wire();
    if (original) await absent(g.detail(original));
    expect((await g.inventory()).some((r) => r.DomainName === name)).toBe(false);
    return;
  }
  const arn = await g.call('importCertificate', bundle, target);
  if (!original || arn !== original) g.hold(arn);
  wire();
  if (original) expect(arn).toBe(original);
  const held = await g.detail(arn);
  expect(held.CertificateArn).toBe(arn);
  expect(held.DomainName).toBe(name);
  expect(held.ImportedAt).toBeTruthy();
  expect(g.api.isImportedCertificate(held)).toBe(true);
  const body = await g.acm.getCertificate({ CertificateArn: arn });
  expect(body.Certificate?.trim()).toBe(bundle.certificate.trim());
  if (chain) expect(body.CertificateChain?.trim()).toBe(bundle.chain.trim());
  else {
    const baseline = await g.imported(g.domain());
    const direct = await g.acm.getCertificate({ CertificateArn: baseline });
    expect(body.CertificateChain === body.Certificate).toBe(direct.CertificateChain === direct.Certificate);
  }
  if (old) {
    expect(body.Certificate).not.toBe(old.Certificate);
    expect(body.CertificateChain).not.toBe(old.CertificateChain);
  }
  const saved = await g.certTags(arn);
  expect(saved).toHaveLength(tagged || replacement ? tags.length : 0);
  if (tagged || replacement) expect(saved).toEqual(expect.arrayContaining(tags));
}
test('studio.acm-request-minimal', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await request(g, 'minimal');
});
test('studio.acm-request-public', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await request(g, 'public');
});
test('studio.acm-request-transparency', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await request(g, 'transparency');
});
test('studio.acm-request-export-option', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await request(g, 'export-option');
});
test('studio.acm-request-private', async ({ ctx }) => {
  const g = await setup(ctx);
  await request(g, 'private');
});
test('studio.acm-request-invalid', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await request(g, 'invalid');
});
test('studio.acm-request-import', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'import', false, false);
});
test('studio.acm-request-import-chain', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'import-chain', true, true);
});
test('studio.acm-request-replace', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'replace', false, false);
});
test('studio.acm-request-replace-chain', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'replace-chain', true, false);
});
test('studio.acm-request-import-chain-only', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'import-chain-only', true, false);
});
test('studio.acm-request-import-tags-only', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'import-tags-only', false, true);
});
test('studio.acm-request-mismatch', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'mismatch', false, false);
});
test('studio.acm-request-replace-missing', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await importPair(g, 'replace-missing', false, false);
});
