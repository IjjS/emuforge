const MAX_HASH_KEY = '340282366920938463463374607431768211455';
export const PARTITION_KEY_RULE = '1 to 256 characters.';
export const HASH_KEY_RULE = `Enter 0 or a whole number up to ${MAX_HASH_KEY} without leading zeros.`;
export const SEQUENCE_RULE = 'Enter 1 to 129 digits without leading zeros.';
export const MAX_BATCH_RECORDS = 500;

export interface RecordInput {
  partitionKey: string;
  data: string;
  explicitHashKey: string;
}

export type RecordErrors = Partial<Record<'partitionKey' | 'explicitHashKey', string>>;

export const EMPTY_RECORD: RecordInput = { partitionKey: '', data: '', explicitHashKey: '' };

const DECIMAL = /^(?:0|[1-9][0-9]*)$/;

export function isSequenceNumber(value: string): boolean {
  return value.length <= 129 && DECIMAL.test(value);
}

export function recordErrors({ partitionKey, explicitHashKey }: RecordInput): RecordErrors {
  const errors: RecordErrors = {};
  const length = Array.from(partitionKey).length;
  if (length < 1 || length > 256) errors.partitionKey = PARTITION_KEY_RULE;
  if (
    explicitHashKey !== '' &&
    (!DECIMAL.test(explicitHashKey) ||
      explicitHashKey.length > MAX_HASH_KEY.length ||
      (explicitHashKey.length === MAX_HASH_KEY.length && explicitHashKey > MAX_HASH_KEY))
  ) {
    errors.explicitHashKey = HASH_KEY_RULE;
  }
  return errors;
}

export function recordInputFields(partitionKey: string, data: string, explicitHashKey = '') {
  return {
    PartitionKey: partitionKey,
    Data: new TextEncoder().encode(data),
    ...(explicitHashKey === '' ? {} : { ExplicitHashKey: explicitHashKey }),
  };
}
