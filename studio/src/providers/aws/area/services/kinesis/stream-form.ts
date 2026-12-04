import type { CreateStreamCommandInput, StreamMode } from '@aws-sdk/client-kinesis';

import { MAX_TAGS, TAG_LIMIT_MESSAGE, tagsToRecord } from '../../components/tags';
import { checkTagRows, type TagRow } from '../../lib/tag-rows';
import { isStreamName } from './paths';

export const STREAM_NAME_RULE = '1 to 128 characters. Letters, digits and _ . - only.';
export const SHARD_COUNT_RULE = 'A whole number, 1 or more.';
export const RECORD_SIZE_RULE = "1024 to 10240 KiB. Leave empty for the emulator's default.";

export interface StreamForm {
  name: string;
  mode: StreamMode;
  shardCount: string;
  recordSize: string;
  tags: readonly TagRow[];
}

export const INITIAL_STREAM_FORM: StreamForm = {
  name: '',
  mode: 'PROVISIONED',
  shardCount: '1',
  recordSize: '',
  tags: [],
};

type StreamField = 'name' | 'shardCount' | 'recordSize';
type InvalidField = { field: StreamField } | { field: 'tagKey' | 'tagValue'; index: number };

function wholeNumber(value: string): number {
  return /^[0-9]+$/.test(value) ? Number(value) : NaN;
}

function firstInvalidField(
  errors: Record<StreamField, string | undefined>,
  tags: ReturnType<typeof checkTagRows>,
  overTagLimit: boolean,
): InvalidField | undefined {
  for (const field of ['name', 'shardCount', 'recordSize'] as const) {
    if (errors[field] !== undefined) return { field };
  }
  const index = tags.firstInvalid;
  if (index !== undefined && (!overTagLimit || index < MAX_TAGS)) {
    return { field: tags.errors[index] !== undefined ? 'tagKey' : 'tagValue', index };
  }
  if (overTagLimit) return { field: 'tagKey', index: MAX_TAGS };
  return undefined;
}

export function checkStreamForm(form: StreamForm) {
  const shardCount = wholeNumber(form.shardCount);
  const recordSize = wholeNumber(form.recordSize);
  const errors = {
    name: form.name === '' ? 'Enter a name.' : isStreamName(form.name) ? undefined : STREAM_NAME_RULE,
    shardCount:
      form.mode === 'PROVISIONED' && (!Number.isSafeInteger(shardCount) || shardCount < 1)
        ? SHARD_COUNT_RULE
        : undefined,
    recordSize:
      form.recordSize !== '' && !(recordSize >= 1024 && recordSize <= 10240)
        ? 'A whole number from 1024 to 10240 KiB.'
        : undefined,
  };
  const tags = checkTagRows(form.tags, undefined, { awsPrefix: true, blankRows: true, lengths: true });
  const overTagLimit = form.tags.length > MAX_TAGS;
  return {
    errors,
    tags,
    tagLimit: overTagLimit ? TAG_LIMIT_MESSAGE : undefined,
    firstInvalid: firstInvalidField(errors, tags, overTagLimit),
  };
}

export function createStreamInput(form: StreamForm): CreateStreamCommandInput {
  return {
    StreamName: form.name,
    StreamModeDetails: { StreamMode: form.mode },
    ...(form.mode === 'PROVISIONED' && { ShardCount: Number(form.shardCount) }),
    ...(form.recordSize !== '' && { MaxRecordSizeInKiB: Number(form.recordSize) }),
    ...(form.tags.length > 0 && { Tags: tagsToRecord(form.tags) }),
  };
}

export function streamFormChanged(form: StreamForm): boolean {
  return (
    form.name !== INITIAL_STREAM_FORM.name ||
    form.mode !== INITIAL_STREAM_FORM.mode ||
    form.shardCount !== INITIAL_STREAM_FORM.shardCount ||
    form.recordSize !== INITIAL_STREAM_FORM.recordSize ||
    form.tags.length !== 0
  );
}
