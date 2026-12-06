// What ECR's request checks share (test-criteria/ecr.md, issues 74, 757 and 758): the loaders of Studio's own modules of the
// service, typed by what the checks call of them (design.md, section 4), the Given of a request check on the run's
// emulator, and the walk over a pager's pages. Nothing here takes a `page`: a request check has no browser.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import type { CreateRepositoryCommandInput, ImageDetail, Repository, Tag } from '@aws-sdk/client-ecr';

import { EnvError, type Ctx } from '../../support/check';
import { ownEmulatorStudio, type StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';
import { seeded, STATE_BOUND_MS } from './ecr-direct';

const SOURCE = 'providers/aws/area/services/ecr';

export interface Page<T> {
  items: T[];
  next?: string;
}

export type RepositoryRead = { kind: 'found'; repository: Repository } | { kind: 'not-found' };

export interface RepositoriesApi {
  REPOSITORIES_PAGE_SIZE: number;
  listRepositories(endpoint: string, token: string | undefined, signal: AbortSignal): Promise<Page<Repository>>;
  readRepository(endpoint: string, name: string, signal: AbortSignal): Promise<RepositoryRead>;
  listRepositoryTags(endpoint: string, arn: string, signal: AbortSignal): Promise<Tag[]>;
  deleteRepository(endpoint: string, name: string, signal: AbortSignal): Promise<void>;
}

export type ImageChoice = 'all' | 'tagged' | 'untagged';
export type RepositoryImage = Omit<ImageDetail, 'imageTags'> & { imageTags: string[] };
export type DeleteImageResult = { kind: 'deleted' } | { kind: 'refused'; code?: string; reason?: string };

export interface ImagesApi {
  IMAGES_PAGE_SIZE: number;
  listImages(
    endpoint: string,
    name: string,
    choice: ImageChoice,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<Page<RepositoryImage>>;
  deleteImage(endpoint: string, name: string, digest: string, signal: AbortSignal): Promise<DeleteImageResult>;
}

export interface CreateApi {
  createRepository(
    endpoint: string,
    input: CreateRepositoryCommandInput,
    signal: AbortSignal,
  ): Promise<Repository & { repositoryName: string }>;
}

export interface TagRow {
  key: string;
  value: string;
}

export interface UpdateApi {
  putTagMutability(
    endpoint: string,
    repositoryName: string,
    mutability: string,
    filters: readonly string[],
    signal: AbortSignal,
  ): Promise<void>;
  putScanOnPush(endpoint: string, repositoryName: string, scanOnPush: boolean, signal: AbortSignal): Promise<void>;
  tagRepository(endpoint: string, resourceArn: string, tags: readonly TagRow[], signal: AbortSignal): Promise<void>;
  untagRepository(endpoint: string, resourceArn: string, tagKeys: string[], signal: AbortSignal): Promise<void>;
}

/** The create form's values, as S2 holds them. */
export interface RepositoryForm {
  name: string;
  mutability: string;
  filters: readonly string[];
  scanOnPush: boolean;
  encryptionType: string;
  kmsKey: { id: string; arn: string; aliases: readonly string[] } | undefined;
  tags: readonly TagRow[];
}

export interface FormModule {
  /** The form as S2 opens it. */
  initialRepositoryForm: RepositoryForm;
  /** What S2 sends for a form. */
  createRepositoryInput(form: RepositoryForm): CreateRepositoryCommandInput;
}

export type PolicyRead = { kind: 'set'; text: string | undefined } | { kind: 'none' };

export interface PolicyApi {
  readRepositoryPolicy(endpoint: string, name: string, signal: AbortSignal): Promise<PolicyRead>;
  setRepositoryPolicy(
    endpoint: string,
    name: string,
    text: string,
    force: boolean,
    signal: AbortSignal,
  ): Promise<string | undefined>;
  deleteRepositoryPolicy(endpoint: string, name: string, signal: AbortSignal): Promise<void>;
}

/** A value Studio knows (`known`), or the value as the emulator gave it (`given`). */
export type Classified<T> = { kind: 'known'; value: string } | { kind: 'given'; value: T };
export type PreviewStatus = Classified<string | undefined>;
export type PreviewStorageClass = Classified<string | undefined>;
export type PreviewAction = Classified<{ type?: string; targetStorageClass?: string } | undefined>;

export interface LifecycleApi {
  readLifecyclePolicy(endpoint: string, name: string, signal: AbortSignal): Promise<PolicyRead>;
  putLifecyclePolicy(endpoint: string, name: string, text: string, signal: AbortSignal): Promise<string | undefined>;
  deleteLifecyclePolicy(endpoint: string, name: string, signal: AbortSignal): Promise<void>;
  startLifecyclePolicyPreview(
    endpoint: string,
    name: string,
    text: string | undefined,
    signal: AbortSignal,
  ): Promise<PreviewStatus>;
}

export interface PreviewRow {
  imageDigest?: string;
  imageTags: string[];
  imagePushedAt?: Date;
  appliedRulePriority?: number;
  action: PreviewAction;
  storageClass: PreviewStorageClass;
}

export interface PreviewSummary {
  expiringImageTotalCount: number | undefined;
  transitioningImageTotalCounts: { targetStorageClass: PreviewStorageClass; imageTotalCount: number | undefined }[];
}

export interface PreviewResult {
  kind: 'preview';
  status: PreviewStatus;
  text: string | undefined;
  rows: PreviewRow[];
  summary: PreviewSummary | undefined;
  next: string | undefined;
}

export interface PreviewApi {
  isPreviewRunning(status: PreviewStatus): boolean;
  readLifecyclePolicyPreview(
    endpoint: string,
    name: string,
    position: { choice: ImageChoice; token?: string | undefined },
    signal: AbortSignal,
  ): Promise<PreviewResult | { kind: 'none' }>;
}

export interface PolicyText {
  layOutLifecyclePolicy(text: string): string;
}

// ---------------------------------------------------------------------------------------------------------------
// An image's own page (issue 758, design.md section 1).
// ---------------------------------------------------------------------------------------------------------------

/** A status Studio knows (`known`), or the value as the emulator gave it (`given`), as `classify.ts` gives it. */
export type Status = Classified<string | undefined>;

export type ImageRow = RepositoryImage & { imageStatus: Status };
export type ImageRead = { kind: 'found'; image: ImageRow } | { kind: 'image-not-found' } | { kind: 'repository-not-found' };
export type RemoveTagResult = { kind: 'removed' } | { kind: 'moved' } | { kind: 'refused'; code?: string; reason?: string };

export interface ImageApi {
  readImage(endpoint: string, name: string, digest: string, signal: AbortSignal): Promise<ImageRead>;
  removeTag(endpoint: string, name: string, digest: string, tag: string, signal: AbortSignal): Promise<RemoveTagResult>;
}

export type ManifestRead =
  | { kind: 'manifest'; text: string | undefined; mediaType: string | undefined; size: number | undefined }
  | { kind: 'refused'; code?: string; reason?: string };

export interface ManifestApi {
  readManifest(endpoint: string, name: string, digest: string, signal: AbortSignal): Promise<ManifestRead>;
}

export interface ScanFinding {
  name?: string;
  description?: string;
  uri?: string;
  severity: Status;
  attributes: { key?: string; value?: string }[];
}

export type ScanRead =
  | { kind: 'none' }
  | {
      kind: 'scan';
      status: Status;
      description: string | undefined;
      completedAt: Date | undefined;
      counts: { severity: Status; count: number }[];
      findings: ScanFinding[];
      next: string | undefined;
    };

export interface ScanApi {
  readScan(endpoint: string, name: string, digest: string, token: string | undefined, signal: AbortSignal): Promise<ScanRead>;
  startImageScan(endpoint: string, name: string, digest: string, signal: AbortSignal): Promise<Status>;
  isScanRunning(status: Status): boolean;
}

export interface StorageClassApi {
  updateImageStorageClass(
    endpoint: string,
    name: string,
    digest: string,
    target: 'ARCHIVE' | 'STANDARD',
    signal: AbortSignal,
  ): Promise<Status>;
  isActivating(status: Status): boolean;
  storageClassActions(status: Status): { archive: boolean; restore: boolean };
}

export interface Referrer {
  digest: string | undefined;
  artifactType: string | undefined;
  mediaType: string | undefined;
  size: number | undefined;
  annotations: { key: string; value: string }[];
  status: Status;
}

export interface ReferrersApi {
  REFERRERS_PAGE_SIZE: number;
  listReferrers(
    endpoint: string,
    name: string,
    digest: string,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<Page<Referrer>>;
}

export interface SigningStatusRow {
  signingProfileArn: string | undefined;
  status: Status;
  failureCode: string | undefined;
  failureReason: string | undefined;
}

export interface ReplicationStatusRow {
  region: string | undefined;
  registryId: string | undefined;
  status: Status;
  failureCode: string | undefined;
}

export interface ImageStatusApi {
  readSigningStatus(endpoint: string, name: string, digest: string, signal: AbortSignal): Promise<SigningStatusRow[]>;
  readReplicationStatus(
    endpoint: string,
    name: string,
    digest: string,
    signal: AbortSignal,
  ): Promise<ReplicationStatusRow[]>;
}

/** The words the image's page shows for a classified value (`image-format.ts`). */
export interface ImageFormat {
  imageStatusText(status: string | undefined): string;
  scanStatusText(status: Status): string;
  signingStatusText(status: Status): string;
  replicationStatusText(status: Status): string;
  referrerStatusText(status: Status): string;
}

/**
 * The words the image's page shows for the known statuses a check reads until or asserts (requirement section 4):
 * Studio's own, never the emulator's values. A check tells "the known status complete" by them.
 */
export const WORDS = {
  active: 'Active',
  archived: 'Archived',
  activating: 'Activating',
  pending: 'Pending',
  inProgress: 'In progress',
  complete: 'Complete',
  failed: 'Failed',
} as const;

export const imageApi = (studio: StudioCode) => studio.load<ImageApi>(`${SOURCE}/image-api.ts`);
export const manifestApi = (studio: StudioCode) => studio.load<ManifestApi>(`${SOURCE}/manifest-api.ts`);
export const scanApi = (studio: StudioCode) => studio.load<ScanApi>(`${SOURCE}/scan-api.ts`);
export const storageClassApi = (studio: StudioCode) => studio.load<StorageClassApi>(`${SOURCE}/storage-class-api.ts`);
export const referrersApi = (studio: StudioCode) => studio.load<ReferrersApi>(`${SOURCE}/referrers-api.ts`);
export const imageStatusApi = (studio: StudioCode) => studio.load<ImageStatusApi>(`${SOURCE}/image-status-api.ts`);
export const imageFormat = (studio: StudioCode) => studio.load<ImageFormat>(`${SOURCE}/image-format.ts`);

/** The Given of a check labelled `own-emulator`: an emulator of its own, and Studio's code in front of it. */
export async function ownGiven(ctx: Ctx) {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  return { g: seeded(ctx, emulatorPort), studio };
}

/** A digest of the digest's form that names no image of the check's: `digest` with its hex reversed. */
export function reversed(digest: string): string {
  const [algorithm, hex] = digest.split(':');
  if (algorithm === undefined || hex === undefined) throw new Error(`${digest} is not of the digest's form`);
  return `${algorithm}:${[...hex].reverse().join('')}`;
}

/**
 * Calls `read` until `done` holds of what it gave, within `STATE_BOUND_MS`: every value it gave, the last the one
 * `done` holds of. The check fails when the bound runs out first, naming what it read last.
 */
export async function readUntil<T>(what: string, read: () => Promise<T>, done: (value: T) => boolean): Promise<T[]> {
  const reads: T[] = [];
  const last = await waitFor(STATE_BOUND_MS, async () => {
    const value = await read();
    reads.push(value);
    return done(value) ? value : undefined;
  });
  if (last === undefined) {
    throw new Error(`${what}: not reached in ${String(STATE_BOUND_MS)} ms; read last ${JSON.stringify(reads.at(-1))}`);
  }
  return reads;
}

export const repositoriesApi = (studio: StudioCode) => studio.load<RepositoriesApi>(`${SOURCE}/repositories-api.ts`);
export const imagesApi = (studio: StudioCode) => studio.load<ImagesApi>(`${SOURCE}/images-api.ts`);
export const createApi = (studio: StudioCode) => studio.load<CreateApi>(`${SOURCE}/create-api.ts`);
export const updateApi = (studio: StudioCode) => studio.load<UpdateApi>(`${SOURCE}/update-api.ts`);
export const formModule = (studio: StudioCode) => studio.load<FormModule>(`${SOURCE}/repository-form.ts`);
export const policyApi = (studio: StudioCode) => studio.load<PolicyApi>(`${SOURCE}/policy-api.ts`);
export const lifecycleApi = (studio: StudioCode) => studio.load<LifecycleApi>(`${SOURCE}/lifecycle-api.ts`);
export const previewApi = (studio: StudioCode) => studio.load<PreviewApi>(`${SOURCE}/preview-api.ts`);
export const policyText = (studio: StudioCode) => studio.load<PolicyText>(`${SOURCE}/policy-text.ts`);

/** The Given of a request check: on the run's emulator. */
export function given(ctx: Ctx) {
  return seeded(ctx, ctx.emulatorPort);
}

/** The most pages of a pager a check follows; a bound, not a condition. */
export const MOST_PAGES = 400;

/**
 * The pages a pager gives, from no token on with the token each page gave, until a page gives none or `until` says
 * of a page that the walk may end; an environment failure when neither comes within the bound.
 */
export async function pagesOf<T>(
  read: (token: string | undefined) => Promise<Page<T>>,
  until: (page: Page<T>) => boolean = () => false,
): Promise<Page<T>[]> {
  const pages: Page<T>[] = [];
  let token: string | undefined;
  for (let n = 0; n < MOST_PAGES; n++) {
    const page = await read(token);
    pages.push(page);
    if (page.next === undefined || until(page)) return pages;
    token = page.next;
  }
  throw new EnvError(`a list did not end in ${String(MOST_PAGES)} pages`);
}

/** The instant of a date, for comparing a date Studio gave with one a direct answer gave. */
export const time = (date: Date | undefined) => date?.getTime();

/** A preview as Studio read it; the check fails when Studio read none. */
export function previewOf(read: PreviewResult | { kind: 'none' }, what: string): PreviewResult {
  if (read.kind !== 'preview') throw new Error(`${what}: Studio read no preview`);
  return read;
}
