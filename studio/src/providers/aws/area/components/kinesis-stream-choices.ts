import { KinesisClient, ListStreamsCommand } from '@aws-sdk/client-kinesis';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';
import type { ChoiceOption, ChoiceSource } from './use-paged-choices';

/** The operation of the choices, as a failure names it. */
export const LIST_STREAMS = 'ListStreams';

const clients = new Map<string, KinesisClient>();

function kinesisClient(endpoint: string): KinesisClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(KinesisClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

/** Kinesis data streams by ARN, described by status and mode, a page at a time by the API's own token. */
export function kinesisStreamChoices(endpoint: string | undefined): ChoiceSource<ChoiceOption> {
  return {
    key: ['aws', 'area', 'kinesis-stream-choices'],
    endpoint,
    operation: LIST_STREAMS,
    readAgainOnOpen: true,
    filtering: 'local',
    async read(at, _text, token, signal) {
      const page = await sendRequest(
        LIST_STREAMS,
        (abortSignal) => kinesisClient(at).send(new ListStreamsCommand({ NextToken: token }), { abortSignal }),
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
