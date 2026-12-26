import { test, expect } from './support/request-check';
import { setup, absent, type Fixture } from './services/acm/requests';
import { tags, token, until, secret } from './services/acm/direct';
import { createPrivateKey, X509Certificate } from 'node:crypto';
async function options(g: Fixture, kind: string) {
  const CertificateArn = kind === 'logging' ? await g.privateCert() : await g.issued();
  const before = await g.detail(CertificateArn);
  const Options = {
    ...(kind !== 'method' && { CertificateTransparencyLoggingPreference: 'DISABLED' }),
    ...(kind !== 'logging' && { ValidationMethod: 'EMAIL' }),
  };
  await g.call('updateCertificateOptions', CertificateArn, Options);
  g.wire('UpdateCertificateOptions', { CertificateArn, Options });
  const after = await g.detail(CertificateArn);
  expect(after.Options).toEqual({ ...before.Options, ...Options });
  expect(after.DomainValidationOptions?.map((d) => d.ValidationMethod)).toEqual(
    kind === 'logging' ? before.DomainValidationOptions?.map((d) => d.ValidationMethod) : ['EMAIL'],
  );
  if (kind !== 'logging') expect(after.DomainValidationOptions?.[0]?.ResourceRecord).toBeUndefined();
}
async function resend(g: Fixture, stale: boolean) {
  const ValidationDomain = g.domain(),
    Domain = 'www.' + ValidationDomain,
    CertificateArn = await g.request(Domain, { ValidationMethod: 'EMAIL' });
  const before = await until(
    () => g.detail(CertificateArn),
    (r) => !!r.DomainValidationOptions?.[0]?.ValidationEmails?.length,
  );
  const input = { CertificateArn, Domain, ValidationDomain };
  if (stale) await g.acm.deleteCertificate({ CertificateArn });
  const sent = g.call('resendValidationEmail', CertificateArn, Domain, ValidationDomain);
  if (stale) await g.denial('ResendValidationEmail', g.acm.resendValidationEmail(input), sent);
  else await sent;
  g.wire('ResendValidationEmail', input);
  if (stale) return absent(g.detail(CertificateArn));
  const after = (await g.detail(CertificateArn)).DomainValidationOptions![0]!;
  const reference = await g.request(Domain, { ValidationMethod: 'EMAIL' });
  expect(reference).not.toBe(CertificateArn);
  await until(
    () => g.detail(reference),
    (d) => !!d.DomainValidationOptions?.[0]?.ValidationEmails?.length,
  );
  await g.acm.resendValidationEmail({ ...input, CertificateArn: reference });
  const expected = (await g.detail(reference)).DomainValidationOptions![0]!;
  expect(after.ValidationDomain).toBe(expected.ValidationDomain);
  expect(after.ValidationEmails).toEqual(expected.ValidationEmails);
  expect(after.ValidationDomain).toBe(ValidationDomain);
  expect(after.ValidationEmails).not.toEqual(before.DomainValidationOptions![0]!.ValidationEmails);
  expect(after.ValidationEmails?.some((e) => e.endsWith('@' + ValidationDomain))).toBe(true);
}
test('studio.acm-request-certificate-tags', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const arn = await g.imported();
  expect(await g.call('listTagsForCertificate', arn)).toEqual(await g.certTags(arn));
});
test('studio.acm-request-save-tags', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const CertificateArn = await g.imported();
  await g.call('addTagsToCertificate', CertificateArn, [{ key: 'team', value: 'next' }, { key: 'new' }]);
  g.wire('AddTagsToCertificate', { CertificateArn, Tags: [{ Key: 'team', Value: 'next' }, { Key: 'new' }] });
  const saved = await g.certTags(CertificateArn);
  expect(saved).toHaveLength(3);
  expect(saved).toEqual(
    expect.arrayContaining([tags[1], { Key: 'team', Value: 'next' }, expect.objectContaining({ Key: 'new' })]),
  );
});
test('studio.acm-request-remove-tag', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const CertificateArn = await g.imported();
  await g.call('removeTagsFromCertificate', CertificateArn, 'team');
  g.wire('RemoveTagsFromCertificate', { CertificateArn, Tags: [{ Key: 'team' }] });
  expect(await g.certTags(CertificateArn)).toEqual([tags[1]]);
});
test('studio.acm-request-logging', async ({ ctx }) => {
  const g = await setup(ctx);
  await options(g, 'logging');
});
test('studio.acm-request-method', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await options(g, 'method');
});
test('studio.acm-request-both', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await options(g, 'both');
});
test('studio.acm-request-stale', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const CertificateArn = await g.issued(),
    before = await g.detail(CertificateArn);
  await g.exportForLifecycle(CertificateArn);
  await g.acm.revokeCertificate({ CertificateArn, RevocationReason: 'SUPERSEDED' });
  const input = { CertificateArn, Options: { CertificateTransparencyLoggingPreference: 'DISABLED' as const } };
  await g.denial(
    'UpdateCertificateOptions',
    g.acm.updateCertificateOptions(input),
    g.call('updateCertificateOptions', CertificateArn, input.Options),
  );
  g.wire('UpdateCertificateOptions', input);
  expect((await g.detail(CertificateArn)).Options).toEqual(before.Options);
});
test('studio.acm-request-resend', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await resend(g, false);
});
test('studio.acm-request-stale-email', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  await resend(g, true);
});
test('studio.acm-request-export', async ({ ctx }) => {
  const g = await setup(ctx);
  for (const CertificateArn of [await g.privateCert(), await g.issued()]) {
    const passphrase = secret(token()),
      direct = await g.acm.getCertificate({ CertificateArn });
    const result = await g.call('exportCertificate', CertificateArn, passphrase);
    g.wire('ExportCertificate', { CertificateArn, Passphrase: Buffer.from(passphrase).toString('base64') });
    expect(result.certificate === direct.Certificate && result.chain === direct.CertificateChain).toBe(true);
    const key = secret(result.privateKey);
    expect(key.includes('ENCRYPTED')).toBe(true);
    expect(new X509Certificate(direct.Certificate!).checkPrivateKey(createPrivateKey({ key, passphrase }))).toBe(true);
    expect((await g.inventory()).find((r) => r.CertificateArn === CertificateArn)?.Exported).toBe(true);
  }
});
test('studio.acm-request-renew', async ({ ctx }) => {
  const g = await setup(ctx);
  const CertificateArn = await g.privateCert(),
    before = await g.detail(CertificateArn);
  await g.exportForLifecycle(CertificateArn);
  await g.call('renewCertificate', CertificateArn);
  g.wire('RenewCertificate', { CertificateArn });
  const after = await until(
    () => g.detail(CertificateArn),
    (r) => r.RenewalSummary?.RenewalStatus === 'SUCCESS',
  );
  expect(after.RenewalSummary?.UpdatedAt).toBeTruthy();
  expect(after.Serial).toBeTruthy();
  expect(after.Serial).not.toBe(before.Serial);
});
test('studio.acm-request-before-export', async ({ ctx }) => {
  const g = await setup(ctx);
  const CertificateArn = await g.privateCert(),
    before = await g.detail(CertificateArn);
  await g.denial(
    'RenewCertificate',
    g.acm.renewCertificate({ CertificateArn }),
    g.call('renewCertificate', CertificateArn),
  );
  g.wire('RenewCertificate', { CertificateArn });
  expect((await g.detail(CertificateArn)).Serial).toBe(before.Serial);
});
test('studio.acm-request-revoke', async ({ ctx }) => {
  const g = await setup(ctx);
  for (const CertificateArn of [await g.privateCert(), await g.issued()]) {
    await g.exportForLifecycle(CertificateArn);
    const RevocationReason = 'SUPERSEDED';
    expect(await g.call('revokeCertificate', CertificateArn, RevocationReason)).toBe(CertificateArn);
    g.wire('RevokeCertificate', { CertificateArn, RevocationReason });
    const after = await g.detail(CertificateArn);
    expect(after.RevokedAt).toBeTruthy();
    expect(after.RevocationReason).toBe(RevocationReason);
    for (const action of ['export', 'revoke', 'options', 'renew'])
      expect(g.api.whyUnavailable(action, after)).toBeTruthy();
  }
});
test('studio.acm-request-delete', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const CertificateArn = await g.imported();
  await g.call('deleteCertificate', CertificateArn);
  g.wire('DeleteCertificate', { CertificateArn });
  await absent(g.detail(CertificateArn));
  expect((await g.inventory()).some((r) => r.CertificateArn === CertificateArn)).toBe(false);
});
test('studio.acm-request-in-use', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const domainName = g.domain(),
    CertificateArn = await g.imported(domainName);
  await g.gateway.createDomainName({
    domainName,
    regionalCertificateArn: CertificateArn,
    endpointConfiguration: { types: ['REGIONAL'] },
  });
  g.own(async () => {
    await g.gateway.deleteDomainName({ domainName });
    await until(
      () => g.detail(CertificateArn),
      (d) => d.InUseBy?.length === 0,
    );
  });
  const before = await until(
    () => g.detail(CertificateArn),
    (d) => !!d.InUseBy?.length,
  );
  await g.denial(
    'DeleteCertificate',
    g.acm.deleteCertificate({ CertificateArn }),
    g.call('deleteCertificate', CertificateArn),
  );
  g.wire('DeleteCertificate', { CertificateArn });
  expect((await g.detail(CertificateArn)).InUseBy).toEqual(before.InUseBy);
});
test('studio.acm-request-expiry', async ({ ctx, studio }) => {
  const g = await setup(ctx, studio);
  const direct = await g.acm.getAccountConfiguration({});
  expect(await g.call('getAccountConfiguration')).toEqual({ daysBeforeExpiry: direct.ExpiryEvents?.DaysBeforeExpiry });
  g.wire('GetAccountConfiguration', {});
});
test('studio.acm-request-save-expiry', async ({ ctx }) => {
  const g = await setup(ctx);
  const current = (await g.acm.getAccountConfiguration({})).ExpiryEvents!.DaysBeforeExpiry!;
  const days = current === 20 ? 25 : 20,
    id = token();
  await g.call('putAccountConfiguration', days, id);
  g.wire('PutAccountConfiguration', { ExpiryEvents: { DaysBeforeExpiry: days }, IdempotencyToken: id });
  expect((await g.acm.getAccountConfiguration({})).ExpiryEvents?.DaysBeforeExpiry).toBe(days);
});
