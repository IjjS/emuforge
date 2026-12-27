import { KafkaClient, ListClustersV2Command, ListTopicsCommand } from '@aws-sdk/client-kafka';
import { DescribeClustersCommand, RedshiftClient, type Endpoint } from '@aws-sdk/client-redshift';

import type { ChoiceSource } from '../../../../components/use-paged-choices';
import type { TokenPage } from '../../../../components/use-token-listing';
import { text, withValues } from '../../../../lib/ec2-client';
import { createAwsClient } from '../../../../../../../lib/aws/client-factory';
import { CHOICE_PAGE_SIZE, choiceKey, described, HELD, pageOf, senderOf, unavailable } from './shared';

// The clusters a stream reads from or copies into: MSK's with their topics, and Redshift's.

export const LIST_CLUSTERS_V2 = 'ListClustersV2';
export const LIST_TOPICS = 'ListTopics';
export const DESCRIBE_CLUSTERS = 'DescribeClusters';

const sendKafka = senderOf((endpoint) => createAwsClient(KafkaClient, { endpoint }));
const sendRedshift = senderOf((endpoint) => createAwsClient(RedshiftClient, { endpoint }));

export interface MskClusterChoice {
  arn: string;
  name: string;
  state?: string;
  /** `PROVISIONED` or `SERVERLESS`; the emulator refuses to list the topics of a serverless cluster. */
  type?: string;
}

export interface TopicChoice {
  name: string;
  arn?: string;
  partitions?: number;
}

export async function listClustersV2(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<MskClusterChoice>> {
  const output = await sendKafka(
    endpoint,
    LIST_CLUSTERS_V2,
    (client, abortSignal) =>
      client.send(
        new ListClustersV2Command({ MaxResults: pageSize, ...(token === undefined ? {} : { NextToken: token }) }),
        { abortSignal },
      ),
    signal,
  );
  return pageOf(
    (output.ClusterInfoList ?? []).flatMap(({ ClusterArn, ClusterName, State, ClusterType }) => {
      const arn = text(ClusterArn);
      return arn === undefined
        ? []
        : [
            withValues<MskClusterChoice>(
              { arn, name: text(ClusterName) ?? arn },
              { state: text(State), type: text(ClusterType) },
            ),
          ];
    }),
    output.NextToken,
  );
}

export async function listTopics(
  endpoint: string,
  clusterArn: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<TopicChoice>> {
  const output = await sendKafka(
    endpoint,
    LIST_TOPICS,
    (client, abortSignal) =>
      client.send(
        new ListTopicsCommand({
          ClusterArn: clusterArn,
          MaxResults: pageSize,
          ...(token === undefined ? {} : { NextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return pageOf(
    (output.Topics ?? []).flatMap(({ TopicName, TopicArn, PartitionCount }) => {
      const name = text(TopicName);
      return name === undefined
        ? []
        : [withValues<TopicChoice>({ name }, { arn: text(TopicArn), partitions: PartitionCount })];
    }),
    output.NextToken,
  );
}

/** The MSK clusters, by ARN. */
export function mskClusterChoices(endpoint: string | undefined): ChoiceSource<MskClusterChoice> {
  return {
    ...HELD,
    key: choiceKey('msk-clusters'),
    endpoint,
    operation: LIST_CLUSTERS_V2,
    read: (at, _text, token, signal) => listClustersV2(at, token, signal),
    optionOf: ({ arn, name, state, type }) => ({ value: arn, label: name, ...described(arn, state, type) }),
  };
}

/** The topics of one cluster, by name. Nothing is read before the cluster is chosen. */
export function topicChoices(endpoint: string | undefined, clusterArn: string | undefined): ChoiceSource<TopicChoice> {
  const cluster = text(clusterArn);
  return {
    ...HELD,
    key: choiceKey('msk-topics', cluster),
    endpoint,
    operation: LIST_TOPICS,
    ready: cluster !== undefined,
    read: async (at, _text, token, signal) =>
      cluster === undefined ? { items: [] } : listTopics(at, cluster, token, signal),
    optionOf: ({ name, arn, partitions }) => ({
      value: name,
      label: name,
      ...described(
        arn,
        partitions === undefined ? undefined : `${String(partitions)} ${partitions === 1 ? 'partition' : 'partitions'}`,
      ),
    }),
  };
}

export interface RedshiftClusterChoice {
  identifier: string;
  status?: string;
  database?: string;
  /** What a stream takes. Absent while the emulator has not returned the whole address. */
  jdbcUrl?: string;
}

/** Redshift returns no JDBC address, so it is put together, from a complete answer only. Studio never connects to it. */
export function redshiftJdbcUrl(address: Endpoint | undefined, database: string | undefined): string | undefined {
  const host = text(address?.Address);
  const name = text(database);
  return host === undefined || !address?.Port || name === undefined
    ? undefined
    : `jdbc:redshift://${host}:${String(address.Port)}/${name}`;
}

/** One page of the Redshift clusters. The emulator refuses a page of fewer than 20. */
export async function describeClusters(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<RedshiftClusterChoice>> {
  const output = await sendRedshift(
    endpoint,
    DESCRIBE_CLUSTERS,
    (client, abortSignal) =>
      client.send(
        new DescribeClustersCommand({ MaxRecords: pageSize, ...(token === undefined ? {} : { Marker: token }) }),
        { abortSignal },
      ),
    signal,
  );
  return pageOf(
    (output.Clusters ?? []).flatMap((cluster) => {
      const identifier = text(cluster.ClusterIdentifier);
      return identifier === undefined
        ? []
        : [
            withValues<RedshiftClusterChoice>(
              { identifier },
              {
                status: text(cluster.ClusterStatus),
                database: text(cluster.DBName),
                jdbcUrl: redshiftJdbcUrl(cluster.Endpoint, cluster.DBName),
              },
            ),
          ];
    }),
    output.Marker,
  );
}

/**
 * The Redshift clusters. The option's value is the cluster's identifier and the form sends the row's `jdbcUrl`: the
 * emulator gives several clusters one address, and a list needs a value of its own for each.
 */
export function redshiftClusterChoices(endpoint: string | undefined): ChoiceSource<RedshiftClusterChoice> {
  return {
    ...HELD,
    key: choiceKey('redshift-clusters'),
    endpoint,
    operation: DESCRIBE_CLUSTERS,
    read: (at, _text, token, signal) => describeClusters(at, token, signal),
    optionOf: ({ identifier, status, database, jdbcUrl }) => ({
      value: identifier,
      label: identifier,
      ...described(jdbcUrl, status, database),
      ...(jdbcUrl === undefined
        ? unavailable('The emulator has not returned the address, port and database of this cluster.')
        : {}),
    }),
  };
}
