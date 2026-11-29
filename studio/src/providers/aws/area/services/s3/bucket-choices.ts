import type { ChoiceSource } from '../../components/use-paged-choices';
import { regionText } from '../../lib/region-names';
import { LIST_BUCKETS, listBuckets, type Bucket } from './api';

// The buckets a field chooses from (issue 679, S4: the copy's destination bucket). The emulator's buckets are read a
// page at a time by `ListBuckets`' own token; a typed text is sent as its `Prefix`, and the buckets are read again on
// each opening, so a bucket made in another tab is offered. Each bucket is described by its Region, the emulator's
// `BucketRegion` with the Region's name from the area's table; a bucket the answer gave no Region for is not.

/** How many buckets one `ListBuckets` page asks for. */
export const BUCKETS_PAGE_SIZE = 100;

/** The choices of the buckets the emulator holds, as a field's source; `endpoint` is the engine's address. */
export function bucketChoices(endpoint: string | undefined): ChoiceSource<Bucket> {
  return {
    key: ['aws', 's3', 'bucket-choices'],
    endpoint,
    operation: LIST_BUCKETS,
    filtering: 'sent',
    readAgainOnOpen: true,
    read: async (at, typed, token, signal) => {
      const page = await listBuckets(
        at,
        {
          pageSize: BUCKETS_PAGE_SIZE,
          ...(typed === '' ? {} : { prefix: typed }),
          ...(token === undefined ? {} : { token }),
        },
        signal,
      );
      return page.nextToken === undefined ? { items: page.buckets } : { items: page.buckets, next: page.nextToken };
    },
    optionOf: (bucket) => ({
      value: bucket.name,
      label: bucket.name,
      ...(bucket.region === undefined ? {} : { description: regionText(bucket.region) }),
    }),
  };
}
