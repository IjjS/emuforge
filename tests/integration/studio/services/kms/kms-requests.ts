// What KMS's request checks share (issue 731, design "What changes" 2): the loaders of Studio's own modules of the
// service, and the direct calls the `kms-*.requests.spec.ts` files arrange their Given with and compare with. Nothing
// here takes a `page`, and nothing is imported from the support of the browser checks (`fixture.ts`, `screen.ts`).
//
// - Loaders: each gives a module of `studio/src/providers/aws/area/services/kms/` as it is on disk.
// - `refused`, `codeOf`: Studio's failure of a rejected request, and the code of the emulator's answer to a request
//   asked directly, for a line that compares the two.
// - `seeded`: the check's prefix, the direct clients with the emulator's key, the makers of a Given and the cleanup.
//   A KMS key cannot be deleted (R3.5): it stays in the run's emulator. The cleanup deletes the aliases the check made
//   that a direct `ListAliases` still names, revokes the grants a direct `ListGrants` gives for each key, and schedules
//   the deletion of each key that a direct `DescribeKey` reports with no deletion date, with the shortest window KMS
//   allows. What is held is read from those answers, so the cleanup holds no code of the emulator's.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { IAM } from '@aws-sdk/client-iam';
import {
  KMS,
  type AliasListEntry,
  type CreateKeyCommandInput,
  type GetKeyRotationStatusCommandOutput,
  type GrantListEntry,
  type KeyMetadata,
  type RotationsListEntry,
  type Tag,
} from '@aws-sdk/client-kms';
import { SSM } from '@aws-sdk/client-ssm';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';

const SOURCE = 'providers/aws/area/services/kms';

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

export interface Page<T> {
  items: T[];
  next?: string;
}

export interface CustomerKey {
  id: string;
  aliases: string[];
  state: string | undefined;
  description: string | undefined;
}

export interface NewKey {
  spec: string;
  usage: string;
  multiRegion: boolean;
  description: string;
  tags: readonly { key: string; value: string }[];
}

export interface Api {
  KEY_PAGE_SIZE: number;
  describeKey(endpoint: string, keyId: string, signal: AbortSignal): Promise<KeyMetadata | null>;
  listKeyAliases(endpoint: string, keyId: string, marker: string | undefined, signal: AbortSignal): Promise<Page<string>>;
  listCustomerKeys(endpoint: string, marker: string | undefined, signal: AbortSignal): Promise<Page<CustomerKey>>;
  createKeyOfKind(endpoint: string, key: NewKey, signal: AbortSignal): Promise<string>;
}

export interface LifecycleApi {
  createKey(endpoint: string, description: string, signal: AbortSignal): Promise<string>;
  updateKeyDescription(endpoint: string, keyId: string, description: string, signal: AbortSignal): Promise<unknown>;
  disableKey(endpoint: string, keyId: string, signal: AbortSignal): Promise<unknown>;
  enableKey(endpoint: string, keyId: string, signal: AbortSignal): Promise<unknown>;
  scheduleKeyDeletion(endpoint: string, keyId: string, days: number, signal: AbortSignal): Promise<unknown>;
  cancelKeyDeletion(endpoint: string, keyId: string, signal: AbortSignal): Promise<unknown>;
}

export interface KeyTag {
  name: string;
  value: string;
}

export interface LabelsApi {
  listKeyTags(endpoint: string, keyId: string, marker: string | undefined, signal: AbortSignal): Promise<Page<KeyTag>>;
  createAlias(endpoint: string, alias: string, keyId: string, signal: AbortSignal): Promise<unknown>;
  updateAlias(endpoint: string, alias: string, targetId: string, signal: AbortSignal): Promise<unknown>;
  deleteAlias(endpoint: string, alias: string, signal: AbortSignal): Promise<unknown>;
  tagKey(endpoint: string, keyId: string, tag: KeyTag, signal: AbortSignal): Promise<unknown>;
  untagKey(endpoint: string, keyId: string, name: string, signal: AbortSignal): Promise<unknown>;
}

export interface KeyGrant {
  id: string;
  grantee: string | undefined;
  operations: string[];
}

export interface NewGrant {
  grantee: string;
  operations: string[];
  retiring?: string;
  name?: string;
}

export interface AccessApi {
  DEFAULT_POLICY: string;
  hasDefaultPolicy(endpoint: string, keyId: string, signal: AbortSignal): Promise<boolean>;
  getDefaultPolicy(endpoint: string, keyId: string, signal: AbortSignal): Promise<string>;
  putDefaultPolicy(endpoint: string, keyId: string, document: string, signal: AbortSignal): Promise<unknown>;
  listGrants(endpoint: string, keyId: string, marker: string | undefined, signal: AbortSignal): Promise<Page<KeyGrant>>;
  createGrant(endpoint: string, keyId: string, grant: NewGrant, signal: AbortSignal): Promise<void>;
  revokeGrant(endpoint: string, keyId: string, grantId: string, signal: AbortSignal): Promise<unknown>;
}

export interface RotationApi {
  getKeyRotationStatus(endpoint: string, keyId: string, signal: AbortSignal): Promise<GetKeyRotationStatusCommandOutput>;
  listKeyRotations(
    endpoint: string,
    keyId: string,
    marker: string | undefined,
    signal: AbortSignal,
  ): Promise<Page<RotationsListEntry>>;
  changeKeyRotation(
    endpoint: string,
    keyId: string,
    action: 'enable' | 'disable' | 'rotate',
    signal: AbortSignal,
  ): Promise<unknown>;
}

export interface AliasTargetChoice {
  id: string;
  arn: string;
  aliases: readonly string[];
  spec?: string;
  state?: string;
  description?: string;
}

export interface PrincipalChoice {
  kind: 'account' | 'role' | 'user';
  arn: string;
  name: string;
  path?: string;
  description?: string;
}

interface Source<T> {
  read(endpoint: string, typed: string, token: string | undefined, signal: AbortSignal): Promise<Page<T>>;
}

export interface AliasTargets {
  aliasTargetChoices(endpoint: string | undefined, alias: string): Source<AliasTargetChoice>;
}

export interface Principals {
  PRINCIPALS_PAGE_SIZE: number;
  accountOf(keyArn: string | undefined): string | undefined;
  accountPrincipal(account: string): PrincipalChoice;
  principalChoices(endpoint: string | undefined, account: string | undefined): Source<PrincipalChoice>;
}

export interface KeyKinds {
  KEY_SPECS: readonly string[];
  DEFAULT_KEY_SPEC: string;
  usagesOf(spec: string): readonly string[];
  grantOperationsOf(spec: string | undefined, usage: string | undefined): string[];
}

export const kmsApi = (studio: StudioCode) => studio.load<Api>(`${SOURCE}/api.ts`);
export const lifecycleApi = (studio: StudioCode) => studio.load<LifecycleApi>(`${SOURCE}/lifecycle-api.ts`);
export const labelsApi = (studio: StudioCode) => studio.load<LabelsApi>(`${SOURCE}/labels-api.ts`);
export const accessApi = (studio: StudioCode) => studio.load<AccessApi>(`${SOURCE}/access-api.ts`);
export const rotationApi = (studio: StudioCode) => studio.load<RotationApi>(`${SOURCE}/rotation-api.ts`);
export const aliasTargets = (studio: StudioCode) => studio.load<AliasTargets>(`${SOURCE}/alias-target-choices.ts`);
export const principals = (studio: StudioCode) => studio.load<Principals>(`${SOURCE}/principal-choices.ts`);
export const keyKinds = (studio: StudioCode) => studio.load<KeyKinds>(`${SOURCE}/key-kinds.ts`);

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

/** Every item of a choice source or a pager, over its pages. */
export async function everyPage<T>(read: (token: string | undefined) => Promise<Page<T>>): Promise<T[][]> {
  const pages: T[][] = [];
  let token: string | undefined;
  for (let n = 0; n < MOST_PAGES; n++) {
    const page = await read(token);
    pages.push(page.items);
    token = page.next;
    if (token === undefined) return pages;
  }
  throw new EnvError(`a list did not end in ${String(MOST_PAGES)} pages`);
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
    disableHostPrefix: true,
    credentials: { accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey },
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
    maxAttempts: 1,
  };
}

/** The most pages a list is followed before the check gives up. */
const MOST_PAGES = 1000;

const ASSUMED_BY_LAMBDA = JSON.stringify({
  Version: '2012-10-17',
  Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
});

export type Seeded = ReturnType<typeof seeded>;

/** The Given of one check, and its cleanup (the head of this file). */
export function seeded(ctx: Ctx, tag: string) {
  const port = ctx.emulatorPort;
  const prefix = checkPrefix(ctx, `kms-${tag}`);
  const kms = new KMS(config(ctx, port));
  const iam = new IAM(config(ctx, port));
  const ssm = new SSM(config(ctx, port));
  const keys = new Set<string>();
  const aliasNames = new Set<string>();
  const roles: string[] = [];
  const users: string[] = [];
  const parameters: string[] = [];

  /** Every alias a direct `ListAliases` gives, over its pages. */
  async function aliases(): Promise<AliasListEntry[]> {
    const found: AliasListEntry[] = [];
    let marker: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await kms.listAliases({ Marker: marker });
      found.push(...(page.Aliases ?? []));
      if (!page.Truncated || !page.NextMarker) return found;
      marker = page.NextMarker;
    }
    throw new EnvError(`a direct ListAliases did not end in ${String(MOST_PAGES)} pages`);
  }

  /** Every grant a direct `ListGrants` gives for a key, over its pages. */
  async function grants(keyId: string): Promise<GrantListEntry[]> {
    const found: GrantListEntry[] = [];
    let marker: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await kms.listGrants({ KeyId: keyId, Marker: marker });
      found.push(...(page.Grants ?? []));
      if (!page.Truncated || !page.NextMarker) return found;
      marker = page.NextMarker;
    }
    throw new EnvError(`a direct ListGrants did not end in ${String(MOST_PAGES)} pages`);
  }

  async function described(keyId: string): Promise<KeyMetadata> {
    const metadata = (await kms.describeKey({ KeyId: keyId })).KeyMetadata;
    if (!metadata) throw new EnvError(`a direct DescribeKey of ${keyId} gave no key`);
    return metadata;
  }

  ctx.own({
    dispose: async () => {
      try {
        for (const alias of await aliases())
          if (alias.AliasName && aliasNames.has(alias.AliasName)) await kms.deleteAlias({ AliasName: alias.AliasName });
        for (const KeyId of keys) {
          for (const grant of await grants(KeyId)) if (grant.GrantId) await kms.revokeGrant({ KeyId, GrantId: grant.GrantId });
          if ((await described(KeyId)).DeletionDate === undefined)
            await kms.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 7 });
        }
        for (const UserName of users) await iam.deleteUser({ UserName });
        for (const RoleName of roles) await iam.deleteRole({ RoleName });
        if (parameters.length > 0) await ssm.deleteParameters({ Names: parameters });
      } finally {
        for (const client of [kms, iam, ssm]) client.destroy();
      }
    },
  });

  return {
    port,
    prefix,
    kms,
    /** Names a key Studio's code made for the cleanup and returns its id. */
    ownKey(id: string): string {
      keys.add(id);
      return id;
    },
    /** Names an alias (made directly or by Studio's code) for the cleanup and returns it. */
    alias(name: string): string {
      aliasNames.add(name);
      return name;
    },
    /** A key made directly; its metadata as `CreateKey` answers. */
    async key(input: CreateKeyCommandInput = {}): Promise<KeyMetadata & { KeyId: string; Arn: string }> {
      const made = (await kms.createKey({ Description: `${prefix} ${tag}`, ...input })).KeyMetadata;
      if (!made?.KeyId || !made.Arn) throw new EnvError('a direct CreateKey gave no key');
      keys.add(made.KeyId);
      return made as KeyMetadata & { KeyId: string; Arn: string };
    },
    described,
    aliases,
    grants,
    /** The tags a direct `ListResourceTags` gives. */
    async tags(keyId: string): Promise<Tag[]> {
      return (await kms.listResourceTags({ KeyId: keyId })).Tags ?? [];
    },
    /** A role made directly; its ARN. */
    async role(name: string): Promise<string> {
      const made = await iam.createRole({ RoleName: name, AssumeRolePolicyDocument: ASSUMED_BY_LAMBDA });
      if (!made.Role?.Arn) throw new EnvError('a direct CreateRole gave no ARN');
      roles.push(name);
      return made.Role.Arn;
    },
    /** A user made directly; its ARN as the emulator reports it. */
    async user(name: string): Promise<string> {
      const made = await iam.createUser({ UserName: name });
      if (!made.User?.Arn) throw new EnvError('a direct CreateUser gave no ARN');
      users.push(name);
      return made.User.Arn;
    },
    /**
     * A key the emulator manages itself: a SecureString parameter is put directly with no key, and the key the
     * emulator reports for it is described directly.
     */
    async managedKey(): Promise<KeyMetadata> {
      const name = `/${prefix}/managed`;
      await ssm.putParameter({ Name: name, Type: 'SecureString', Value: 'given' });
      parameters.push(name);
      const page = await ssm.describeParameters({ ParameterFilters: [{ Key: 'Name', Option: 'Equals', Values: [name] }] });
      const keyId = page.Parameters?.find((parameter) => parameter.Name === name)?.KeyId;
      if (!keyId) throw new EnvError('the emulator reports no key for a SecureString parameter put with none');
      return described(keyId);
    },
  };
}
