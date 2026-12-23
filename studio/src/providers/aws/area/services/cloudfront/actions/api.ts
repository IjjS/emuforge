import {
  AssociateAliasCommand,
  CreateMonitoringSubscriptionCommand,
  DeleteMonitoringSubscriptionCommand,
  GetMonitoringSubscriptionCommand,
  ListTagsForResourceCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type RealtimeMetricsSubscriptionStatus,
} from '@aws-sdk/client-cloudfront';

import { RequestError, reportedServiceCode, sendRequest } from '../../../../../../lib/aws/request';
import type { TagRow } from '../../../lib/tag-rows';
import { cloudFrontClient } from '../client';

export const DETAIL_OPERATIONS = {
  readTags: 'ListTagsForResource',
  saveTag: 'TagResource',
  removeTag: 'UntagResource',
  readMonitoring: 'GetMonitoringSubscription',
  createMonitoring: 'CreateMonitoringSubscription',
  deleteMonitoring: 'DeleteMonitoringSubscription',
  associateAlias: 'AssociateAlias',
} as const;

export interface DistributionTag {
  key: string;
  value: string | undefined;
}

export type MonitoringRead = { found: false } | { found: true; status: RealtimeMetricsSubscriptionStatus | undefined };

export async function readTags(endpoint: string, arn: string, signal: AbortSignal): Promise<DistributionTag[]> {
  const command = new ListTagsForResourceCommand({ Resource: arn });
  const { Tags } = await sendRequest(
    DETAIL_OPERATIONS.readTags,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return (Tags?.Items ?? [])
    .map(({ Key, Value }) => ({ key: Key ?? '', value: Value }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export async function saveTag(endpoint: string, arn: string, tag: TagRow, signal: AbortSignal) {
  const command = new TagResourceCommand({ Resource: arn, Tags: { Items: [{ Key: tag.key, Value: tag.value }] } });
  await sendRequest(
    DETAIL_OPERATIONS.saveTag,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function removeTag(endpoint: string, arn: string, key: string, signal: AbortSignal) {
  const command = new UntagResourceCommand({ Resource: arn, TagKeys: { Items: [key] } });
  await sendRequest(
    DETAIL_OPERATIONS.removeTag,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function readMonitoring(endpoint: string, id: string, signal: AbortSignal): Promise<MonitoringRead> {
  const command = new GetMonitoringSubscriptionCommand({ DistributionId: id });
  try {
    const { MonitoringSubscription } = await sendRequest(
      DETAIL_OPERATIONS.readMonitoring,
      (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    return {
      found: true,
      status: MonitoringSubscription?.RealtimeMetricsSubscriptionConfig?.RealtimeMetricsSubscriptionStatus,
    };
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.sessionRefused !== true &&
      reportedServiceCode(error.failure) === 'NoSuchMonitoringSubscription'
    ) {
      return { found: false };
    }
    throw error;
  }
}

export async function createMonitoring(
  endpoint: string,
  id: string,
  status: RealtimeMetricsSubscriptionStatus,
  signal: AbortSignal,
) {
  const command = new CreateMonitoringSubscriptionCommand({
    DistributionId: id,
    MonitoringSubscription: {
      RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: status },
    },
  });
  await sendRequest(
    DETAIL_OPERATIONS.createMonitoring,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function deleteMonitoring(endpoint: string, id: string, signal: AbortSignal) {
  const command = new DeleteMonitoringSubscriptionCommand({ DistributionId: id });
  await sendRequest(
    DETAIL_OPERATIONS.deleteMonitoring,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function associateAlias(endpoint: string, id: string, alias: string, signal: AbortSignal) {
  const command = new AssociateAliasCommand({ TargetDistributionId: id, Alias: alias });
  await sendRequest(
    DETAIL_OPERATIONS.associateAlias,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
