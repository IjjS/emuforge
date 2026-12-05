import {
  GetLifecyclePolicyPreviewCommand,
  type LifecyclePolicyPreviewResult,
  type LifecyclePolicyRuleAction,
} from '@aws-sdk/client-ecr';

import { sendEcr } from './client';
import type { ImageChoice } from './images-api';
import { policyNotFound } from './policy-api';

export const GET_LIFECYCLE_POLICY_PREVIEW = 'GetLifecyclePolicyPreview';

const PAGE_SIZE = 25;
const TAG_STATUS = { tagged: 'TAGGED', untagged: 'UNTAGGED' } as const;
const STATUSES = ['IN_PROGRESS', 'COMPLETE', 'EXPIRED', 'FAILED'] as const;
const STORAGE_CLASSES = ['STANDARD', 'ARCHIVE'] as const;

type Classified<T, Given> = { kind: 'known'; value: T } | { kind: 'given'; value: Given };
export type PreviewStatus = Classified<(typeof STATUSES)[number], string | undefined>;
export type PreviewStorageClass = Classified<(typeof STORAGE_CLASSES)[number], string | undefined>;
export type PreviewAction = Classified<
  'EXPIRE' | 'TRANSITION',
  { type?: string | undefined; targetStorageClass?: string | undefined } | undefined
>;

export type PreviewRow = Omit<LifecyclePolicyPreviewResult, 'action' | 'storageClass' | 'imageTags'> & {
  imageTags: string[];
  action: PreviewAction;
  storageClass: PreviewStorageClass;
};

export interface PreviewSummary {
  expiringImageTotalCount: number | undefined;
  transitioningImageTotalCounts: {
    targetStorageClass: PreviewStorageClass;
    imageTotalCount: number | undefined;
  }[];
}

export interface LifecyclePreviewResult {
  kind: 'preview';
  status: PreviewStatus;
  text: string | undefined;
  rows: PreviewRow[];
  summary: PreviewSummary | undefined;
  next: string | undefined;
}

function classify<T extends string>(
  values: readonly T[],
  value: string | undefined,
): Classified<T, string | undefined> {
  const known = values.find((candidate) => candidate === value);
  return known === undefined ? { kind: 'given', value } : { kind: 'known', value: known };
}

export function previewStatus(value: string | undefined): PreviewStatus {
  return classify(STATUSES, value);
}

export function isPreviewRunning(status: PreviewStatus): boolean {
  return status.kind === 'known' && status.value === 'IN_PROGRESS';
}

function previewAction(value: LifecyclePolicyRuleAction | undefined): PreviewAction {
  if (value?.type === 'EXPIRE' || (value?.type === 'TRANSITION' && value.targetStorageClass === 'ARCHIVE')) {
    return { kind: 'known', value: value.type };
  }
  return { kind: 'given', value };
}

export async function readLifecyclePolicyPreview(
  endpoint: string,
  name: string,
  { choice, token }: { choice: ImageChoice; token?: string | undefined },
  signal: AbortSignal,
): Promise<LifecyclePreviewResult | { kind: 'none' }> {
  const output = await sendEcr(
    endpoint,
    GET_LIFECYCLE_POLICY_PREVIEW,
    (client, abortSignal) =>
      client.send(
        new GetLifecyclePolicyPreviewCommand({
          repositoryName: name,
          maxResults: PAGE_SIZE,
          ...(choice === 'all' ? {} : { filter: { tagStatus: TAG_STATUS[choice] } }),
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  ).catch((error: unknown) => policyNotFound(error, signal, 'LifecyclePolicyPreviewNotFoundException'));
  if (output === undefined) return { kind: 'none' };

  const summary = output.summary;
  return {
    kind: 'preview',
    status: previewStatus(output.status),
    text: output.lifecyclePolicyText,
    rows: (output.previewResults ?? []).map(({ action, storageClass, imageTags, ...row }) => ({
      ...row,
      imageTags: imageTags ?? [],
      action: previewAction(action),
      storageClass: classify(STORAGE_CLASSES, storageClass),
    })),
    summary:
      summary === undefined
        ? undefined
        : {
            expiringImageTotalCount: summary.expiringImageTotalCount,
            transitioningImageTotalCounts: (summary.transitioningImageTotalCounts ?? []).map((entry) => ({
              targetStorageClass: classify(STORAGE_CLASSES, entry.targetStorageClass),
              imageTotalCount: entry.imageTotalCount,
            })),
          },
    next: output.nextToken,
  };
}
