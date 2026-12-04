import { DescribeTableCommand, DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb';
import { KinesisClient, ListStreamsCommand } from '@aws-sdk/client-kinesis';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import { queueChoices } from '../../components/queue-topic-choices';
import type { ChoiceOption, ChoiceSource } from '../../components/use-paged-choices';
import type { EventSourceMapping } from './event-source-api';

export function tableStreamChoices(endpoint: string | undefined): ChoiceSource<ChoiceOption> {
  return {
    key: ['lambda', 'table-stream-choices'],
    endpoint,
    operation: 'ListTables',
    readAgainOnOpen: true,
    filtering: 'local',
    async read(at, _text, token, signal) {
      const client = createAwsClient(DynamoDBClient, { endpoint: at });
      const seen = new Set<string>();
      const items: ChoiceOption[] = [];
      let next = token;
      do {
        if (next !== undefined) {
          if (seen.has(next)) {
            throw new RequestError({
              kind: 'other',
              operation: 'ListTables',
              code: UNREADABLE_ANSWER,
              message: 'A page token repeated.',
            });
          }
          seen.add(next);
        }
        const page = await sendRequest(
          'ListTables',
          (abortSignal) => client.send(new ListTablesCommand({ ExclusiveStartTableName: next }), { abortSignal }),
          signal,
        );
        for (const name of page.TableNames ?? []) {
          const { Table } = await sendRequest(
            'DescribeTable',
            (abortSignal) => client.send(new DescribeTableCommand({ TableName: name }), { abortSignal }),
            signal,
          );
          if (Table?.StreamSpecification?.StreamEnabled === true && Table.LatestStreamArn) {
            items.push({ value: Table.LatestStreamArn, label: name, description: Table.LatestStreamArn });
          }
        }
        next = page.LastEvaluatedTableName;
      } while (items.length === 0 && next);
      return next ? { items, next } : { items };
    },
    optionOf: (option) => option,
  };
}

export function kinesisStreamChoices(endpoint: string | undefined): ChoiceSource<ChoiceOption> {
  return {
    key: ['lambda', 'kinesis-stream-choices'],
    endpoint,
    operation: 'ListStreams',
    readAgainOnOpen: true,
    filtering: 'local',
    async read(at, _text, token, signal) {
      const client = createAwsClient(KinesisClient, { endpoint: at });
      const page = await sendRequest(
        'ListStreams',
        (abortSignal) => client.send(new ListStreamsCommand({ NextToken: token }), { abortSignal }),
        signal,
      );
      const items = (page.StreamSummaries ?? []).flatMap(
        ({ StreamARN, StreamName, StreamStatus, StreamModeDetails }) => {
          if (!StreamARN || !StreamName) return [];
          const description = [StreamStatus, StreamModeDetails?.StreamMode].filter(Boolean).join(' · ');
          return [{ value: StreamARN, label: StreamName, ...(description ? { description } : {}) }];
        },
      );
      return page.NextToken ? { items, next: page.NextToken } : { items };
    },
    optionOf: (option) => option,
  };
}

export function functionQueueChoices(
  endpoint: string | undefined,
  mappings: readonly EventSourceMapping[],
): ChoiceSource<ChoiceOption> {
  const without = mappings.flatMap(({ sourceArn }) => (sourceArn === undefined ? [] : [sourceArn])).sort();
  const queues = queueChoices(endpoint, { kind: 'any', without });
  return {
    ...queues,
    async read(at, text, token, signal) {
      const { items, next } = await queues.read(at, text, token, signal);
      const options = items.map(queues.optionOf);
      return next === undefined ? { items: options } : { items: options, next };
    },
    optionOf: (option) => option,
  };
}
