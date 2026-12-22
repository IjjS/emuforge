import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  ECR,
  RegistryPolicyNotFoundException,
  SigningConfigurationNotFoundException,
  type ReplicationRule,
  type SigningRule,
} from '@aws-sdk/client-ecr';
import { EC2 } from '@aws-sdk/client-ec2';
import { IAM } from '@aws-sdk/client-iam';
import { Signer } from '@aws-sdk/client-signer';
import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { REGION } from './ecr-direct';
import { filters } from './template-fixtures';

export const scope = 'REGISTRY_POLICY_SCOPE';
export const blob = 'BLOB_MOUNTING';
export const basic = 'BASIC_SCAN_TYPE_VERSION';

export function scanning(scanType: 'BASIC' | 'ENHANCED', ...patterns: string[]) {
  return {
    scanType,
    rules: [
      {
        scanFrequency: scanType === 'BASIC' ? ('MANUAL' as const) : ('CONTINUOUS_SCAN' as const),
        repositoryFilters: filters(...patterns),
      },
      { scanFrequency: 'SCAN_ON_PUSH' as const, repositoryFilters: filters('release*') },
    ],
  };
}

export function signing(signingProfileArn: string, ...patterns: string[]): SigningRule {
  return {
    signingProfileArn,
    ...(patterns.length
      ? { repositoryFilters: patterns.map((filter) => ({ filter, filterType: 'WILDCARD_MATCH' as const })) }
      : {}),
  };
}

// Every seeded resource belongs to the check's registered OwnEmulator. Disposing it
// removes the entire registry, including irreversible scope and profile changes.
export async function registry(ctx: Ctx, port: number) {
  const dir = emulatorDir(ctx.home, port);
  const keys = readEmulatorFiles(dir);
  if (!keys) throw new EnvError('Missing local emulator credentials');
  const config = {
    endpoint: 'https://127.0.0.1:' + port,
    region: REGION,
    credentials: { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey },
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
    maxAttempts: 1,
  };
  const ecr = new ECR(config),
    iam = new IAM(config),
    signer = new Signer(config),
    ec2 = new EC2(config);
  ctx.own({
    dispose: async () => {
      for (const client of [ecr, iam, signer, ec2]) client.destroy();
    },
  });
  const base =
    'ef' +
    createHash('sha256')
      .update(ctx.runId + ':' + ctx.id)
      .digest('hex')
      .slice(0, 16);
  const { registryId } = await ecr.describeRegistry({});
  if (!registryId) throw new EnvError('Missing registry ID');
  const profileArn = 'arn:aws:signer:' + REGION + ':' + registryId + ':/signing-profiles/' + base;
  const other = { region: REGION, registryId: registryId === '012345678901' ? '012345678902' : '012345678901' };
  const unlisted = { region: 'cn-north-1', registryId };
  const mixed: ReplicationRule[] = [
    {
      destinations: [other, { region: 'us-west-2', registryId }, other],
      repositoryFilters: ['dev/', 'prod/', 'dev/'].map((filter) => ({ filter, filterType: 'PREFIX_MATCH' })),
    },
    { destinations: [unlisted] },
  ];
  function policy(replace = false) {
    return JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Sid: base,
            Effect: 'Allow',
            Principal: { AWS: 'arn:aws:iam::' + registryId + ':root' },
            Action: replace ? 'ecr:BatchImportUpstreamImage' : 'ecr:ReplicateImage',
            Resource: 'arn:aws:ecr:' + REGION + ':' + registryId + ':repository/*',
          },
        ],
      },
      null,
      replace ? 2 : 0,
    );
  }
  async function saved(policyText: string) {
    const direct = await ecr.getRegistryPolicy({});
    expect(direct.registryId).toBe(registryId);
    expect(JSON.parse(direct.policyText!)).toEqual(JSON.parse(policyText));
    return direct.policyText!;
  }
  async function seedPolicy() {
    const policyText = policy();
    await ecr.putRegistryPolicy({ policyText });
    return saved(policyText);
  }
  const noPolicy = () => expect(ecr.getRegistryPolicy({})).rejects.toBeInstanceOf(RegistryPolicyNotFoundException);
  const noSigning = () =>
    expect(ecr.getSigningConfiguration({})).rejects.toBeInstanceOf(SigningConfigurationNotFoundException);
  const replicate = (rules: ReplicationRule[]) =>
    ecr.putReplicationConfiguration({ replicationConfiguration: { rules } });
  const sign = (rules: SigningRule[]) => ecr.putSigningConfiguration({ signingConfiguration: { rules } });
  async function profile(i = 0, cancel = false) {
    const profileName = base + i;
    const { arn } = await signer.putSigningProfile({ profileName, platformId: 'Notation-OCI-SHA384-ECDSA' });
    if (!arn) throw new EnvError('Missing signing profile ARN');
    if (cancel) await signer.cancelSigningProfile({ profileName });
    return arn;
  }
  async function principal(kind: 'user' | 'role', i = 0) {
    const Path = '/team/' + base + '/',
      name = base + i;
    const arn =
      kind === 'user'
        ? (await iam.createUser({ UserName: name, Path })).User?.Arn
        : (
            await iam.createRole({
              RoleName: name,
              Path,
              Description: 'Build ' + name,
              AssumeRolePolicyDocument: JSON.stringify({
                Version: '2012-10-17',
                Statement: [{ Effect: 'Allow', Principal: { Service: 'ecr.amazonaws.com' }, Action: 'sts:AssumeRole' }],
              }),
            })
          ).Role?.Arn;
    if (!arn) throw new EnvError('Missing IAM principal ARN');
    return arn;
  }
  const register = (principalArn: string) => ecr.registerPullTimeUpdateExclusion({ principalArn });
  async function exclusions(count = 2) {
    const prefix = 'arn:aws:iam::' + registryId + ':user/team/' + base + '/';
    const arns = Array.from(
      { length: count },
      (_, i) => prefix + (i === 0 ? 'Build' : i === 1 ? 'build' : 'worker' + i),
    );
    for (const arn of arns) await register(arn);
    return arns;
  }
  async function members() {
    const page = await ecr.listPullTimeUpdateExclusions({});
    expect(page.nextToken).toBeUndefined();
    return page.pullTimeUpdateExclusions ?? [];
  }
  async function accounts() {
    return Promise.all(
      [basic, scope, blob].map(async (name) => {
        const answer = await ecr.getAccountSetting({ name });
        return { name: answer.name, value: answer.value };
      }),
    );
  }
  return {
    ecr,
    iam,
    signer,
    ec2,
    registryId,
    profileArn,
    other,
    unlisted,
    mixed,
    policy,
    saved,
    seedPolicy,
    noPolicy,
    noSigning,
    replicate,
    sign,
    profile,
    principal,
    register,
    exclusions,
    members,
    accounts,
  };
}
