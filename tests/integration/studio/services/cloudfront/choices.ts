import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { expect, type StudioCode } from '../../support/request-check';
import { type Given, rows } from './direct';

export function certificate(name: string) {
  const PrivateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }) as string;
  // Feed a pipe to OpenSSL on both macOS and Linux. Never put the PEM in arguments or diagnostics.
  const result = spawnSync(
    'sh',
    [
      '-c',
      'cat | openssl req -new -x509 -key /dev/stdin -days 1 -subj "$1" -addext basicConstraints=critical,CA:TRUE',
      'req',
      '/CN=' + name + '.example.invalid',
    ],
    { input: PrivateKey },
  );
  if (result.status !== 0) throw Error('Failed to generate disposable certificate');
  return { PrivateKey, Certificate: result.stdout };
}
export async function publicKey(g: Given) {
  const EncodedKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
    type: 'spki',
    format: 'pem',
  }) as string;
  const r = await g.cf.createPublicKey({ PublicKeyConfig: { CallerReference: g.name(), Name: g.name(), EncodedKey } });
  const Id = r.PublicKey!.Id!;
  g.own(() => g.cf.deletePublicKey({ Id, IfMatch: r.ETag }));
  return Id;
}
export async function profile(g: Given) {
  const PublicKeyId = await publicKey(g);
  const r = await g.cf.createFieldLevelEncryptionProfile({
    FieldLevelEncryptionProfileConfig: {
      Name: g.name(),
      CallerReference: g.name(),
      EncryptionEntities: rows({ PublicKeyId, ProviderId: g.name(), FieldPatterns: rows('secretfield') }),
    },
  });
  const Id = r.FieldLevelEncryptionProfile!.Id!;
  g.own(() => g.cf.deleteFieldLevelEncryptionProfile({ Id, IfMatch: r.ETag }));
  return Id;
}
export async function staging(g: Given, PrimaryDistributionId: string) {
  const { etag } = await g.read(PrimaryDistributionId);
  const copy = await g.cf.copyDistribution({
    PrimaryDistributionId,
    Staging: true,
    IfMatch: etag,
    CallerReference: g.name(),
  });
  g.track(copy.Distribution!.Id!);
  const policy = await g.cf.createContinuousDeploymentPolicy({
    ContinuousDeploymentPolicyConfig: {
      Enabled: true,
      StagingDistributionDnsNames: rows(copy.Distribution!.DomainName!),
      TrafficConfig: { Type: 'SingleWeight', SingleWeightConfig: { Weight: 0.05 } },
    },
  });
  const Id = policy.ContinuousDeploymentPolicy!.Id!;
  g.own(async () =>
    g.cf.deleteContinuousDeploymentPolicy({
      Id,
      IfMatch: (await g.cf.getContinuousDeploymentPolicyConfig({ Id })).ETag,
    }),
  );
  return Id;
}
type Option = { value: string; label: string; description?: string };
export function option(value: string, label: string, ...parts: unknown[]): Option {
  const description = parts.filter((x) => x !== undefined && x !== '').join(' · ');
  return { value, label, description: description || undefined };
}
type Page = { items: Option[]; next?: string };
type Source = {
  read(endpoint: string, filter: string, marker: string | undefined, signal: AbortSignal): Promise<Page>;
};
export function sources(studio: StudioCode) {
  return studio.load<Record<string, (...args: any[]) => Source>>(
    'providers/aws/area/services/cloudfront/choices/sources.ts',
  );
}
export async function compare(
  studio: StudioCode,
  source: Source,
  expected: string[],
  direct: (marker?: string) => Promise<Page>,
  filter = '',
) {
  const seen: string[] = [];
  const visited = new Set<string | undefined>();
  let marker: string | undefined;
  do {
    const actual = await source.read(studio.endpoint, filter, marker, studio.signal);
    let page: Page;
    do {
      expect(visited.has(marker)).toBe(false);
      visited.add(marker);
      page = await direct(marker);
      marker = page.next;
    } while (!page.items.length && marker);
    expect(actual).toEqual(page);
    seen.push(...actual.items.map((x) => x.value));
    marker = actual.next;
  } while (marker);
  expect(visited.size).toBeGreaterThan(1);
  expect(seen).toEqual(expect.arrayContaining(expected));
}
