import type { EntryGroup } from '../../entries';

export const FIREHOSE_PATH = '/aws/firehose';
export const STREAMS_PATH = `${FIREHOSE_PATH}/delivery-streams`;
export const STREAMS_TITLE = 'Delivery streams';

export const INTRODUCTION = 'Create delivery streams, inspect their destinations and send test records.';

export const ENTRIES: readonly EntryGroup[] = [
  { entries: [{ label: STREAMS_TITLE, path: STREAMS_PATH, listedBy: 'ListDeliveryStreams' }] },
];
