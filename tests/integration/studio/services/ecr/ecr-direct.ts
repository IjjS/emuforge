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
// - An image's own page (issue 758): an image pushed outside with its manifest text (`layered`), a scannable one whose
//   layer holds a small Alpine package database the check writes itself, a referrer of an image (an OCI image
//   manifest whose `subject` names it), and direct reads of a manifest (with the `imageManifestSize` the SDK leaves
//   out of its answer), of a scan, of an image's referrers, and of the registry's signing and replication settings.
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
  BatchGetImageCommand,
  ECR,
  LifecyclePolicyNotFoundException,
  RepositoryPolicyNotFoundException,
  SigningConfigurationNotFoundException,
  type DescribeImageScanFindingsCommandOutput,
  type ImageReferrer,
  type ImageReplicationStatus,
  type ImageSigningStatus,
  type ReplicationRule,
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

/** The region of every direct call, Studio's own, unless a call names another. */
export const REGION = 'us-east-1';

function config(ctx: Ctx, port: number, region = REGION) {
  const dir = emulatorDir(ctx.home, port);
  const credentials = readEmulatorFiles(dir);
  if (!credentials) throw new EnvError('the emulator wrote no credentials');
  return {
    endpoint: `https://127.0.0.1:${String(port)}`,
    region,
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

const DOCKER_MANIFEST = 'application/vnd.docker.distribution.manifest.v2+json';
const OCI_MANIFEST = 'application/vnd.oci.image.manifest.v1+json';
const OCI_EMPTY = 'application/vnd.oci.empty.v1+json';

/** The artifact type of the referrers a check pushes; the check's own. */
export const REFERRER_TYPE = 'application/vnd.emuforge.check.v1+json';

/** How long a scan, a restore, a signing or a replication may take to reach the state a check reads until; a bound. */
export const STATE_BOUND_MS = 60_000;

/**
 * A tar archive (USTAR) of `files`, path to content, with each folder above a file as an entry of its own: the
 * layer of a scannable image.
 */
function tarOf(files: Readonly<Record<string, string>>): Buffer {
  const blocks: Buffer[] = [];
  const field = (header: Buffer, at: number, length: number, value: string) => header.write(value, at, length, 'ascii');
  const octal = (value: number, length: number) => `${value.toString(8).padStart(length - 1, '0')}\0`;
  const entry = (name: string, type: '0' | '5', body: Buffer) => {
    const header = Buffer.alloc(512);
    field(header, 0, 100, name);
    field(header, 100, 8, octal(type === '5' ? 0o755 : 0o644, 8));
    field(header, 108, 8, octal(0, 8));
    field(header, 116, 8, octal(0, 8));
    field(header, 124, 12, octal(body.length, 12));
    field(header, 136, 12, octal(1_700_000_000, 12));
    field(header, 148, 8, '        ');
    field(header, 156, 1, type);
    field(header, 257, 6, 'ustar\0');
    field(header, 263, 2, '00');
    let sum = 0;
    for (const byte of header) sum += byte;
    field(header, 148, 8, `${sum.toString(8).padStart(6, '0')}\0 `);
    blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  };
  const folders = new Set<string>();
  for (const [name, text] of Object.entries(files)) {
    const parts = name.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const folder = `${parts.slice(0, i).join('/')}/`;
      if (!folders.has(folder)) {
        folders.add(folder);
        entry(folder, '5', Buffer.alloc(0));
      }
    }
    entry(name, '0', Buffer.from(text));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

/** One package of an Alpine package database (`lib/apk/db/installed`). */
const apkPackage = (name: string, version: string) =>
  [`C:Q1${name}=`, `P:${name}`, `V:${version}`, 'A:x86_64', 'S:100', 'I:100', `T:${name}`, 'U:https://example.org']
    .concat(['L:MIT', `o:${name}`, 'm:check', 't:1', 'c:x', '', ''])
    .join('\n');

/** An image as a check pushed it: its digest and the exact manifest text sent to `PutImage`. */
export interface Pushed {
  digest: string;
  manifest: string;
}

/** A direct `BatchGetImage` of one digest: the image with the size the emulator gave, or its failure entries. */
export interface DirectManifest {
  text: string | undefined;
  mediaType: string | undefined;
  size: number | undefined;
  failures: ImageFailure[];
}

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
  /** The digest of the empty blob each repository was given, uploaded once: the emulator refuses a second upload. */
  const emptyBlobs = new Map<string, string>();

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

  /** The names of the repositories a direct `DescribeRepositories` of `region` lists. */
  async function listedIn(region: string): Promise<string[]> {
    const other = new ECR(config(ctx, port, region));
    try {
      const listed = (await other.describeRepositories({ maxResults: 1000 })).repositories ?? [];
      return listed.flatMap((held) => (held.repositoryName === undefined ? [] : [held.repositoryName]));
    } finally {
      other.destroy();
    }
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

  /**
   * An image pushed outside whose manifest names a configuration and a layer the check uploaded first (by default a
   * gzip text different from every other this check pushed, which holds no package database), with each of `tags`;
   * the manifest laid out with an indent of `indent` spaces when one is given, compact otherwise.
   */
  async function layered(
    repositoryName: string,
    options: { tags?: readonly string[]; indent?: number; layer?: Buffer } = {},
  ): Promise<Pushed> {
    manifests += 1;
    const raw = options.layer ?? Buffer.from(`layer ${ctx.id} ${String(manifests)}`.repeat(50));
    const layer = gzipSync(raw);
    const diffId = options.layer === undefined ? digestOf(Buffer.from(`${ctx.id} ${String(manifests)}`)) : digestOf(raw);
    const configuration = Buffer.from(
      JSON.stringify({
        architecture: options.layer === undefined ? 'arm64' : 'amd64',
        os: 'linux',
        config: {},
        rootfs: { type: 'layers', diff_ids: [diffId] },
      }),
    );
    const layerDigest = await blob(repositoryName, layer);
    const configurationDigest = await blob(repositoryName, configuration);
    const manifest = JSON.stringify(
      {
        schemaVersion: 2,
        mediaType: DOCKER_MANIFEST,
        config: {
          mediaType: 'application/vnd.docker.container.image.v1+json',
          size: configuration.length,
          digest: configurationDigest,
        },
        layers: [
          { mediaType: 'application/vnd.docker.image.rootfs.diff.tar.gzip', size: layer.length, digest: layerDigest },
        ],
      },
      null,
      options.indent,
    );
    return { digest: await put(repositoryName, manifest, options.tags ?? []), manifest };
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
      return (await layered(repositoryName, { tags })).digest;
    },
    layered,
    /**
     * A scannable image pushed outside: as `layered`, its layer a tar archive that holds an Alpine release file and a
     * small package database the check writes itself (and a file naming the check, so no other image has its
     * digest), with each of `tags`.
     */
    async scannableImage(repositoryName: string, ...tags: string[]): Promise<Pushed> {
      return layered(repositoryName, {
        tags,
        layer: tarOf({
          'etc/os-release': 'NAME="Alpine Linux"\nID=alpine\nVERSION_ID=3.9.0\nPRETTY_NAME="Alpine Linux v3.9"\n',
          'etc/alpine-release': '3.9.0\n',
          'etc/emuforge-check': `${prefix} ${ctx.id} ${String(manifests + 1)}\n`,
          'lib/apk/db/installed':
            apkPackage('musl', '1.1.20-r3') + apkPackage('openssl', '1.1.1a-r1') + apkPackage('busybox', '1.29.3-r10'),
        }),
      });
    },
    /**
     * A referrer of `subject` pushed outside, untagged: an OCI image manifest of the artifact type `REFERRER_TYPE`
     * whose `subject` names the image, with two annotations of the check's own; its digest.
     */
    async referrer(repositoryName: string, subject: Pushed): Promise<string> {
      manifests += 1;
      const empty = Buffer.from('{}');
      const emptyDigest = emptyBlobs.get(repositoryName) ?? (await blob(repositoryName, empty));
      emptyBlobs.set(repositoryName, emptyDigest);
      const descriptor = { mediaType: OCI_EMPTY, size: empty.length, digest: emptyDigest };
      const manifest = JSON.stringify({
        schemaVersion: 2,
        mediaType: OCI_MANIFEST,
        artifactType: REFERRER_TYPE,
        config: descriptor,
        layers: [descriptor],
        subject: {
          mediaType: JSON.parse(subject.manifest).mediaType as string,
          size: Buffer.byteLength(subject.manifest),
          digest: subject.digest,
        },
        annotations: { 'org.emuforge.referrer': String(manifests), 'org.emuforge.check': ctx.id },
      });
      const answer = await ecr.putImage({
        repositoryName,
        imageManifest: manifest,
        imageManifestMediaType: OCI_MANIFEST,
      });
      const digest = answer.image?.imageId?.imageDigest;
      if (!digest) throw new EnvError(`a direct PutImage of a referrer to ${repositoryName} gave no digest`);
      return digest;
    },
    /**
     * A direct `BatchGetImage` of one digest, as the image's page asks it; the manifest's size is read from the
     * answer's own text, since the SDK's model of an image has no `imageManifestSize`.
     */
    async manifestOf(repositoryName: string, digest: string): Promise<DirectManifest> {
      let size: number | undefined;
      const command = new BatchGetImageCommand({ repositoryName, imageIds: [{ imageDigest: digest }] });
      command.middlewareStack.add(
        (next) => async (args) => {
          const result = await next(args);
          const response = result.response as { statusCode?: number; body?: unknown };
          if (response.statusCode === 200 && response.body != null) {
            const body = await ecr.config.streamCollector(response.body);
            response.body = body;
            const raw = JSON.parse(new TextDecoder().decode(body)) as { images?: { imageManifestSize?: unknown }[] };
            const given = raw.images?.[0]?.imageManifestSize;
            size = typeof given === 'number' ? given : undefined;
          }
          return result;
        },
        { name: 'directImageManifestSize', step: 'deserialize', priority: 'low' },
      );
      const answer = await ecr.send(command);
      const image = answer.images?.[0];
      return {
        text: image?.imageManifest,
        mediaType: image?.imageManifestMediaType,
        size: image === undefined ? undefined : size,
        failures: answer.failures ?? [],
      };
    },
    /** A direct `DescribeImageScanFindings` of the image's scan, in one page. */
    async scanOf(repositoryName: string, digest: string): Promise<DescribeImageScanFindingsCommandOutput> {
      const read = await ecr.describeImageScanFindings({
        repositoryName,
        imageId: { imageDigest: digest },
        maxResults: 1000,
      });
      if (read.nextToken !== undefined) throw new EnvError(`the scan of ${digest} has more than one direct page`);
      return read;
    },
    /** Every referrer of the image a direct `ListImageReferrers` gives with every status, over its pages. */
    async referrersOf(repositoryName: string, digest: string): Promise<ImageReferrer[]> {
      const found: ImageReferrer[] = [];
      let nextToken: string | undefined;
      for (let pages = 0; pages < MOST_PAGES; pages++) {
        const page = await ecr.listImageReferrers({
          repositoryName,
          subjectId: { imageDigest: digest },
          filter: { artifactStatus: 'ANY' },
          maxResults: 50,
          nextToken,
        });
        found.push(...(page.referrers ?? []));
        nextToken = page.nextToken;
        if (nextToken === undefined) return found;
      }
      throw new EnvError(`a direct ListImageReferrers of ${digest} did not end in ${String(MOST_PAGES)} pages`);
    },
    /** The registry's id, as a direct `DescribeRegistry` gives it. */
    async registryId(): Promise<string> {
      const id = (await ecr.describeRegistry({})).registryId;
      if (!id) throw new EnvError('a direct DescribeRegistry gave no registry id');
      return id;
    },
    /** The registry's replication rules as a direct `DescribeRegistry` gives them. */
    async replicationRules(): Promise<ReplicationRule[]> {
      return (await ecr.describeRegistry({})).replicationConfiguration?.rules ?? [];
    },
    /** A replication configuration set outside: one rule, from the repository `repositoryName` to `region`. */
    async replicate(repositoryName: string, region: string, registryId: string): Promise<void> {
      await ecr.putReplicationConfiguration({
        replicationConfiguration: {
          rules: [
            {
              destinations: [{ region, registryId }],
              repositoryFilters: [{ filter: repositoryName, filterType: 'PREFIX_MATCH' }],
            },
          ],
        },
      });
    },
    /** Clears the registry's replication configuration directly. */
    async clearReplication(): Promise<void> {
      await ecr.putReplicationConfiguration({ replicationConfiguration: { rules: [] } });
    },
    /** A direct `DescribeImageReplicationStatus` of the image. */
    async replicationOf(repositoryName: string, digest: string): Promise<ImageReplicationStatus[]> {
      return (
        (await ecr.describeImageReplicationStatus({ repositoryName, imageId: { imageDigest: digest } }))
          .replicationStatuses ?? []
      );
    },
    /** The names of the repositories a direct `DescribeRepositories` of `region` lists. */
    async namesInRegion(region: string): Promise<string[]> {
      return listedIn(region);
    },
    /**
     * Reads `region` until a direct listing holds the repository `repositoryName`, and fails with the last listing when
     * none does within `STATE_BOUND_MS` (a bound on the time, never the condition). The emulator can make a replica
     * after the replication status it reports reads complete (whole check of issue 758).
     */
    async listedInRegion(region: string, repositoryName: string): Promise<void> {
      let last: string[] = [];
      const held = await waitFor(STATE_BOUND_MS, async () => {
        last = await listedIn(region);
        return last.includes(repositoryName) ? true : undefined;
      });
      if (held === undefined) {
        throw new Error(
          `${repositoryName} not listed in ${region} within ${String(STATE_BOUND_MS)} ms: ${JSON.stringify(last)}`,
        );
      }
    },
    /**
     * Deletes the repository `repositoryName` of `region` directly, with `force`, each time that region lists it, until a
     * listing misses it, within `STATE_BOUND_MS`; it does not wait for a repository that is not listed.
     */
    async deleteInRegion(region: string, repositoryName: string): Promise<void> {
      const other = new ECR(config(ctx, port, region));
      let last: string[] = [];
      try {
        const gone = await waitFor(STATE_BOUND_MS, async () => {
          last = await listedIn(region);
          if (!last.includes(repositoryName)) return true;
          await other.deleteRepository({ repositoryName, force: true });
          return undefined;
        });
        if (gone === undefined) {
          throw new Error(
            `${repositoryName} still listed in ${region} after ${String(STATE_BOUND_MS)} ms: ${JSON.stringify(last)}`,
          );
        }
      } finally {
        other.destroy();
      }
    },
    /** A signing configuration set outside: one rule, signing the repository `repositoryName` with `profileArn`. */
    async sign(repositoryName: string, profileArn: string): Promise<void> {
      await ecr.putSigningConfiguration({
        signingConfiguration: {
          rules: [
            {
              signingProfileArn: profileArn,
              repositoryFilters: [{ filter: repositoryName, filterType: 'WILDCARD_MATCH' }],
            },
          ],
        },
      });
    },
    /** The registry's signing configuration's rules, as a direct read gives them; `undefined` when there is none. */
    async signingRules(): Promise<unknown[] | undefined> {
      const read = await unlessAbsent(ecr.getSigningConfiguration({}), SigningConfigurationNotFoundException);
      return read === undefined ? undefined : (read.signingConfiguration?.rules ?? []);
    },
    /** Deletes the registry's signing configuration directly, when it has one. */
    async deleteSigning(): Promise<void> {
      await unlessAbsent(ecr.deleteSigningConfiguration({}), SigningConfigurationNotFoundException);
    },
    /** A direct `DescribeImageSigningStatus` of the image. */
    async signingOf(repositoryName: string, digest: string): Promise<ImageSigningStatus[]> {
      return (
        (await ecr.describeImageSigningStatus({ repositoryName, imageId: { imageDigest: digest } })).signingStatuses ??
        []
      );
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
