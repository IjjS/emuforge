// What Systems Manager's request checks share (issue 731, design "What changes" 2): the loaders of Studio's own
// modules of the service, and the direct calls the `ssm-*.requests.spec.ts` files arrange their Given with and
// compare with. Nothing here takes a `page`: a request check has no browser, and nothing here is imported from the
// support that drives one (`fixture.ts`, `screen.ts`).
//
// - Loaders: each gives a module of `studio/src/providers/aws/area/services/ssm/` as it is on disk, typed by what the
//   checks call of it.
// - `seeded`: the check's prefix (a path of its own), the direct clients with the emulator's key, the makers of a
//   Given and the cleanup. A parameter is removed with `DeleteParameters`, which names a parameter that is gone in
//   its answer and does not refuse it, so the cleanup holds no code of the emulator's. A KMS key cannot be deleted:
//   it is scheduled for deletion with the shortest window KMS allows (R3.5).
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { EC2 } from '@aws-sdk/client-ec2';
import { KMS } from '@aws-sdk/client-kms';
import {
  SSM,
  type GetResourcePoliciesResponseEntry,
  type ParameterHistory,
  type ParameterMetadata,
  type PutParameterCommandInput,
  type PutParameterCommandOutput,
  type Tag,
} from '@aws-sdk/client-ssm';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';

const SSM_SOURCE = 'providers/aws/area/services/ssm';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface Api {
  describeParameters(
    endpoint: string,
    input: { MaxResults?: number; NextToken?: string },
    signal: AbortSignal,
  ): Promise<{ Parameters?: ParameterMetadata[]; NextToken?: string }>;
  findParameter(endpoint: string, name: string, signal: AbortSignal): Promise<ParameterMetadata | null>;
  deleteParameter(endpoint: string, name: string, signal: AbortSignal): Promise<unknown>;
  deleteParameters(
    endpoint: string,
    names: string[],
    signal: AbortSignal,
  ): Promise<{ DeletedParameters?: string[]; InvalidParameters?: string[] }>;
}

export interface FormApi {
  putParameter(endpoint: string, input: PutParameterCommandInput, signal: AbortSignal): Promise<PutParameterCommandOutput>;
  getParameterValue(endpoint: string, name: string, signal: AbortSignal): Promise<string | undefined>;
}

export interface HistoryVersion {
  Version: number;
  LastModifiedDate?: Date;
  Labels?: string[];
  Type?: string;
}

export interface VersionApi {
  getParameterValue(endpoint: string, name: string, secure: boolean, signal: AbortSignal): Promise<string | undefined>;
  getParameterHistory(
    endpoint: string,
    name: string,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<{ items: HistoryVersion[]; next?: string }>;
  addVersionLabels(
    endpoint: string,
    name: string,
    version: number,
    labels: string[],
    signal: AbortSignal,
  ): Promise<{ applied: string[]; rejected: string[]; version: number }>;
  removeVersionLabels(
    endpoint: string,
    name: string,
    version: number,
    labels: string[],
    signal: AbortSignal,
  ): Promise<unknown>;
}

export interface PolicyRevision {
  PolicyId: string;
  PolicyHash: string;
}

export interface ResourceApi {
  listParameterTags(endpoint: string, name: string, signal: AbortSignal): Promise<Tag[]>;
  addParameterTag(endpoint: string, name: string, tag: Tag, signal: AbortSignal): Promise<unknown>;
  removeParameterTag(endpoint: string, name: string, key: string, signal: AbortSignal): Promise<unknown>;
  listResourcePolicies(endpoint: string, arn: string, signal: AbortSignal): Promise<GetResourcePoliciesResponseEntry[]>;
  putResourcePolicy(
    endpoint: string,
    arn: string,
    policy: string,
    revision: PolicyRevision | undefined,
    signal: AbortSignal,
  ): Promise<unknown>;
  deleteResourcePolicy(endpoint: string, arn: string, revision: PolicyRevision, signal: AbortSignal): Promise<unknown>;
}

export interface ImageChoice {
  id: string;
  name?: string;
  description?: string;
}

export interface ImageChoices {
  imageChoices(endpoint: string | undefined): {
    read(
      endpoint: string,
      typed: string,
      token: string | undefined,
      signal: AbortSignal,
    ): Promise<{ items: ImageChoice[]; next?: string }>;
  };
}

/** The form's draft, as `components/form/parameter-draft.ts` has it. */
export interface Draft {
  name: string;
  type: string;
  value: string;
  description: string;
  tier: string;
  pattern: string;
  policies: string;
  dataType: string;
  image: ImageChoice | undefined;
  tags: { key: string; value: string }[];
}

export interface DraftModule {
  TIERS: readonly string[];
  DEFAULT_KEY: string;
  startKeyOf(metadata: ParameterMetadata | undefined): string | undefined;
  policyObjects(text: string): string;
  initialDraft(name: string, metadata?: ParameterMetadata): Draft;
  createInput(
    draft: Draft,
    key: { arn: string } | undefined,
    policies: string | undefined,
    tags: readonly { key: string; value: string }[],
  ): PutParameterCommandInput;
  editInput(
    name: string,
    value: string,
    changes: Partial<Draft>,
    keyPick: { choice: { arn: string } | undefined } | undefined,
    policies: string | undefined,
  ): PutParameterCommandInput;
}

export const ssmApi = (studio: StudioCode) => studio.load<Api>(`${SSM_SOURCE}/api.ts`);
export const formApi = (studio: StudioCode) => studio.load<FormApi>(`${SSM_SOURCE}/form-api.ts`);
export const versionApi = (studio: StudioCode) => studio.load<VersionApi>(`${SSM_SOURCE}/version-api.ts`);
export const resourceApi = (studio: StudioCode) => studio.load<ResourceApi>(`${SSM_SOURCE}/resource-api.ts`);
export const imageSource = (studio: StudioCode) => studio.load<ImageChoices>(`${SSM_SOURCE}/image-choices.ts`);
export const draftModule = (studio: StudioCode) =>
  studio.load<DraftModule>(`${SSM_SOURCE}/components/form/parameter-draft.ts`);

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

/** The most pages a direct list is followed before the check gives up. */
const MOST_PAGES = 1000;

/** The most names one `DeleteParameters` takes. */
const DELETE_BATCH = 10;

export type Seeded = ReturnType<typeof seeded>;

/**
 * The Given of one check: `prefix` is a path of the check's own (`/<prefix>`), every parameter made through `put`
 * or named with `own` is removed when the check ends, and every key made with `key` is scheduled for deletion.
 */
export function seeded(ctx: Ctx, tag: string) {
  const port = ctx.emulatorPort;
  const prefix = `/${checkPrefix(ctx, `ssm-${tag}`)}`;
  const ssm = new SSM(config(ctx, port));
  const kms = new KMS(config(ctx, port));
  const ec2 = new EC2(config(ctx, port));
  const names = new Set<string>();
  const keys: string[] = [];
  ctx.own({
    dispose: async () => {
      try {
        const all = [...names];
        for (let from = 0; from < all.length; from += DELETE_BATCH) {
          const answer = await ssm.deleteParameters({ Names: all.slice(from, from + DELETE_BATCH) });
          ctx.log(
            `cleanup DeleteParameters: ${String(answer.DeletedParameters?.length ?? 0)} deleted, ${String(answer.InvalidParameters?.length ?? 0)} not held`,
          );
        }
        for (const KeyId of keys) await kms.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 7 });
      } finally {
        ssm.destroy();
        kms.destroy();
        ec2.destroy();
      }
    },
  });

  /** Every page of a direct `DescribeParameters` with one filter of the name. */
  async function described(option: 'Equals' | 'BeginsWith', value: string): Promise<ParameterMetadata[]> {
    const found: ParameterMetadata[] = [];
    let token: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await ssm.describeParameters({
        ParameterFilters: [{ Key: 'Name', Option: option, Values: [value] }],
        NextToken: token,
      });
      found.push(...(page.Parameters ?? []));
      token = page.NextToken;
      if (!token) return found;
    }
    throw new EnvError(`a direct DescribeParameters of ${value} did not end in ${String(MOST_PAGES)} pages`);
  }

  return {
    port,
    prefix,
    ssm,
    /** Names `name` for the cleanup (a parameter Studio's code makes) and returns it. */
    own(name: string): string {
      names.add(name);
      return name;
    },
    /** A direct `PutParameter`; a String parameter with a value of the check's unless `input` says otherwise. */
    async put(name: string, input: Partial<PutParameterCommandInput> = {}): Promise<PutParameterCommandOutput> {
      names.add(name);
      return ssm.putParameter({ Name: name, Type: 'String', Value: 'given', ...input });
    },
    /** What a direct `DescribeParameters` filtered to exactly `name` reports, or `undefined` when it gives none. */
    async described(name: string): Promise<ParameterMetadata | undefined> {
      return (await described('Equals', name)).find((parameter) => parameter.Name === name);
    },
    /** The names the emulator holds under `start`, by a direct `DescribeParameters`. */
    async namesUnder(start: string): Promise<string[]> {
      return (await described('BeginsWith', start)).flatMap((parameter) => (parameter.Name ? [parameter.Name] : []));
    },
    /** The value a direct `GetParameter` gives, decrypted. */
    async value(name: string): Promise<string | undefined> {
      return (await ssm.getParameter({ Name: name, WithDecryption: true })).Parameter?.Value;
    },
    /** The tags a direct `ListTagsForResource` gives. */
    async tags(name: string): Promise<Tag[]> {
      return (await ssm.listTagsForResource({ ResourceType: 'Parameter', ResourceId: name })).TagList ?? [];
    },
    /** One page of a direct `GetParameterHistory`, asked as Studio asks it. */
    async historyPage(
      name: string,
      size: number | undefined,
      token?: string,
    ): Promise<{ versions: ParameterHistory[]; next?: string }> {
      const page = await ssm.getParameterHistory({
        Name: name,
        WithDecryption: false,
        MaxResults: size,
        NextToken: token,
      });
      return { versions: page.Parameters ?? [], next: page.NextToken };
    },
    /** Every version a direct `GetParameterHistory` gives. */
    async history(name: string): Promise<ParameterHistory[]> {
      const versions: ParameterHistory[] = [];
      let token: string | undefined;
      for (let pages = 0; pages < MOST_PAGES; pages++) {
        const page = await ssm.getParameterHistory({ Name: name, WithDecryption: false, NextToken: token });
        versions.push(...(page.Parameters ?? []));
        token = page.NextToken;
        if (!token) return versions;
      }
      throw new EnvError(`a direct GetParameterHistory of ${name} did not end in ${String(MOST_PAGES)} pages`);
    },
    /** The resource policies a direct `GetResourcePolicies` gives. */
    async policies(arn: string): Promise<GetResourcePoliciesResponseEntry[]> {
      return (await ssm.getResourcePolicies({ ResourceArn: arn })).Policies ?? [];
    },
    /** A KMS key made directly; its ARN. */
    async key(): Promise<string> {
      const made = (await kms.createKey({ Description: `${ctx.id} ${tag}` })).KeyMetadata;
      if (!made?.Arn || !made.KeyId) throw new EnvError('a direct CreateKey gave no key');
      keys.push(made.KeyId);
      return made.Arn;
    },
    /** The images a direct `DescribeImages` of the owner Studio asks for gives. */
    async images(): Promise<{ id: string; name?: string }[]> {
      const answer = await ec2.describeImages({ Owners: ['amazon'] });
      return (answer.Images ?? []).flatMap((image) =>
        image.ImageId ? [{ id: image.ImageId, ...(image.Name ? { name: image.Name } : {}) }] : [],
      );
    },
  };
}
