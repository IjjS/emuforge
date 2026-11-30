// What Secrets Manager's request checks share (issue 731, design "What changes" 2): the loaders of Studio's own
// modules of the service, and the direct calls the `secretsmanager-*.requests.spec.ts` files arrange their Given
// with and compare with. Nothing here takes a `page`, and nothing is imported from the support of the browser checks
// (`fixture.ts`, `screen.ts`): the rotation function below is a maker of the request checks' own.
//
// - Loaders: each gives a module of `studio/src/providers/aws/area/services/secretsmanager/` as it is on disk.
// - `refused`: the failure a request function rejected with (`error.failure`).
// - `seeded`: the check's prefix, the direct clients with the emulator's key, the makers of a Given and the cleanup.
//   A secret is deleted without recovery when a direct `ListSecrets`, planned deletions included, still names it;
//   whether one is held is read from that list, so the cleanup holds no code of the emulator's. A KMS key cannot be
//   deleted: it is scheduled for deletion with the shortest window KMS allows (R3.5).
// - `codeOf`: the code of the emulator's answer to a request asked directly, for a line that compares a code.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { EC2 } from '@aws-sdk/client-ec2';
import { IAM } from '@aws-sdk/client-iam';
import { KMS } from '@aws-sdk/client-kms';
import { Lambda } from '@aws-sdk/client-lambda';
import {
  SecretsManager,
  type CreateSecretCommandInput,
  type DeleteSecretCommandInput,
  type DescribeSecretCommandOutput,
  type GetRandomPasswordCommandInput,
  type GetSecretValueCommandInput,
  type GetSecretValueCommandOutput,
  type ListSecretVersionIdsCommandInput,
  type ListSecretVersionIdsCommandOutput,
  type ListSecretsCommandInput,
  type ListSecretsCommandOutput,
  type PutSecretValueCommandInput,
  type ReplicaRegionType,
  type RestoreSecretCommandInput,
  type RotateSecretCommandInput,
  type SecretListEntry,
  type SecretVersionsListEntry,
  type TagResourceCommandInput,
  type UntagResourceCommandInput,
  type UpdateSecretCommandInput,
  type UpdateSecretVersionStageCommandInput,
  type ValidateResourcePolicyCommandOutput,
} from '@aws-sdk/client-secrets-manager';
import { strToU8, zipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';

const SOURCE = 'providers/aws/area/services/secretsmanager';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

/** A failure of a request as Studio's code carries it (`error.failure`). */
export interface Failure {
  kind: string;
  operation?: string;
  code?: string;
  message?: string;
}

export interface Api {
  listSecrets(endpoint: string, input: ListSecretsCommandInput, signal: AbortSignal): Promise<ListSecretsCommandOutput>;
  describeSecret(endpoint: string, name: string, signal: AbortSignal): Promise<DescribeSecretCommandOutput>;
  getSecretValue(
    endpoint: string,
    input: GetSecretValueCommandInput,
    signal: AbortSignal,
  ): Promise<GetSecretValueCommandOutput>;
}

export interface LifecycleApi {
  createSecret(endpoint: string, input: CreateSecretCommandInput, signal: AbortSignal): Promise<{ Name?: string; ARN?: string }>;
  getRandomPassword(
    endpoint: string,
    input: GetRandomPasswordCommandInput,
    signal: AbortSignal,
  ): Promise<{ RandomPassword?: string }>;
  updateSecret(endpoint: string, input: UpdateSecretCommandInput, signal: AbortSignal): Promise<unknown>;
  putSecretValue(endpoint: string, input: PutSecretValueCommandInput, signal: AbortSignal): Promise<{ VersionId?: string }>;
  tagResource(endpoint: string, input: TagResourceCommandInput, signal: AbortSignal): Promise<unknown>;
  untagResource(endpoint: string, input: UntagResourceCommandInput, signal: AbortSignal): Promise<unknown>;
  deleteSecret(endpoint: string, input: DeleteSecretCommandInput, signal: AbortSignal): Promise<unknown>;
  restoreSecret(endpoint: string, input: RestoreSecretCommandInput, signal: AbortSignal): Promise<unknown>;
}

export interface VersionsPolicyApi {
  listSecretVersionIds(
    endpoint: string,
    input: ListSecretVersionIdsCommandInput,
    signal: AbortSignal,
  ): Promise<ListSecretVersionIdsCommandOutput>;
  updateSecretVersionStage(
    endpoint: string,
    input: UpdateSecretVersionStageCommandInput,
    signal: AbortSignal,
  ): Promise<unknown>;
  getResourcePolicy(endpoint: string, name: string, signal: AbortSignal): Promise<{ ResourcePolicy?: string }>;
  validateResourcePolicy(
    endpoint: string,
    name: string,
    document: string,
    signal: AbortSignal,
  ): Promise<ValidateResourcePolicyCommandOutput>;
  putResourcePolicy(
    endpoint: string,
    name: string,
    document: string,
    blockPublicPolicy: boolean,
    signal: AbortSignal,
  ): Promise<unknown>;
  deleteResourcePolicy(endpoint: string, name: string, signal: AbortSignal): Promise<unknown>;
}

export interface RotationReplicationApi {
  rotateSecret(endpoint: string, input: RotateSecretCommandInput, signal: AbortSignal): Promise<unknown>;
  cancelRotateSecret(endpoint: string, name: string, signal: AbortSignal): Promise<unknown>;
  replicateSecret(endpoint: string, name: string, replica: ReplicaRegionType, signal: AbortSignal): Promise<unknown>;
  removeReplica(endpoint: string, name: string, region: string, signal: AbortSignal): Promise<unknown>;
}

export interface RegionChoices {
  regionOfArn(arn: string | undefined): string | undefined;
  regionChoices(
    endpoint: string | undefined,
    excluded: readonly string[],
  ): {
    read(
      endpoint: string,
      typed: string,
      token: string | undefined,
      signal: AbortSignal,
    ): Promise<{ items: { code: string }[]; next?: string }>;
  };
}

export interface ExamplePolicy {
  examplePolicy(arn: string | undefined): string | undefined;
}

export interface SecretDraftModule {
  DEFAULT_KEY_ALIAS: string;
  secretValueInput(
    draft: { format: 'string' | 'binary'; text: string; file: File | undefined },
    signal: AbortSignal,
  ): Promise<{ SecretString: string } | { SecretBinary: Uint8Array }>;
}

export const secretsApi = (studio: StudioCode) => studio.load<Api>(`${SOURCE}/api.ts`);
export const lifecycleApi = (studio: StudioCode) => studio.load<LifecycleApi>(`${SOURCE}/lifecycle-api.ts`);
export const versionsPolicyApi = (studio: StudioCode) =>
  studio.load<VersionsPolicyApi>(`${SOURCE}/versions-policy-api.ts`);
export const rotationReplicationApi = (studio: StudioCode) =>
  studio.load<RotationReplicationApi>(`${SOURCE}/rotation-replication-api.ts`);
export const regionSource = (studio: StudioCode) => studio.load<RegionChoices>(`${SOURCE}/region-choices.ts`);
export const examplePolicyModule = (studio: StudioCode) =>
  studio.load<ExamplePolicy>(`${SOURCE}/components/versions-policy/example-policy.ts`);
export const secretDraft = (studio: StudioCode) =>
  studio.load<SecretDraftModule>(`${SOURCE}/components/lifecycle/secret-draft.ts`);

/** The failure `call` rejects with; the check fails when it resolves or rejects with no failure of Studio's. */
export async function refused(what: string, call: Promise<unknown>): Promise<Failure> {
  let error: unknown;
  let resolved = false;
  try {
    await call;
    resolved = true;
  } catch (e) {
    error = e;
  }
  expect(resolved, `${what} rejects`).toBe(false);
  const failure = (error as { failure?: unknown } | null)?.failure;
  expect(typeof failure === 'object' && failure !== null, `${what} rejects with a failure: ${String(error)}`).toBe(
    true,
  );
  return failure as Failure;
}

/** The code the emulator answers a request asked directly with; an environment failure when it is not refused. */
export async function codeOf(what: string, call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    if (typeof name === 'string' && name !== '') return name;
    throw new EnvError(`${what}: the emulator's refusal names no code: ${String(error)}`);
  }
  throw new EnvError(`${what}: the emulator did not refuse it`);
}

// ---------------------------------------------------------------------------------------------------------------
// Direct calls: straight to the run's emulator, with its own key.
// ---------------------------------------------------------------------------------------------------------------

function config(ctx: Ctx, port: number) {
  const dir = emulatorDir(ctx.home, port);
  const credentials = readEmulatorFiles(dir);
  if (!credentials) throw new EnvError('the emulator wrote no credentials');
  return {
    endpoint: `https://127.0.0.1:${String(port)}`,
    region: 'us-east-1',
    credentials: { accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey },
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
    maxAttempts: 1,
  };
}

/** The most pages a direct list is followed before the check gives up. */
const MOST_PAGES = 1000;

export type Seeded = ReturnType<typeof seeded>;

/**
 * The Given of one check: every secret made through `secret` or named with `own` is deleted without recovery when
 * the check ends, every key made with `key` is scheduled for deletion, and a rotation function is deleted with its
 * role.
 */
export function seeded(ctx: Ctx, tag: string) {
  const port = ctx.emulatorPort;
  const prefix = checkPrefix(ctx, `sm-${tag}`);
  const sm = new SecretsManager(config(ctx, port));
  const kms = new KMS(config(ctx, port));
  const ec2 = new EC2(config(ctx, port));
  const iam = new IAM(config(ctx, port));
  const lambda = new Lambda(config(ctx, port));
  const names = new Set<string>();
  const keys: string[] = [];
  const functions: string[] = [];
  const roles: string[] = [];

  /** Every secret a direct `ListSecrets` gives, planned deletions included or not, over its pages. */
  async function listed(planned: boolean): Promise<SecretListEntry[]> {
    const found: SecretListEntry[] = [];
    let token: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await sm.listSecrets({ IncludePlannedDeletion: planned, MaxResults: 100, NextToken: token });
      found.push(...(page.SecretList ?? []));
      token = page.NextToken;
      if (!token) return found;
    }
    throw new EnvError(`a direct ListSecrets did not end in ${String(MOST_PAGES)} pages`);
  }

  const held = async (): Promise<Set<string>> =>
    new Set((await listed(true)).flatMap((secret) => (secret.Name ? [secret.Name] : [])));

  ctx.own({
    dispose: async () => {
      const failed: unknown[] = [];
      const each = async <T>(of: Iterable<T>, remove: (one: T) => Promise<unknown>): Promise<void> => {
        for (const one of of) await remove(one).catch((error: unknown) => failed.push(error));
      };
      try {
        const present = await held();
        await each(names, async (name) => {
          if (!present.has(name)) return;
          try {
            const regions = ((await sm.describeSecret({ SecretId: name })).ReplicationStatus ?? []).flatMap((replica) =>
              replica.Region ? [replica.Region] : [],
            );
            if (regions.length > 0)
              await sm.removeRegionsFromReplication({ SecretId: name, RemoveReplicaRegions: regions });
            await sm.deleteSecret({ SecretId: name, ForceDeleteWithoutRecovery: true });
          } catch (error) {
            // The secret may have been purged between the list and the removal: the list decides, read again.
            ctx.log(`cleanup: removing ${name} failed: ${String(error)}`);
            const still = (await listed(true)).find((secret) => secret.Name === name);
            if (still !== undefined && still.DeletedDate === undefined) throw error;
          }
        });
        // Each kind is removed on its own: a removal that fails leaves the others to be tried, and is thrown after.
        await each(functions, (FunctionName) => lambda.deleteFunction({ FunctionName }));
        await each(roles, (RoleName) => iam.deleteRole({ RoleName }));
        await each(keys, (KeyId) => kms.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 7 }));
        if (failed.length > 0) throw failed[0];
      } finally {
        for (const client of [sm, kms, ec2, iam, lambda]) client.destroy();
      }
    },
  });

  return {
    port,
    prefix,
    sm,
    /** Names `name` for the cleanup (a secret Studio's code makes) and returns it. */
    own(name: string): string {
      names.add(name);
      return name;
    },
    /** A direct `CreateSecret`; a string of the check's unless `input` says otherwise. Returns the name. */
    async secret(name: string, input: Partial<CreateSecretCommandInput> = {}): Promise<string> {
      names.add(name);
      await sm.createSecret({ Name: name, ...(input.SecretBinary ? {} : { SecretString: 'given' }), ...input });
      return name;
    },
    /** What a direct `DescribeSecret` reports. */
    describe: (name: string) => sm.describeSecret({ SecretId: name }),
    /** What a direct `GetSecretValue` reports, of the current version or of `version`. */
    value: (name: string, version?: string) => sm.getSecretValue({ SecretId: name, VersionId: version }),
    /** The versions a direct `ListSecretVersionIds` gives, deprecated ones included, by id. */
    async versions(name: string, size?: number): Promise<SecretVersionsListEntry[]> {
      const answer = await sm.listSecretVersionIds({ SecretId: name, IncludeDeprecated: true, MaxResults: size });
      return answer.Versions ?? [];
    },
    /** The document a direct `GetResourcePolicy` reports, or `undefined`. */
    async policy(name: string): Promise<string | undefined> {
      return (await sm.getResourcePolicy({ SecretId: name })).ResourcePolicy;
    },
    listed,
    /** A KMS key made directly; its ARN. */
    async key(): Promise<string> {
      const made = (await kms.createKey({ Description: `${ctx.id} ${tag}` })).KeyMetadata;
      if (!made?.Arn || !made.KeyId) throw new EnvError('a direct CreateKey gave no key');
      keys.push(made.KeyId);
      return made.Arn;
    },
    /** The Region codes a direct `DescribeRegions` gives. */
    async regions(): Promise<string[]> {
      return ((await ec2.describeRegions({})).Regions ?? []).flatMap((region) =>
        region.RegionName ? [region.RegionName] : [],
      );
    },
    /** A function Secrets Manager may invoke, made directly with a role of its own; its ARN as Lambda reports it. */
    async rotationFunction(): Promise<string> {
      const name = `${prefix}-rotation`.slice(0, 64);
      const role = await iam.createRole({
        RoleName: name,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: '2012-10-17',
          Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
        }),
      });
      roles.push(name);
      if (!role.Role?.Arn) throw new EnvError('a direct CreateRole gave no ARN');
      await lambda.createFunction({
        FunctionName: name,
        Role: role.Role.Arn,
        Runtime: 'python3.12',
        Handler: 'index.handler',
        Code: { ZipFile: zipSync({ 'index.py': strToU8('def handler(event, context): return {}\n') }) },
      });
      functions.push(name);
      await lambda.addPermission({
        FunctionName: name,
        StatementId: 'rotation',
        Action: 'lambda:InvokeFunction',
        Principal: 'secretsmanager.amazonaws.com',
      });
      const arn = (await lambda.getFunctionConfiguration({ FunctionName: name })).FunctionArn;
      if (!arn) throw new EnvError('a direct GetFunctionConfiguration gave no ARN');
      return arn;
    },
  };
}
