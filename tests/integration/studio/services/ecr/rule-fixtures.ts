import {
  ECR,
  PullThroughCacheRuleNotFoundException,
  type CreatePullThroughCacheRuleCommandInput,
} from '@aws-sdk/client-ecr';
import { IAM } from '@aws-sdk/client-iam';
import { SecretsManager } from '@aws-sdk/client-secrets-manager';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { REGION } from './ecr-direct';

export const ECR_HOST = '123456789012.dkr.ecr.eu-west-1.amazonaws.com';
export const DOCKER = 'registry-1.docker.io';
export const ELIGIBLE = 'ecr-pullthroughcache/';
export const UPSTREAM = 'team/base';

export function rules(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port);
  const keys = readEmulatorFiles(dir);
  if (!keys) throw new EnvError('the emulator wrote no credentials');
  const config = {
    endpoint: `https://127.0.0.1:${port}`,
    region: REGION,
    credentials: { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey },
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
    maxAttempts: 1,
  };
  const ecr = new ECR(config);
  const iam = new IAM(config);
  const secrets = new SecretsManager(config);
  // Leave room for a page index and trailing slash within the form's 30 characters.
  const prefix =
    'ef-' +
    createHash('sha256')
      .update(ctx.runId + ':' + ctx.id)
      .digest('hex')
      .slice(0, 18);
  const prefixes = new Set<string>();
  const roles: string[] = [];
  const names: string[] = [];

  async function lookup(key: string) {
    try {
      const result = await ecr.describePullThroughCacheRules({ ecrRepositoryPrefixes: [key] });
      const rows = result.pullThroughCacheRules ?? [];
      if (rows.length !== 1 || rows[0]?.ecrRepositoryPrefix !== key) throw new Error('Unexpected targeted rule answer');
      return rows[0];
    } catch (error) {
      if (error instanceof PullThroughCacheRuleNotFoundException) return undefined;
      throw error;
    }
  }

  async function read(key: string) {
    const row = await lookup(key);
    if (!row) throw new Error(`No rule for ${key}`);
    return row;
  }

  function own(key: string) {
    prefixes.add(key);
    return key;
  }

  async function make(
    key: string,
    upstreamRegistryUrl = 'quay.io',
    options: Partial<CreatePullThroughCacheRuleCommandInput> = {},
  ) {
    await ecr.createPullThroughCacheRule({ ecrRepositoryPrefix: own(key), upstreamRegistryUrl, ...options });
    return read(key);
  }

  async function role() {
    const RoleName = `${prefix}-r${roles.length}`;
    const { Role } = await iam.createRole({
      RoleName,
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { Service: 'ecr.amazonaws.com' }, Action: 'sts:AssumeRole' }],
      }),
    });
    roles.push(RoleName);
    if (!Role?.Arn) throw new EnvError('No ARN from CreateRole');
    return Role.Arn;
  }

  async function secret(base = ELIGIBLE) {
    const Name = `${base}${prefix}-s${names.length}`;
    const { ARN } = await secrets.createSecret({ Name, SecretString: '{}' });
    names.push(Name);
    if (!ARN) throw new EnvError('No ARN from CreateSecret');
    return ARN;
  }

  async function references() {
    return { credentialArn: await secret(), customRoleArn: await role(), upstreamRepositoryPrefix: UPSTREAM };
  }

  ctx.own({
    dispose: async () => {
      try {
        for (const ecrRepositoryPrefix of prefixes) {
          try {
            await ecr.deletePullThroughCacheRule({ ecrRepositoryPrefix });
          } catch (error) {
            if (!(error instanceof PullThroughCacheRuleNotFoundException)) throw error;
          }
        }
        for (const RoleName of roles) await iam.deleteRole({ RoleName });
        for (const SecretId of names) await secrets.deleteSecret({ SecretId, ForceDeleteWithoutRecovery: true });
      } finally {
        ecr.destroy();
        iam.destroy();
        secrets.destroy();
      }
    },
  });
  return { ecr, iam, secrets, prefix, own, lookup, read, make, role, secret, references, roles };
}
