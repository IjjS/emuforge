import type { EntryGroup } from '../../entries';
import { KINESIS_PATH, STREAMS_PATH } from './paths';

export const INTRODUCTION = 'Streams of records that producers put and consumers read in order.';

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: 'Streams', path: STREAMS_PATH, listedBy: 'ListStreams' },
      {
        label: 'Stream consumers',
        path: `${KINESIS_PATH}/stream-consumers`,
        listedBy: 'ListStreamConsumers',
        listedInside: STREAMS_PATH,
        shownIn: { entry: STREAMS_PATH, place: "a stream's Consumers section" },
      },
    ],
  },
];
