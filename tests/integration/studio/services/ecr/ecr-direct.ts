// The emulator side of ECR's checks (test-criteria.md and test-criteria/ecr.md, issue 74), for the browser checks
// (`ecr-repositories.spec.ts`) and the request checks (`ecr-*.requests.spec.ts`) alike. Nothing here takes a `page`.
//
// - Direct calls: the SDK's ECR and KMS clients straight to the emulator, SigV4-signed with the key it wrote for
//   this run, TLS verified against its `ca.pem`, never through the engine.
// - `seeded`: the Given of one check. Every repository is named under the run's prefix `<p>` (lower case, of the
//   form of a repository name). "Made outside" is a direct `CreateRepository`; "an image pushed outside" is a direct
//   `PutImage` of a small manifest that names no layer, two images of one repository with different manifests.
//   When the check ends, every repository it named (those Studio's code made included) that the emulator still
//   lists is deleted with `force`, each alias it made is deleted and each KMS key it made is scheduled for deletion.
//
// No value of the emulator's (a URI, an ARN, a digest, a date, a code, a message) is written here: a check reads it
// from these answers in the run and compares.

import {
  ECR,
  type CreateRepositoryCommandInput,
  type ImageDetail,
  type ImageFailure,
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

const digestOf = (bytes: Uint8Array) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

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
