// The emulator side of ECR's checks (test-criteria.md and test-criteria/ecr.md, issues 74 and 757), for the browser
// checks (`ecr-repositories.spec.ts`, `ecr-policies.spec.ts`) and the request checks (`ecr-*.requests.spec.ts`)
// alike. Nothing here takes a `page`.
//
// - Direct calls: the SDK's ECR and KMS clients straight to the emulator, SigV4-signed with the key it wrote for
//   this run, TLS verified against its `ca.pem`, never through the engine.
// - `seeded`: the Given of one check. Every repository is named under the run's prefix `<p>` (lower case, of the
//   form of a repository name). "Made outside" is a direct `CreateRepository`; "an image pushed outside" is a direct
//   `PutImage` of a small manifest that names no layer, two images of one repository with different manifests.
//   When the check ends, every repository it named (those Studio's code made included) that the emulator still
//   lists is deleted with `force`, each alias it made is deleted and each KMS key it made is scheduled for deletion.
//
// - Policies (issue 757): a repository's policy and its lifecycle policy read, set and deleted directly; a read of
//   one the repository has not is `undefined`, told by the SDK's own exception class. "A preview started outside" is
//   a direct `StartLifecyclePolicyPreview`, after which `settledPreview` reads `GetLifecyclePolicyPreview` until the
//   status is no longer the one the start answered (a bound on the time, never its condition). The policy texts the
//   checks send (`P`, `D`, `L`, `T` of test-criteria.md) are the checks' own and are below.
//
// No value of the emulator's (a URI, an ARN, a digest, a date, a code, a message, a policy text, a status) is written
// here: a check reads it from these answers in the run and compares.

import {
  ECR,
  LifecyclePolicyNotFoundException,
  RepositoryPolicyNotFoundException,
  type CreateRepositoryCommandInput,
  type GetLifecyclePolicyPreviewCommandOutput,
  type ImageDetail,
  type ImageFailure,
  type LifecyclePolicyPreviewFilter,
  type Repository,
  type Tag,
} from '@aws-sdk/client-ecr';
import { KMS } from '@aws-sdk/client-kms';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';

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

/** How long a preview started outside may take to be other than the status its start answered; a bound. */
export const PREVIEW_BOUND_MS = 30_000;

/** The most rows a direct `GetLifecyclePolicyPreview` gives in one page. */
const PREVIEW_PAGE = 100;

const digestOf = (bytes: Uint8Array) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

/** The answer of `call`, or `undefined` when it is refused with an exception of the class `absent`. */
async function unlessAbsent<T>(call: Promise<T>, absent: abstract new (...args: never[]) => Error): Promise<T | undefined> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof absent) return undefined;
    throw error;
  }
}

/** A direct call's refusal: the exception's name and message, as the SDK gives them. */
export interface Refusal {
  name: string;
  message: string;
}

/** A direct `GetLifecyclePolicyPreview` answer. */
export type DirectPreview = GetLifecyclePolicyPreviewCommandOutput;

/** A repository as a direct read gives it, with the members every check reads. */
export type HeldRepository = Repository & { repositoryName: string; repositoryArn: string; repositoryUri: string };

/** A KMS key a check made. */
export interface MadeKey {
  id: string;
  arn: string;
}

export type Seeded = ReturnType<typeof seeded>;

/** The Given of one check on the emulator on `port`, and its cleanup (the head of this file). */
export function seeded(ctx: Ctx, port: number) {
  const prefix = checkPrefix(ctx, 'ecr');
  const ecr = new ECR(config(ctx, port));
  const kms = new KMS(config(ctx, port));
  const names = new Set<string>();
  const keys = new Set<string>();
  const aliases = new Set<string>();
  let manifests = 0;

  /** Every repository a direct `DescribeRepositories` gives, over its pages, in the emulator's order. */
  async function repositories(): Promise<Repository[]> {
    const found: Repository[] = [];
    let nextToken: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await ecr.describeRepositories({ maxResults: 1000, nextToken });
      found.push(...(page.repositories ?? []));
      nextToken = page.nextToken;
      if (nextToken === undefined) return found;
    }
    throw new EnvError(`a direct DescribeRepositories did not end in ${String(MOST_PAGES)} pages`);
  }

  /** The repository `name` as a direct read by name gives it; an environment failure when it gives none. */
  async function repository(name: string): Promise<HeldRepository> {
    const read = (await ecr.describeRepositories({ repositoryNames: [name] })).repositories?.[0];
    if (!read?.repositoryName || !read.repositoryArn || !read.repositoryUri) {
      throw new EnvError(`a direct DescribeRepositories of ${name} gave no repository with a name, an ARN and a URI`);
    }
    return read as HeldRepository;
  }

  /** Every image a direct `DescribeImages` gives for a repository, over its pages, in the emulator's order. */
  async function images(repositoryName: string): Promise<ImageDetail[]> {
    const found: ImageDetail[] = [];
    let nextToken: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await ecr.describeImages({ repositoryName, maxResults: 1000, nextToken });
      found.push(...(page.imageDetails ?? []));
      nextToken = page.nextToken;
      if (nextToken === undefined) return found;
    }
    throw new EnvError(`a direct DescribeImages of ${repositoryName} did not end in ${String(MOST_PAGES)} pages`);
  }

  /** A direct `PutImage` of `manifest`, once for each tag, or once with none; the digest the emulator gave it. */
  async function put(repositoryName: string, manifest: string, tags: readonly string[]): Promise<string> {
    let digest: string | undefined;
    for (const imageTag of tags.length === 0 ? [undefined] : tags) {
      const answer = await ecr.putImage({ repositoryName, imageManifest: manifest, imageTag });
      digest = answer.image?.imageId?.imageDigest;
    }
    if (!digest) throw new EnvError(`a direct PutImage to ${repositoryName} gave no digest`);
    return digest;
  }

  /** A blob uploaded directly as a layer of the repository; its digest. */
  async function blob(repositoryName: string, bytes: Uint8Array): Promise<string> {
    const { uploadId } = await ecr.initiateLayerUpload({ repositoryName });
    if (!uploadId) throw new EnvError(`a direct InitiateLayerUpload to ${repositoryName} gave no upload id`);
    await ecr.uploadLayerPart({
      repositoryName,
      uploadId,
      partFirstByte: 0,
      partLastByte: bytes.length - 1,
      layerPartBlob: bytes,
    });
    const digest = digestOf(bytes);
    await ecr.completeLayerUpload({ repositoryName, uploadId, layerDigests: [digest] });
    return digest;
  }

  /**
   * A direct `GetLifecyclePolicyPreview` of the repository's preview in one page, under `filter` when one is given;
   * an environment failure when its rows do not fit one page.
   */
  async function previewPage(repositoryName: string, filter?: LifecyclePolicyPreviewFilter): Promise<DirectPreview> {
    const read = await ecr.getLifecyclePolicyPreview({ repositoryName, maxResults: PREVIEW_PAGE, filter });
    if (read.nextToken !== undefined) {
      throw new EnvError(`the preview of ${repositoryName} has more rows than one direct page of ${String(PREVIEW_PAGE)}`);
    }
    return read;
  }

  /**
   * `previewPage` of the repository once its status is other than `startStatus`, the status a start answered; an
   * environment failure when it is not within the bound.
   */
  async function settledPreview(repositoryName: string, startStatus: string | undefined): Promise<DirectPreview> {
    const settled = await waitFor(PREVIEW_BOUND_MS, async () => {
      const read = await previewPage(repositoryName);
      return read.status === startStatus ? undefined : read;
    });
    if (settled === undefined) {
      throw new EnvError(
        `the preview of ${repositoryName} kept the status its start answered for ${String(PREVIEW_BOUND_MS)} ms`,
      );
    }
    return settled;
  }

  ctx.own({
    dispose: async () => {
      try {
        for (const held of await repositories()) {
          if (held.repositoryName !== undefined && names.has(held.repositoryName)) {
            await ecr.deleteRepository({ repositoryName: held.repositoryName, force: true });
          }
        }
        for (const AliasName of aliases) await kms.deleteAlias({ AliasName });
        for (const KeyId of keys) await kms.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 7 });
      } finally {
        ecr.destroy();
        kms.destroy();
      }
    },
  });

  return {
    port,
    /** The run's prefix `<p>`. */
    prefix,
    ecr,
    /** Names a repository for the cleanup (one Studio's code is to make) and returns the name. */
    own(name: string): string {
      names.add(name);
      return name;
    },
    /** A repository made outside, with its name alone or with `input`; as `CreateRepository` answers. */
    async make(name: string, input: Omit<CreateRepositoryCommandInput, 'repositoryName'> = {}): Promise<HeldRepository> {
      names.add(name);
      const made = (await ecr.createRepository({ repositoryName: name, ...input })).repository;
      if (!made?.repositoryName || !made.repositoryArn || !made.repositoryUri) {
        throw new EnvError(`a direct CreateRepository of ${name} gave no repository with a name, an ARN and a URI`);
      }
      return made as HeldRepository;
    },
    repositories,
    repository,
    /** The names of every repository the emulator lists directly, in its order. */
    async names(): Promise<string[]> {
      return (await repositories()).flatMap((held) => (held.repositoryName === undefined ? [] : [held.repositoryName]));
    },
    /** The tags a direct `ListTagsForResource` gives for a repository's ARN, in the emulator's order. */
    async tags(arn: string): Promise<Tag[]> {
      return (await ecr.listTagsForResource({ resourceArn: arn })).tags ?? [];
    },
    /**
     * An image pushed outside: a small manifest that names no layer, different from every other this check pushed,
     * with each of `tags` or with none; its digest.
     */
    async image(repositoryName: string, ...tags: string[]): Promise<string> {
      manifests += 1;
      return put(repositoryName, JSON.stringify({ check: ctx.id, image: manifests }), tags);
    },
    /**
     * An image pushed outside whose manifest names a configuration and a layer the check uploaded first, with each
     * of `tags`; its digest.
     */
    async layeredImage(repositoryName: string, ...tags: string[]): Promise<string> {
      manifests += 1;
      const layer = gzipSync(Buffer.from(`layer ${ctx.id} ${String(manifests)}`.repeat(50)));
      const configuration = Buffer.from(
        JSON.stringify({
          architecture: 'arm64',
          os: 'linux',
          config: {},
          rootfs: { type: 'layers', diff_ids: [digestOf(Buffer.from(`${ctx.id} ${String(manifests)}`))] },
        }),
      );
      const layerDigest = await blob(repositoryName, layer);
      const configurationDigest = await blob(repositoryName, configuration);
      const manifest = JSON.stringify({
        schemaVersion: 2,
        mediaType: 'application/vnd.docker.distribution.manifest.v2+json',
        config: {
          mediaType: 'application/vnd.docker.container.image.v1+json',
          size: configuration.length,
          digest: configurationDigest,
        },
        layers: [
          { mediaType: 'application/vnd.docker.image.rootfs.diff.tar.gzip', size: layer.length, digest: layerDigest },
        ],
      });
      return put(repositoryName, manifest, tags);
    },
    images,
    /** The image of `digest` as a direct `DescribeImages` of the repository lists it; `undefined` when it lists none. */
    async imageOf(repositoryName: string, digest: string): Promise<ImageDetail | undefined> {
      return (await images(repositoryName)).find((image) => image.imageDigest === digest);
    },
    /** Archives an image directly (`UpdateImageStorageClass`). */
    async archive(repositoryName: string, digest: string): Promise<void> {
      await ecr.updateImageStorageClass({
        repositoryName,
        imageId: { imageDigest: digest },
        targetStorageClass: 'ARCHIVE',
      });
    },
    /**
     * A direct `BatchDeleteImage` of one digest, as Studio asks it: the digests the answer names as deleted and its
     * failure entries.
     */
    async deleteImage(repositoryName: string, digest: string): Promise<{ deleted: string[]; failures: ImageFailure[] }> {
      const answer = await ecr.batchDeleteImage({ repositoryName, imageIds: [{ imageDigest: digest }] });
      return {
        deleted: (answer.imageIds ?? []).flatMap((id) => (id.imageDigest === undefined ? [] : [id.imageDigest])),
        failures: answer.failures ?? [],
      };
    },
    /** The repository policy's text as a direct `GetRepositoryPolicy` gives it; `undefined` when there is none. */
    async repositoryPolicy(repositoryName: string): Promise<string | undefined> {
      const read = await unlessAbsent(ecr.getRepositoryPolicy({ repositoryName }), RepositoryPolicyNotFoundException);
      if (read === undefined) return undefined;
      if (read.policyText === undefined) throw new EnvError(`a direct GetRepositoryPolicy of ${repositoryName} gave no text`);
      return read.policyText;
    },
    /** A repository policy set outside, with `force` when it is given. */
    async setRepositoryPolicy(repositoryName: string, policyText: string, force?: true): Promise<void> {
      await ecr.setRepositoryPolicy({ repositoryName, policyText, force });
    },
    /** The lifecycle policy's text as a direct `GetLifecyclePolicy` gives it; `undefined` when there is none. */
    async lifecyclePolicy(repositoryName: string): Promise<string | undefined> {
      const read = await unlessAbsent(ecr.getLifecyclePolicy({ repositoryName }), LifecyclePolicyNotFoundException);
      if (read === undefined) return undefined;
      if (read.lifecyclePolicyText === undefined) {
        throw new EnvError(`a direct GetLifecyclePolicy of ${repositoryName} gave no text`);
      }
      return read.lifecyclePolicyText;
    },
    /** A lifecycle policy put outside. */
    async putLifecyclePolicy(repositoryName: string, lifecyclePolicyText: string): Promise<void> {
      await ecr.putLifecyclePolicy({ repositoryName, lifecyclePolicyText });
    },
    /**
     * The refusal of a direct call that is to be refused; an environment failure when it is answered, or refused
     * without a name or a message.
     */
    async refusal(what: string, call: () => Promise<unknown>): Promise<Refusal> {
      try {
        await call();
      } catch (error) {
        const { name, message } = error as { name?: unknown; message?: unknown };
        if (typeof name !== 'string' || name === '' || typeof message !== 'string' || message === '') {
          throw new EnvError(`${what}: refused with no name or no message`);
        }
        return { name, message };
      }
      throw new EnvError(`${what}: answered, not refused`);
    },
    /**
     * A preview started outside, with the stored policy or with `text`, read until its status is no longer the one
     * the start answered (`settledPreview`); that read.
     */
    async preview(repositoryName: string, text?: string): Promise<DirectPreview> {
      const started = await ecr.startLifecyclePolicyPreview({ repositoryName, lifecyclePolicyText: text });
      return settledPreview(repositoryName, started.status);
    },
    previewPage,
    settledPreview,
    /** A KMS key made outside, with the alias `alias` when one is given (`alias/<name>`). */
    async key(alias?: string): Promise<MadeKey> {
      const made = (await kms.createKey({ Description: `${prefix} ${ctx.id}` })).KeyMetadata;
      if (!made?.KeyId || !made.Arn) throw new EnvError('a direct CreateKey gave no key');
      keys.add(made.KeyId);
      if (alias !== undefined) {
        await kms.createAlias({ AliasName: alias, TargetKeyId: made.KeyId });
        aliases.add(alias);
      }
      return { id: made.KeyId, arn: made.Arn };
    },
  };
}

/** A repository's tags as `key=value` lines, sorted: for a line that asserts exactly which tags it has. */
export function tagLines(tags: readonly Tag[]): string[] {
  return tags.map((tag) => `${String(tag.Key)}=${String(tag.Value)}`).sort();
}

/** The filters of a repository as a direct read gives them, in order. */
export function filtersOf(held: Repository): string[] {
  return (held.imageTagMutabilityExclusionFilters ?? []).map((each) => String(each.filter));
}

// ---------------------------------------------------------------------------------------------------------------
// Policy texts the checks send (issue 757, test-criteria.md, "Shared context of the integration scenarios").
// ---------------------------------------------------------------------------------------------------------------

const PULL = {
  Sid: 'Pull',
  Effect: 'Allow',
  Principal: '*',
  Action: ['ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer'],
};

/** `P`: a repository policy that allows `ecr:BatchGetImage` and `ecr:GetDownloadUrlForLayer` to `*`. */
export const POLICY_P = JSON.stringify({ Version: '2012-10-17', Statement: [PULL] });

/** `P` whose statement's `Sid` is changed. */
export const POLICY_P_CHANGED = JSON.stringify({ Version: '2012-10-17', Statement: [{ ...PULL, Sid: 'PullChanged' }] });

/** `D`: `P` with a second statement that denies `ecr:SetRepositoryPolicy` to `*`. */
export const POLICY_D = JSON.stringify({
  Version: '2012-10-17',
  Statement: [PULL, { Sid: 'NoSet', Effect: 'Deny', Principal: '*', Action: 'ecr:SetRepositoryPolicy' }],
});

const untaggedBeyondOne = (action: Record<string, string>) => ({
  rules: [
    {
      rulePriority: 1,
      description: 'untagged beyond one',
      selection: { tagStatus: 'untagged', countType: 'imageCountMoreThan', countNumber: 1 },
      action,
    },
  ],
});

/** `L`: a lifecycle policy of one rule, priority 1, that expires untagged images beyond a count of 1. */
export const LIFECYCLE_L = JSON.stringify(untaggedBeyondOne({ type: 'expire' }));

/** `T`: `L` with the action a transition to archive. */
export const LIFECYCLE_T = JSON.stringify(untaggedBeyondOne({ type: 'transition', targetStorageClass: 'archive' }));

/**
 * The lifecycle policy of `studio.ecr-request-read-preview-by-tag-status`: priority 1, tagged with the prefix `v`,
 * beyond a count of 1; priority 2, untagged, beyond a count of 1; both expire.
 */
export const LIFECYCLE_TWO_RULES = JSON.stringify({
  rules: [
    {
      rulePriority: 1,
      description: 'v beyond one',
      selection: { tagStatus: 'tagged', tagPrefixList: ['v'], countType: 'imageCountMoreThan', countNumber: 1 },
      action: { type: 'expire' },
    },
    {
      rulePriority: 2,
      description: 'untagged beyond one',
      selection: { tagStatus: 'untagged', countType: 'imageCountMoreThan', countNumber: 1 },
      action: { type: 'expire' },
    },
  ],
});

/** A policy text laid out with a two-space indent, as a developer types it into S5 or S6. */
export function laidOut(text: string): string {
  return JSON.stringify(JSON.parse(text), null, 2);
}

/** The value of a JSON text, for "equal as JSON"; `undefined` stays `undefined`. */
export function asJson(text: string | undefined): unknown {
  return text === undefined ? undefined : JSON.parse(text);
}
