// What S3's request checks share (issue 731, design "What changes" 2): the loaders of Studio's own modules of the
// service, and the direct calls the `s3-*.requests.spec.ts` files arrange their Given with and compare with. Nothing
// here takes a `page`, and nothing is imported from the support of the browser checks (`s3.ts` and the others of
// this folder, `support/bucket-notifications.ts`).
//
// - Loaders: each gives a module of `studio/src/providers/aws/area/services/s3/` as it is on disk.
// - `refused`, `codeOf`: Studio's failure of a rejected request, and the code of the emulator's answer to a request
//   asked directly, for a line that compares the two.
// - `seeded`: the check's prefix, the direct clients with the emulator's key, the makers of a Given and the cleanup.
//   The cleanup takes every bucket a direct `ListBuckets` names under the check's prefix: it lifts the legal holds of
//   a bucket the check made with Object Lock, deletes every version and delete marker a direct `ListObjectVersions`
//   gives, aborts the uploads a direct `ListMultipartUploads` gives, and deletes the bucket; then the queues a direct
//   `ListQueues` names under the prefix, and the topics, functions and roles the check made. A KMS key cannot be
//   deleted: its deletion is scheduled when a direct `DescribeKey` reports none. What is held is read from those
//   answers, so the cleanup holds no code of the emulator's.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { IAM } from '@aws-sdk/client-iam';
import { KMS, type KeyMetadata } from '@aws-sdk/client-kms';
import { Lambda } from '@aws-sdk/client-lambda';
import {
  S3,
  type Bucket as DirectBucket,
  type CreateBucketCommandInput,
  type DeleteMarkerEntry,
  type NotificationConfiguration,
  type ObjectVersion as DirectVersion,
  type PutObjectCommandInput,
  type PutObjectCommandOutput,
  type _Object,
} from '@aws-sdk/client-s3';
import { SNS } from '@aws-sdk/client-sns';
import { SQS } from '@aws-sdk/client-sqs';
import { strToU8, zipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';

const SOURCE = 'providers/aws/area/services/s3';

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

export interface Bucket {
  name: string;
  region?: string;
  creationDate?: Date;
  arn?: string;
}

export interface BucketPage {
  buckets: Bucket[];
  nextToken?: string;
}

export interface StatusSetting {
  status: string;
}

export interface Tag {
  key: string;
  value: string;
}

export interface EncryptionSetting {
  algorithm?: string;
  kmsKey?: string;
  bucketKey: 'Enabled' | 'Disabled';
}

export interface WebsiteSetting {
  status: 'Enabled' | 'Disabled';
  indexDocument?: string;
  errorDocument?: string;
}

export interface ObjectEntry {
  key: string;
  name: string;
  size?: number;
  lastModified?: Date;
  storageClass?: string;
}

export interface ObjectPage {
  folders: { prefix: string; name: string }[];
  objects: ObjectEntry[];
  nextToken?: string;
}

export interface ObjectVersionId {
  key: string;
  versionId?: string;
}

export interface ObjectVersion extends ObjectVersionId {
  kind: 'version' | 'delete-marker';
  latest: boolean;
  etag?: string;
}

export interface ObjectVersionPage<Item = ObjectVersionId> {
  items: Item[];
  truncated: boolean;
  nextKeyMarker?: string;
  nextVersionIdMarker?: string;
}

export interface ObjectVersionPageRequest {
  maxKeys: number;
  keyMarker?: string;
  versionIdMarker?: string;
}

export interface DeleteFailure extends ObjectVersionId {
  code: string;
  message: string;
}

export interface DeleteObjectsResult {
  errors: DeleteFailure[];
}

export interface MetadataEntry {
  key: string;
  value: string;
}

export interface ObjectHead {
  key: string;
  size?: number;
  contentType?: string;
  lastModified?: Date;
  etag?: string;
  versionId?: string;
  system: MetadataEntry[];
  user: MetadataEntry[];
  copyHeaders?: Record<string, unknown>;
}

export interface ObjectLocation {
  bucket: string;
  key: string;
}

export interface ObjectCopyOptions {
  edit?: { contentType: string; metadata: Record<string, string>; headers: Record<string, unknown> | undefined };
  onlyIfMissing?: boolean;
  sourceVersionId?: string;
  sourceETag?: string;
}

export interface UploadedPart {
  partNumber: number;
  etag: string;
}

type No = 'no-such-bucket';

export interface Api {
  NO_SUCH_BUCKET: No;
  NO_SUCH_KEY: 'no-such-key';
  NOT_FOUND: 'not-found';
  KEYS_PER_CALL: number;
  listBuckets(
    endpoint: string,
    request: { pageSize: number; prefix?: string; token?: string },
    signal: AbortSignal,
  ): Promise<BucketPage>;
  findBucket(endpoint: string, name: string, signal: AbortSignal): Promise<Bucket | No>;
  getBucketVersioning(endpoint: string, bucket: string, signal: AbortSignal): Promise<StatusSetting | No>;
  readBucketVersioning(endpoint: string, bucket: string, signal: AbortSignal): Promise<StatusSetting>;
  readObjectLockEnabled(endpoint: string, bucket: string, signal: AbortSignal): Promise<boolean>;
  readVersioningEditor(
    endpoint: string,
    bucket: string,
    signal: AbortSignal,
  ): Promise<{ status: string; objectLock: boolean }>;
  getBucketTagging(endpoint: string, bucket: string, signal: AbortSignal): Promise<Tag[] | No>;
  getBucketEncryption(endpoint: string, bucket: string, signal: AbortSignal): Promise<EncryptionSetting | No>;
  getBucketNotificationConfiguration(
    endpoint: string,
    bucket: string,
    signal: AbortSignal,
  ): Promise<NotificationConfiguration | No>;
  putBucketNotificationConfiguration(
    endpoint: string,
    bucket: string,
    configuration: NotificationConfiguration,
    signal: AbortSignal,
  ): Promise<undefined | No>;
  getBucketWebsite(endpoint: string, bucket: string, signal: AbortSignal): Promise<WebsiteSetting | No>;
  listObjects(
    endpoint: string,
    bucket: string,
    request: { prefix: string; pageSize: number; token?: string },
    signal: AbortSignal,
  ): Promise<ObjectPage | No>;
  listObjectVersions(
    endpoint: string,
    bucket: string,
    request: ObjectVersionPageRequest,
    signal: AbortSignal,
  ): Promise<ObjectVersionPage | No>;
  listObjectHistory(
    endpoint: string,
    bucket: string,
    request: ObjectVersionPageRequest & { prefix: string },
    signal: AbortSignal,
  ): Promise<ObjectVersionPage<ObjectVersion>>;
  isBucketEmpty(endpoint: string, bucket: string, signal: AbortSignal): Promise<boolean | No>;
  deleteObjects(
    endpoint: string,
    bucket: string,
    items: readonly ObjectVersionId[],
    signal: AbortSignal,
  ): Promise<DeleteObjectsResult | No>;
  deleteBucket(endpoint: string, bucket: string, signal: AbortSignal): Promise<'deleted' | 'not-empty' | No>;
  putBucketVersioning(
    endpoint: string,
    bucket: string,
    status: 'Enabled' | 'Suspended',
    signal: AbortSignal,
  ): Promise<void>;
  enableBucketVersioning(endpoint: string, bucket: string, signal: AbortSignal): Promise<void>;
  copyObject(
    endpoint: string,
    source: ObjectLocation,
    destination: ObjectLocation,
    signal: AbortSignal,
    options?: ObjectCopyOptions,
  ): Promise<void>;
  deleteObject(endpoint: string, location: ObjectLocation, signal: AbortSignal, versionId?: string): Promise<void>;
  headObject(endpoint: string, bucket: string, key: string, signal: AbortSignal): Promise<ObjectHead | 'not-found'>;
  getObjectTagging(
    endpoint: string,
    bucket: string,
    key: string,
    signal: AbortSignal,
  ): Promise<Tag[] | No | 'no-such-key'>;
  getObject(
    endpoint: string,
    bucket: string,
    key: string,
    signal: AbortSignal,
    range?: string,
    versionId?: string,
    versionETag?: string,
  ): Promise<{ bytes: Uint8Array; contentType?: string }>;
  listKeys(
    endpoint: string,
    bucket: string,
    prefix: string,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<{ keys: string[]; nextToken?: string }>;
  deleteKeys(
    endpoint: string,
    bucket: string,
    keys: readonly string[],
    signal: AbortSignal,
  ): Promise<{ deleted: number; refused: { key: string; code: string; message: string }[] }>;
  putObject(
    endpoint: string,
    bucket: string,
    key: string,
    body: Uint8Array,
    contentType: string | undefined,
    signal: AbortSignal,
  ): Promise<void>;
  createMultipartUpload(
    endpoint: string,
    bucket: string,
    key: string,
    contentType: string | undefined,
    signal: AbortSignal,
  ): Promise<string>;
  uploadPart(
    endpoint: string,
    bucket: string,
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array,
    signal: AbortSignal,
  ): Promise<UploadedPart>;
  completeMultipartUpload(
    endpoint: string,
    bucket: string,
    key: string,
    uploadId: string,
    parts: readonly UploadedPart[],
    signal: AbortSignal,
  ): Promise<void>;
  abortMultipartUpload(
    endpoint: string,
    bucket: string,
    key: string,
    uploadId: string,
    signal: AbortSignal,
  ): Promise<void>;
  holdsAnyUnder(endpoint: string, bucket: string, prefix: string, signal: AbortSignal): Promise<boolean>;
}

export interface KmsKeyChoice {
  id: string;
  arn: string;
  aliases: readonly string[];
}

export interface BucketFormValues {
  name: string;
  ownership: string;
  publicAccess: {
    blockPublicAcls: boolean;
    ignorePublicAcls: boolean;
    blockPublicPolicy: boolean;
    restrictPublicBuckets: boolean;
  };
  versioning: boolean;
  tags: Tag[];
  encryption: 'SSE-S3' | 'SSE-KMS' | 'DSSE-KMS';
  kmsKey: KmsKeyChoice | undefined;
  bucketKey: boolean;
  objectLock: boolean;
}

export type SettingRequest =
  | { setting: 'public-access-block'; publicAccess: BucketFormValues['publicAccess'] }
  | { setting: 'versioning' }
  | { setting: 'encryption'; encryption: { algorithm: string; kmsKeyId?: string; bucketKey?: boolean } };

export interface BucketRequests {
  create: { bucket: string; ownership: string; objectLock: boolean; tags: Tag[] };
  settings: SettingRequest[];
}

export type CreateOutcome =
  | { outcome: 'name-taken' }
  | { outcome: 'failed'; step: 'check' | 'create'; failure: Failure }
  | { outcome: 'created'; settingFailures: { setting: string; failure: Failure }[] };

export interface BucketFormModule {
  initialBucketForm(): BucketFormValues;
  withObjectLock(form: BucketFormValues, enabled: boolean): BucketFormValues;
  bucketRequests(form: BucketFormValues): BucketRequests;
  createOperations(endpoint: string): unknown;
  submitBucketForm(form: BucketFormValues, operations: unknown, signal: AbortSignal): Promise<CreateOutcome>;
}

export interface EmptyingOperations {
  listVersions(request: ObjectVersionPageRequest, signal: AbortSignal): Promise<ObjectVersionPage | No>;
  deleteVersions(items: readonly ObjectVersionId[], signal: AbortSignal): Promise<DeleteObjectsResult | No>;
}

export interface EmptyingResult {
  outcome: 'finished' | 'failed' | 'stopped' | 'no-such-bucket';
  deleted: number;
  failures: readonly DeleteFailure[];
}

export interface Emptying {
  emptyBucket(operations: EmptyingOperations, signal: AbortSignal): Promise<EmptyingResult>;
}

export interface UploadOperations {
  putObject(key: string, body: Uint8Array, contentType: string, signal: AbortSignal): Promise<void>;
  createMultipartUpload(key: string, contentType: string, signal: AbortSignal): Promise<string>;
  uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array,
    signal: AbortSignal,
  ): Promise<UploadedPart>;
  completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: readonly UploadedPart[],
    signal: AbortSignal,
  ): Promise<void>;
  abortMultipartUpload(key: string, uploadId: string, signal: AbortSignal): Promise<void>;
}

export interface Upload {
  PART_SIZE: number;
  DEFAULT_TYPE: string;
  putFile(
    key: string,
    file: Blob,
    options: { operations: UploadOperations; signal: AbortSignal; onAbandoned: (upload: unknown) => void },
  ): Promise<{ ok: true } | { ok: false; failure: Failure }>;
}

export type Preview =
  | { kind: 'not-previewed' }
  | { kind: 'empty' }
  | { kind: 'text'; text: string; truncated: boolean; size?: number };

export interface PreviewModule {
  PREVIEW_BYTES: number;
  isPreviewable(contentType: string | undefined): boolean;
  loadPreview(
    subject: { contentType?: string; size?: number },
    readRange: (range: string) => Promise<Uint8Array>,
  ): Promise<Preview>;
}

export interface BucketChoices {
  bucketChoices(endpoint: string | undefined): {
    read(
      endpoint: string,
      typed: string,
      token: string | undefined,
      signal: AbortSignal,
    ): Promise<{ items: Bucket[]; next?: string }>;
  };
}

export interface Row {
  kind: 'folder' | 'object';
  id: string;
  name: string;
}

export interface ObjectsRows {
  objectRows(page: ObjectPage, prefix: string): Row[];
}

export type DestinationType = 'SQS queue' | 'SNS topic' | 'Lambda function';

export interface NotificationRule {
  type: DestinationType;
  data: { Id?: string; Events?: string[] };
  arn: string | undefined;
}

export interface NotificationDraft {
  id: string;
  type: DestinationType;
  arn: string;
  events: string[];
  prefix: string;
  suffix: string;
}

export type NotificationChange =
  | { kind: 'create'; draft: NotificationDraft }
  | { kind: 'edit'; target: NotificationRule; draft: NotificationDraft }
  | { kind: 'delete'; target: NotificationRule };

export interface Notifications {
  notificationRules(configuration: NotificationConfiguration): NotificationRule[];
  filterValue(rule: NotificationRule, name: 'prefix' | 'suffix'): string | undefined;
  notificationDraft(rule?: NotificationRule): NotificationDraft;
  replaceNotification(
    configuration: NotificationConfiguration,
    change: NotificationChange,
  ): { configuration: NotificationConfiguration } | { problem: 'duplicate' | 'changed' };
}

export interface EventTypes {
  groupOf(name: string): string;
  isWildcard(name: string): boolean;
}

export interface Format {
  encryptionTypeLabel(algorithm: string): string;
  notificationDestinationPath(type: string, arn: string | undefined): string | undefined;
}

export const s3Api = (studio: StudioCode) => studio.load<Api>(`${SOURCE}/api.ts`);
export const bucketForm = (studio: StudioCode) => studio.load<BucketFormModule>(`${SOURCE}/bucket-form.ts`);
export const emptying = (studio: StudioCode) => studio.load<Emptying>(`${SOURCE}/empty-bucket.ts`);
export const upload = (studio: StudioCode) => studio.load<Upload>(`${SOURCE}/upload.ts`);
export const preview = (studio: StudioCode) => studio.load<PreviewModule>(`${SOURCE}/preview.ts`);
export const bucketChoices = (studio: StudioCode) => studio.load<BucketChoices>(`${SOURCE}/bucket-choices.ts`);
export const objectsRows = (studio: StudioCode) => studio.load<ObjectsRows>(`${SOURCE}/components/objects-rows.ts`);
export const notifications = (studio: StudioCode) => studio.load<Notifications>(`${SOURCE}/notifications.ts`);
export const eventTypes = (studio: StudioCode) => studio.load<EventTypes>(`${SOURCE}/event-types.ts`);
export const format = (studio: StudioCode) => studio.load<Format>(`${SOURCE}/format.ts`);

/** The two operations the emptying of `bucket` takes, as the page gives them. */
export function emptyingOf(api: Api, studio: StudioCode, bucket: string): EmptyingOperations {
  return {
    listVersions: (request, signal) => api.listObjectVersions(studio.endpoint, bucket, request, signal),
    deleteVersions: (items, signal) => api.deleteObjects(studio.endpoint, bucket, items, signal),
  };
}

/** The operations an upload into `bucket` takes, as the page gives them; `started` counts the uploads in parts. */
export function uploadsInto(api: Api, studio: StudioCode, bucket: string): UploadOperations & { started: number } {
  const at = studio.endpoint;
  const operations: UploadOperations & { started: number } = {
    started: 0,
    putObject: (key, body, type, signal) => api.putObject(at, bucket, key, body, type, signal),
    createMultipartUpload: (key, type, signal) => {
      operations.started += 1;
      return api.createMultipartUpload(at, bucket, key, type, signal);
    },
    uploadPart: (key, id, n, body, signal) => api.uploadPart(at, bucket, key, id, n, body, signal),
    completeMultipartUpload: (key, id, parts, signal) => api.completeMultipartUpload(at, bucket, key, id, parts, signal),
    abortMultipartUpload: (key, id, signal) => api.abortMultipartUpload(at, bucket, key, id, signal),
  };
  return operations;
}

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

/** The bytes of a text. */
export const bytes = (value: string) => new TextEncoder().encode(value);

/** A bucket as a direct `ListBuckets` reports it, in the shape Studio gives one. */
export function asStudio(bucket: DirectBucket | undefined) {
  return {
    name: bucket?.Name,
    region: bucket?.BucketRegion,
    arn: bucket?.BucketArn,
    created: bucket?.CreationDate?.getTime(),
  };
}

/** A bucket Studio gave, in the shape `asStudio` compares. */
export function fromStudio(bucket: Bucket | undefined) {
  return {
    name: bucket?.name,
    region: bucket?.region,
    arn: bucket?.arn,
    created: bucket?.creationDate?.getTime(),
  };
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

/** How many direct calls of a Given are out at once. */
const AT_ONCE = 25;

/** The most items one direct `DeleteObjects` takes. */
const PER_DELETE = 1000;

export type Seeded = ReturnType<typeof seeded>;

/** The Given of one check, and its cleanup (the head of this file). */
export function seeded(ctx: Ctx, tag: string) {
  const port = ctx.emulatorPort;
  // Qualified by service: the cleanup sweeps by this prefix, which no other service's tag may start with.
  const prefix = checkPrefix(ctx, `s3-${tag}`);
  const s3 = new S3({ ...config(ctx, port), forcePathStyle: true });
  const kms = new KMS(config(ctx, port));
  const sqs = new SQS(config(ctx, port));
  const sns = new SNS(config(ctx, port));
  const lambda = new Lambda(config(ctx, port));
  const iam = new IAM(config(ctx, port));
  const locked = new Set<string>();
  const keys: string[] = [];
  const topics: string[] = [];
  const functions: string[] = [];
  const roles: string[] = [];

  /** Every bucket a direct `ListBuckets` names under `start`, over its pages. */
  async function buckets(start: string = prefix): Promise<DirectBucket[]> {
    const found: DirectBucket[] = [];
    let token: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await s3.listBuckets({ Prefix: start, MaxBuckets: 1000, ContinuationToken: token });
      found.push(...(page.Buckets ?? []));
      if (!page.ContinuationToken) return found;
      token = page.ContinuationToken;
    }
    throw new EnvError(`a direct ListBuckets did not end in ${String(MOST_PAGES)} pages`);
  }

  /** Every version and delete marker a direct `ListObjectVersions` gives, over its pages. */
  async function versions(bucket: string): Promise<{ versions: DirectVersion[]; markers: DeleteMarkerEntry[] }> {
    const found = { versions: [] as DirectVersion[], markers: [] as DeleteMarkerEntry[] };
    let KeyMarker: string | undefined;
    let VersionIdMarker: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await s3.listObjectVersions({ Bucket: bucket, KeyMarker, VersionIdMarker });
      found.versions.push(...(page.Versions ?? []));
      found.markers.push(...(page.DeleteMarkers ?? []));
      if (!page.IsTruncated) return found;
      KeyMarker = page.NextKeyMarker;
      VersionIdMarker = page.NextVersionIdMarker;
    }
    throw new EnvError(`a direct ListObjectVersions did not end in ${String(MOST_PAGES)} pages`);
  }

  /** Every object a direct `ListObjectsV2` gives under `under`, with no delimiter, over its pages. */
  async function objects(bucket: string, under = ''): Promise<_Object[]> {
    const found: _Object[] = [];
    let token: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await s3.listObjectsV2({ Bucket: bucket, Prefix: under, ContinuationToken: token });
      found.push(...(page.Contents ?? []));
      if (!page.IsTruncated || !page.NextContinuationToken) return found;
      token = page.NextContinuationToken;
    }
    throw new EnvError(`a direct ListObjectsV2 did not end in ${String(MOST_PAGES)} pages`);
  }

  /** The uploads in parts a direct `ListMultipartUploads` gives. */
  async function uploads(bucket: string): Promise<{ key: string | undefined; id: string | undefined }[]> {
    const page = await s3.listMultipartUploads({ Bucket: bucket });
    return (page.Uploads ?? []).map((item) => ({ key: item.Key, id: item.UploadId }));
  }

  async function removeBucket(bucket: string): Promise<void> {
    const held = await versions(bucket);
    if (locked.has(bucket))
      for (const version of held.versions)
        await s3.putObjectLegalHold({
          Bucket: bucket,
          Key: version.Key,
          VersionId: version.VersionId,
          LegalHold: { Status: 'OFF' },
        });
    const items = [...held.versions, ...held.markers].map((item) => ({ Key: item.Key, VersionId: item.VersionId }));
    for (let from = 0; from < items.length; from += PER_DELETE)
      await s3.deleteObjects({ Bucket: bucket, Delete: { Objects: items.slice(from, from + PER_DELETE), Quiet: true } });
    for (const item of await uploads(bucket))
      await s3.abortMultipartUpload({ Bucket: bucket, Key: item.key, UploadId: item.id });
    await s3.deleteBucket({ Bucket: bucket });
  }

  ctx.own({
    dispose: async () => {
      try {
        for (const bucket of await buckets()) if (bucket.Name) await removeBucket(bucket.Name);
        for (const QueueUrl of (await sqs.listQueues({ QueueNamePrefix: prefix })).QueueUrls ?? [])
          await sqs.deleteQueue({ QueueUrl });
        for (const TopicArn of topics) await sns.deleteTopic({ TopicArn });
        for (const FunctionName of functions) await lambda.deleteFunction({ FunctionName });
        for (const RoleName of roles) await iam.deleteRole({ RoleName });
        for (const KeyId of keys)
          if ((await kms.describeKey({ KeyId })).KeyMetadata?.DeletionDate === undefined)
            await kms.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 7 });
      } finally {
        for (const client of [s3, kms, sqs, sns, lambda, iam]) client.destroy();
      }
    },
  });

  /** A policy that lets S3 use a destination for any bucket of the check. */
  const allowS3 = (action: string, resource: string) =>
    JSON.stringify({
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: { Service: 's3.amazonaws.com' },
          Action: action,
          Resource: resource,
          Condition: { ArnLike: { 'aws:SourceArn': `arn:aws:s3:::${prefix}*` } },
        },
      ],
    });

  return {
    port,
    prefix,
    s3,
    buckets,
    versions,
    objects,
    uploads,
    /** A bucket made directly; a bucket made with Object Lock has its legal holds lifted by the cleanup. */
    async bucket(name: string, input: Partial<CreateBucketCommandInput> = {}): Promise<string> {
      await s3.createBucket({ Bucket: name, ...input });
      if (input.ObjectLockEnabledForBucket === true) locked.add(name);
      return name;
    },
    /** Sets a bucket's versioning directly. */
    async versioning(bucket: string, Status: 'Enabled' | 'Suspended'): Promise<void> {
      await s3.putBucketVersioning({ Bucket: bucket, VersioningConfiguration: { Status } });
    },
    /** The status a direct `GetBucketVersioning` reports; `undefined` when it reports none. */
    async versioningStatus(bucket: string): Promise<string | undefined> {
      return (await s3.getBucketVersioning({ Bucket: bucket })).Status;
    },
    /** An object put directly; the answer of the put. */
    put(
      bucket: string,
      key: string,
      body: string | Uint8Array,
      input: Partial<PutObjectCommandInput> = {},
    ): Promise<PutObjectCommandOutput> {
      return s3.putObject({ Bucket: bucket, Key: key, Body: typeof body === 'string' ? bytes(body) : body, ...input });
    },
    /** Objects put directly, `AT_ONCE` at a time. */
    async putAll(bucket: string, names: readonly string[], body: (key: string) => string): Promise<void> {
      for (let from = 0; from < names.length; from += AT_ONCE)
        await Promise.all(
          names.slice(from, from + AT_ONCE).map((key) => s3.putObject({ Bucket: bucket, Key: key, Body: bytes(body(key)) })),
        );
    },
    /** The bytes a direct `GetObject` gives, of the latest version or of `versionId`. */
    async body(bucket: string, key: string, versionId?: string): Promise<Uint8Array> {
      const output = await s3.getObject({ Bucket: bucket, Key: key, VersionId: versionId });
      if (!output.Body) throw new EnvError(`a direct GetObject of ${key} gave no body`);
      return output.Body.transformToByteArray();
    },
    /** The tags a direct `GetObjectTagging` gives, by key. */
    async objectTags(bucket: string, key: string): Promise<Tag[]> {
      const set = (await s3.getObjectTagging({ Bucket: bucket, Key: key })).TagSet ?? [];
      return set.map((tag) => ({ key: tag.Key ?? '', value: tag.Value ?? '' })).sort((a, b) => a.key.localeCompare(b.key));
    },
    /** A KMS key made directly. */
    async key(): Promise<KeyMetadata & { KeyId: string; Arn: string }> {
      const made = (await kms.createKey({ Description: `${prefix} ${tag}` })).KeyMetadata;
      if (!made?.KeyId || !made.Arn) throw new EnvError('a direct CreateKey gave no key');
      keys.push(made.KeyId);
      return made as KeyMetadata & { KeyId: string; Arn: string };
    },
    /** A queue made directly whose policy allows S3 to send; its name and its ARN as SQS reports it. */
    async queue(name: string): Promise<{ name: string; arn: string }> {
      const QueueUrl = (await sqs.createQueue({ QueueName: name })).QueueUrl;
      if (!QueueUrl) throw new EnvError('a direct CreateQueue gave no URL');
      const arn = (await sqs.getQueueAttributes({ QueueUrl, AttributeNames: ['QueueArn'] })).Attributes?.QueueArn;
      if (!arn) throw new EnvError('a direct GetQueueAttributes gave no ARN');
      await sqs.setQueueAttributes({ QueueUrl, Attributes: { Policy: allowS3('sqs:SendMessage', arn) } });
      return { name, arn };
    },
    /** A topic made directly whose policy allows S3 to publish; its ARN as SNS reports it. */
    async topic(name: string): Promise<string> {
      const made = (await sns.createTopic({ Name: name })).TopicArn;
      if (!made) throw new EnvError('a direct CreateTopic gave no ARN');
      topics.push(made);
      await sns.setTopicAttributes({ TopicArn: made, AttributeName: 'Policy', AttributeValue: allowS3('sns:Publish', made) });
      const arn = (await sns.getTopicAttributes({ TopicArn: made })).Attributes?.TopicArn;
      if (!arn) throw new EnvError('a direct GetTopicAttributes gave no ARN');
      return arn;
    },
    /** A function made directly, with a role of its own, that S3 may invoke; its name and its ARN as Lambda reports it. */
    async lambdaFunction(name: string): Promise<{ name: string; arn: string }> {
      const role = await iam.createRole({
        RoleName: name,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: '2012-10-17',
          Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
        }),
      });
      if (!role.Role?.Arn) throw new EnvError('a direct CreateRole gave no ARN');
      roles.push(name);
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
        StatementId: 's3',
        Action: 'lambda:InvokeFunction',
        Principal: 's3.amazonaws.com',
      });
      const arn = (await lambda.getFunctionConfiguration({ FunctionName: name })).FunctionArn;
      if (!arn) throw new EnvError('a direct GetFunctionConfiguration gave no ARN');
      return { name, arn };
    },
  };
}
