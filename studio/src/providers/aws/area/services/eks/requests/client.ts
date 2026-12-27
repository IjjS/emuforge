import { EKSClient, ResourceNotFoundException } from '@aws-sdk/client-eks';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { reportedServiceCode, RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../lib/aws/request';

export const OPERATIONS = {
  listClusters: 'ListClusters',
  describeCluster: 'DescribeCluster',
  createCluster: 'CreateCluster',
  updateClusterConfig: 'UpdateClusterConfig',
  deleteCluster: 'DeleteCluster',
  registerCluster: 'RegisterCluster',
  deregisterCluster: 'DeregisterCluster',
  associateEncryptionConfig: 'AssociateEncryptionConfig',
  listTagsForResource: 'ListTagsForResource',
  tagResource: 'TagResource',
  untagResource: 'UntagResource',
  describeClusterVersions: 'DescribeClusterVersions',
  updateClusterVersion: 'UpdateClusterVersion',
  listUpdates: 'ListUpdates',
  describeUpdate: 'DescribeUpdate',
  cancelUpdate: 'CancelUpdate',
  listInsights: 'ListInsights',
  describeInsight: 'DescribeInsight',
  describeInsightsRefresh: 'DescribeInsightsRefresh',
  startInsightsRefresh: 'StartInsightsRefresh',
} as const;

/** How many items a page of clusters, updates or insights asks for unless the caller chooses another size. */
export const LIST_PAGE_SIZE = 25;

type Send<T> = (client: EKSClient, abortSignal: AbortSignal) => Promise<T>;

const clients = new Map<string, EKSClient>();

/** One attempt per request: the SDK must not send a write a second time by itself. */
function eksClient(endpoint: string): EKSClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(EKSClient, { endpoint }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}

export function sendEks<T>(endpoint: string, operation: string, send: Send<T>, signal: AbortSignal): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(eksClient(endpoint), abortSignal), signal);
}

export function unreadable(operation: string, message: string): RequestError {
  return new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER, message });
}

export function isMissingRecord(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    reportedServiceCode(error.failure) === 'ResourceNotFoundException'
  );
}

/** A read of one record: what it holds, or which record is missing, the one asked for or its cluster. */
export type RecordRead<T, Missing extends string> =
  { found: true; value: T } | { found: false; missing: Missing | 'cluster' };

export async function readRecord<T, Missing extends string>(
  endpoint: string,
  operation: string,
  missing: Missing,
  send: Send<T>,
  signal: AbortSignal,
): Promise<RecordRead<T, Missing>> {
  let refusal: unknown;
  try {
    const value = await sendEks(
      endpoint,
      operation,
      (client, abortSignal) =>
        send(client, abortSignal).catch((error: unknown) => {
          refusal = error;
          throw error;
        }),
      signal,
    );
    return { found: true, value };
  } catch (error) {
    if (!isMissingRecord(error)) throw error;
    // The same code stands for every missing record. The error names the cluster only when that is what is missing.
    const clusterMissing = refusal instanceof ResourceNotFoundException && Boolean(refusal.clusterName);
    return { found: false, missing: clusterMissing ? 'cluster' : missing };
  }
}
