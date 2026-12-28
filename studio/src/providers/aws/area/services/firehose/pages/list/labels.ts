import type { DeliveryStreamType } from '@aws-sdk/client-firehose';

import type { DestinationKind } from '../../requests/readings';

const SOURCE_LABELS: Readonly<Record<DeliveryStreamType, string>> = {
  DirectPut: 'Direct PUT',
  KinesisStreamAsSource: 'Kinesis data stream',
  MSKAsSource: 'MSK topic',
  DatabaseAsSource: 'Database',
};

const DESTINATION_LABELS: Readonly<Record<DestinationKind, string>> = {
  S3: 'Amazon S3',
  Redshift: 'Amazon Redshift',
  Elasticsearch: 'Elasticsearch',
  OpenSearch: 'OpenSearch Service',
  OpenSearchServerless: 'OpenSearch Serverless',
  Splunk: 'Splunk',
  HttpEndpoint: 'HTTP endpoint',
  Snowflake: 'Snowflake',
  Iceberg: 'Apache Iceberg',
};

/** A source type in words, or as returned when Studio does not know it. */
export function sourceLabel(type: string): string {
  return Object.hasOwn(SOURCE_LABELS, type) ? SOURCE_LABELS[type as DeliveryStreamType] : type;
}

export function destinationLabel(kind: DestinationKind | undefined): string {
  return kind === undefined ? 'Unknown destination' : DESTINATION_LABELS[kind];
}
