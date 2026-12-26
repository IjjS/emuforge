import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agent } from 'node:https';
import { ACM } from '@aws-sdk/client-acm';
import { ACMPCA } from '@aws-sdk/client-acm-pca';
import { APIGateway } from '@aws-sdk/client-api-gateway';
import { IAM } from '@aws-sdk/client-iam';
import { Route53 } from '@aws-sdk/client-route-53';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { expect, type Ctx, EnvError } from '../../support/check';
import { readEmulatorFiles, emulatorDir } from '../../support/emulator';
import { register } from '../../support/secrets';

export const token = () => randomUUID().replaceAll('-', '');
export const tags = [
  { Key: 'team', Value: 'first' },
  { Key: 'keep', Value: 'held' },
];
export const rows = tags.map(({ Key: key, Value: value }) => ({ key, value }));
export function secret(value: string) {
  const b = Buffer.from(value);
  register([
    value,
    ...value.split(/\r?\n/),
    b.toString('base64'),
    b.toString('base64url'),
    b.toString('hex'),
    JSON.stringify(value).slice(1, -1),
  ]);
  return value;
}
export function pem(domain: string, chain = false, san = domain) {
  const dir = mkdtempSync(join(tmpdir(), 'acm-'));
  try {
    function issue(name: string, root: boolean) {
      const base = root ? 'issuer' : 'leaf';
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'ec',
          '-pkeyopt',
          'ec_paramgen_curve:P-256',
          '-nodes',
          '-keyout',
          base + '.key',
          '-out',
          base + '.crt',
          '-days',
          '30',
          '-subj',
          '/CN=' + name,
          '-addext',
          'basicConstraints=critical,CA:' + (root ? 'TRUE' : 'FALSE'),
          ...(root
            ? ['-addext', 'keyUsage=critical,keyCertSign,cRLSign']
            : ['-addext', 'subjectAltName=DNS:' + name + (san === name ? '' : ',DNS:' + san)]),
          ...(!root && chain ? ['-CA', 'issuer.crt', '-CAkey', 'issuer.key'] : []),
        ],
        { cwd: dir, stdio: 'ignore' },
      );
      return readFileSync(join(dir, base + '.crt'), 'utf8');
    }
    const issuer = chain ? issue('ca.' + domain, true) : '';
    const certificate = issue(domain, false);
    return { certificate, privateKey: secret(readFileSync(join(dir, 'leaf.key'), 'utf8')), chain: issuer };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function material(b: ReturnType<typeof pem>) {
  return {
    Certificate: Buffer.from(b.certificate),
    PrivateKey: Buffer.from(b.privateKey),
    ...(b.chain && { CertificateChain: Buffer.from(b.chain) }),
  };
}
export async function until<T>(read: () => Promise<T>, ready: (v: T) => boolean) {
  let result: T;
  await expect
    .poll(
      async () => {
        result = await read();
        return ready(result);
      },
      { timeout: 35000 },
    )
    .toBe(true);
  return result!;
}
export type Given = ReturnType<typeof given>;
export function given(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port);
  const keys = readEmulatorFiles(dir);
  if (!keys) throw new EnvError('Missing emulator keys');
  const options = () => ({
    region: 'us-east-1',
    endpoint: 'https://127.0.0.1:' + port,
    credentials: { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey },
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca: readFileSync(dir + '/ca.pem') }) }),
    maxAttempts: 1,
  });
  const acm = new ACM(options()),
    iam = new IAM(options()),
    dns = new Route53(options()),
    pca = new ACMPCA(options()),
    gateway = new APIGateway(options());
  const prefix = 'ef-' + token().slice(0, 12);
  let index = 0;
  const name = () => prefix + '-' + ++index;
  const domain = () => name() + '.internal';
  const own = (fn: () => Promise<unknown>) =>
    ctx.own({
      dispose: async () => {
        await fn();
      },
    });
  ctx.own({
    dispose: async () => {
      for (const client of [acm, iam, dns, pca, gateway]) client.destroy();
    },
  });
  function hold(CertificateArn: string) {
    own(() =>
      acm.deleteCertificate({ CertificateArn }).catch((e) => {
        if (e.name !== 'ResourceNotFoundException') throw e;
      }),
    );
    return CertificateArn;
  }
  async function imported(d = domain(), Tags = tags, chain = false, san = d) {
    return hold((await acm.importCertificate({ ...material(pem(d, chain, san)), Tags })).CertificateArn!);
  }
  async function request(DomainName = domain(), extra = {}) {
    return hold((await acm.requestCertificate({ DomainName, ...extra })).CertificateArn!);
  }
  const detail = async (CertificateArn: string) => (await acm.describeCertificate({ CertificateArn })).Certificate!;
  const certTags = async (CertificateArn: string) => (await acm.listTagsForCertificate({ CertificateArn })).Tags ?? [];
  async function inventory() {
    const all = [];
    let NextToken: string | undefined;
    do {
      const page = await acm.listCertificates({ Includes: {}, NextToken });
      all.push(...(page.CertificateSummaryList ?? []));
      NextToken = page.NextToken;
    } while (NextToken);
    return all;
  }
  async function zone(Name = domain(), comment = false) {
    const Id = (
      await dns.createHostedZone({
        Name,
        CallerReference: token(),
        ...(comment && { HostedZoneConfig: { Comment: prefix } }),
      })
    )
      .HostedZone!.Id!.split('/')
      .pop()!;
    own(() => dns.deleteHostedZone({ Id }));
    return Id;
  }
  // Enabling export at request time alone does not prepare a certificate for revocation.
  async function exportForLifecycle(CertificateArn: string) {
    const exported = await acm.exportCertificate({ CertificateArn, Passphrase: Buffer.from(secret(token())) });
    secret(exported.PrivateKey!);
  }
  async function issued(Export = 'ENABLED') {
    // A held .internal zone stays pending even with its record. Use the local issuance fixture.
    const base = name() + '.emuforge.test',
      HostedZoneId = await zone(base);
    const arn = await request('www.' + base, { ValidationMethod: 'DNS', Options: { Export } });
    const rr = (
      await until(
        () => detail(arn),
        (d) => !!d.DomainValidationOptions?.[0]?.ResourceRecord,
      )
    ).DomainValidationOptions![0]!.ResourceRecord!;
    const change = (Action: 'UPSERT' | 'DELETE') =>
      dns.changeResourceRecordSets({
        HostedZoneId,
        ChangeBatch: {
          Changes: [
            {
              Action,
              ResourceRecordSet: { Name: rr.Name!, Type: rr.Type!, TTL: 60, ResourceRecords: [{ Value: rr.Value! }] },
            },
          ],
        },
      });
    await change('UPSERT');
    own(() => change('DELETE'));
    await until(
      () => detail(arn),
      (d) => !!d.IssuedAt,
    );
    return arn;
  }
  // PCA retains deleted authorities. Only use on the check's own emulator.
  async function authority(active = false) {
    const CertificateAuthorityArn = (
      await pca.createCertificateAuthority({
        CertificateAuthorityType: 'ROOT',
        CertificateAuthorityConfiguration: {
          KeyAlgorithm: 'RSA_2048',
          SigningAlgorithm: 'SHA256WITHRSA',
          Subject: { CommonName: name() },
        },
      })
    ).CertificateAuthorityArn!;
    if (active) {
      const csr = await until(
        () =>
          pca.getCertificateAuthorityCsr({ CertificateAuthorityArn }).then(
            (r) => r.Csr,
            () => undefined,
          ),
        Boolean,
      );
      const { CertificateArn } = await pca.issueCertificate({
        CertificateAuthorityArn,
        Csr: Buffer.from(csr!),
        SigningAlgorithm: 'SHA256WITHRSA',
        TemplateArn: 'arn:aws:acm-pca:::template/RootCACertificate/V1',
        Validity: { Value: 3650, Type: 'DAYS' },
      });
      const cert = await until(
        () =>
          pca.getCertificate({ CertificateAuthorityArn, CertificateArn }).then(
            (r) => r.Certificate,
            () => undefined,
          ),
        Boolean,
      );
      await pca.importCertificateAuthorityCertificate({ CertificateAuthorityArn, Certificate: Buffer.from(cert!) });
      await until(
        () => pca.describeCertificateAuthority({ CertificateAuthorityArn }),
        (r) => r.CertificateAuthority?.Status === 'ACTIVE',
      );
    }
    return CertificateAuthorityArn;
  }
  async function privateCert() {
    const arn = await request(domain(), {
      CertificateAuthorityArn: await authority(true),
      KeyAlgorithm: 'EC_prime256v1',
    });
    await until(
      () => detail(arn),
      (d) => !!d.IssuedAt,
    );
    return arn;
  }
  async function role(trusted = true) {
    const RoleName = name();
    const { Role } = await iam.createRole({
      RoleName,
      ...(trusted && { Path: '/acm/', Description: prefix }),
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: { Service: trusted ? 'acm-acme.amazonaws.com' : 'lambda.amazonaws.com' },
            Action: ['sts:AssumeRole', 'sts:SetSourceIdentity', 'sts:TagSession'],
          },
        ],
      }),
    });
    own(() => iam.deleteRole({ RoleName }));
    return Role!.Arn!;
  }
  function parent(AcmeEndpointArn: string) {
    // Endpoint deletion also removes its validations and bindings.
    own(() =>
      acm.deleteAcmeEndpoint({ AcmeEndpointArn }).catch((e) => {
        if (e.name !== 'ResourceNotFoundException') throw e;
      }),
    );
    return AcmeEndpointArn;
  }
  async function endpoint(extra = {}) {
    return parent(
      (
        await acm.createAcmeEndpoint({
          AuthorizationBehavior: 'PRE_APPROVED',
          CertificateAuthority: { PublicCertificateAuthority: {} },
          IdempotencyToken: token(),
          ...extra,
        })
      ).AcmeEndpointArn!,
    );
  }
  async function validation(AcmeEndpointArn: string, DnsPrevalidation = {}) {
    return (
      await acm.createAcmeDomainValidation({
        AcmeEndpointArn,
        DomainName: domain(),
        PrevalidationOptions: { DnsPrevalidation },
        IdempotencyToken: token(),
        Tags: tags,
      })
    ).AcmeDomainValidationArn!;
  }
  async function binding(AcmeEndpointArn: string) {
    return (
      await acm.createAcmeExternalAccountBinding({
        AcmeEndpointArn,
        RoleArn: await role(),
        IdempotencyToken: token(),
        Tags: tags,
        Expiration: { Value: 7, Type: 'DAYS' },
      })
    ).ExternalAccountBinding!.AcmeExternalAccountBindingArn!;
  }
  const resourceTags = async (ResourceArn: string) => (await acm.listTagsForResource({ ResourceArn })).Tags ?? [];
  return {
    ctx,
    dir,
    port,
    own,
    acm,
    dns,
    pca,
    gateway,
    iam,
    name,
    domain,
    hold,
    imported,
    request,
    detail,
    certTags,
    inventory,
    zone,
    issued,
    exportForLifecycle,
    authority,
    privateCert,
    role,
    parent,
    endpoint,
    validation,
    binding,
    resourceTags,
  };
}
