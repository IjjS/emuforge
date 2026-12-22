import {
  ECR,
  TemplateNotFoundException,
  type CreateRepositoryCreationTemplateCommandInput as Create,
  type UpdateRepositoryCreationTemplateCommandInput as Update,
  type RepositoryCreationTemplate,
} from '@aws-sdk/client-ecr';
import { KMS } from '@aws-sdk/client-kms';
import { IAM } from '@aws-sdk/client-iam';

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { REGION } from './ecr-direct';

export function filters(...values: string[]) {
  return values.map((filter) => ({ filterType: 'WILDCARD' as const, filter }));
}

export function expectUpdated(before: RepositoryCreationTemplate, input: Update, after: RepositoryCreationTemplate) {
  const expected = { ...before, ...input, updatedAt: after.updatedAt };
  if (input.resourceTags?.length === 0) delete expected.resourceTags;
  expect(after).toEqual(expected);
}

export function templates(ctx: Ctx, port = ctx.emulatorPort) {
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

  const kms = new KMS(config);
  const keyIds: string[] = [];
  const aliases: string[] = [];
  const prefixes = new Set<string>();
  const roles: string[] = [];
  const base =
    'ef-' +
    createHash('sha256')
      .update(ctx.runId + ':' + ctx.id)
      .digest('hex')
      .slice(0, 18);
  const prefix = base + '/images';
  async function role() {
    const RoleName = `${base}-r${roles.length}`;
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

  async function key(kind: 'ordinary' | 'alias' | 'disabled' | 'rsa' = 'ordinary') {
    const name = base + '-key-' + keyIds.length;
    const { KeyMetadata: m } = await kms.createKey({
      Description: name,
      ...(kind === 'rsa' ? ({ KeySpec: 'RSA_2048', KeyUsage: 'ENCRYPT_DECRYPT' } as const) : {}),
    });
    if (!m?.KeyId || !m.Arn) throw new EnvError('Missing KMS key identity');
    keyIds.push(m.KeyId);
    if (kind === 'alias') {
      const AliasName = 'alias/' + name;
      await kms.createAlias({ AliasName, TargetKeyId: m.KeyId });
      aliases.push(AliasName);
    }
    if (kind === 'disabled') await kms.disableKey({ KeyId: m.KeyId });
    return m.Arn;
  }

  async function populated(): Promise<Create> {
    return {
      prefix,
      appliedFor: ['REPLICATION', 'PULL_THROUGH_CACHE'],
      description: 'Stored template',
      customRoleArn: await role(),
      encryptionConfiguration: { encryptionType: 'KMS', kmsKey: await key() },
      resourceTags: [
        { Key: 'team', Value: 'one' },
        { Key: 'stage', Value: 'test' },
      ],
      imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
      imageTagMutabilityExclusionFilters: filters('release*', 'latest'),
      repositoryPolicy: 'repository text\n  <example> & more',
      lifecyclePolicy: 'lifecycle text\n  second line',
    };
  }
  function describe(name = prefix) {
    return ecr.describeRepositoryCreationTemplates({ prefixes: [name] });
  }
  async function read(name = prefix) {
    const direct = await describe(name);
    const template = direct.repositoryCreationTemplates?.find((t) => t.prefix === name);
    if (!template) throw new Error('No exact template for ' + name);
    return { registryId: direct.registryId, template };
  }
  async function absent() {
    expect((await describe()).repositoryCreationTemplates ?? []).toEqual([]);
  }
  function own(name = prefix) {
    prefixes.add(name);
    return name;
  }
  async function make(input: Create = { prefix, appliedFor: [] }) {
    await ecr.createRepositoryCreationTemplate({ ...input, prefix: own(input.prefix!) });
    return read(input.prefix);
  }
  async function remove() {
    await ecr.deleteRepositoryCreationTemplate({ prefix });
    prefixes.delete(prefix);
    await absent();
  }
  ctx.own({
    dispose: async () => {
      const errors: unknown[] = [];
      async function cleanup(run: () => Promise<unknown>) {
        try {
          await run();
        } catch (error) {
          errors.push(error);
        }
      }
      try {
        for (const name of prefixes) {
          await cleanup(async () => {
            try {
              await ecr.deleteRepositoryCreationTemplate({ prefix: name });
            } catch (error) {
              if (!(error instanceof TemplateNotFoundException)) throw error;
            }
          });
        }
        for (const RoleName of roles) await cleanup(() => iam.deleteRole({ RoleName }));
        for (const AliasName of aliases) await cleanup(() => kms.deleteAlias({ AliasName }));
        for (const KeyId of keyIds) await cleanup(() => kms.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 7 }));
        if (errors.length) throw new AggregateError(errors, 'Template fixture cleanup failed');
      } finally {
        ecr.destroy();
        iam.destroy();
        kms.destroy();
      }
    },
  });
  return { ecr, kms, prefix, key, role, make, own, read, describe, absent, remove, populated };
}
