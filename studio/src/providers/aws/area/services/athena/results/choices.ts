import { LIST_BUCKETS, listBuckets, type Bucket } from '../../../components/bucket-list';
import { creationDateText } from '../../../components/format-date';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';

// The resources that output and logging settings name, read again on every opening, a page at a time.

const BUCKET_PAGE_SIZE = 100;

const given = (...values: readonly (string | undefined)[]) =>
  values.filter((value) => value !== undefined && value !== '') as string[];

/** The buckets by name, as `ListBuckets` gives them, a typed text narrowing those already read. */
export function bucketChoices(endpoint: string | undefined): ChoiceSource<Bucket> {
  return {
    key: ['aws', 'athena', 'choices', 'buckets'],
    endpoint,
    operation: LIST_BUCKETS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const { buckets, nextToken } = await listBuckets(
        at,
        { pageSize: BUCKET_PAGE_SIZE, ...(token !== undefined && { token }) },
        signal,
      );
      const items = buckets.filter(({ name }) => name !== '');
      return nextToken === undefined ? { items } : { items, next: nextToken };
    },
    optionOf: ({ name, arn, creationDate }) => ({
      value: name,
      label: name,
      ...(arn !== undefined && { description: arn }),
      ...(creationDate !== undefined && { tags: [`Created ${creationDateText(creationDate)}`] }),
    }),
  };
}

/** Every key by its ARN, disabled and asymmetric ones included: the emulator stores a reference to any of them. */
export function keyChoices(endpoint: string | undefined): ChoiceSource<KmsKeyChoice> {
  return {
    ...kmsKeyChoices(endpoint, { references: 'key' }),
    optionOf: ({ id, arn, aliases, state, usage, description }) => {
      const said = given(...aliases, description).join(' · ');
      return { value: arn, label: arn, ...(said !== '' && { description: said }), tags: given(id, state, usage) };
    },
  };
}
