// What ECR's request checks share (test-criteria/ecr.md, issues 74 and 757): the loaders of Studio's own modules of the
// service, typed by what the checks call of them (design.md, section 4), the Given of a request check on the run's
// emulator, and the walk over a pager's pages. Nothing here takes a `page`: a request check has no browser.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import type { CreateRepositoryCommandInput, ImageDetail, Repository, Tag } from '@aws-sdk/client-ecr';

import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { seeded } from './ecr-direct';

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
