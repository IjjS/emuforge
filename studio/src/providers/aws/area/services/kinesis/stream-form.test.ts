import { expect, it } from 'vitest';

import {
  checkStreamForm,
  createStreamInput,
  INITIAL_STREAM_FORM,
  SHARD_COUNT_RULE,
  STREAM_NAME_RULE,
  streamFormChanged,
  type StreamForm,
} from './stream-form';

function form(overrides: Partial<StreamForm> = {}): StreamForm {
  return { ...INITIAL_STREAM_FORM, ...overrides };
}

it('starts with an empty name and record size, one provisioned shard and no tags', () => {
  expect(INITIAL_STREAM_FORM).toStrictEqual({
    name: '',
    mode: 'PROVISIONED',
    shardCount: '1',
    recordSize: '',
    tags: [],
  });
});

it.each([
  ['', 'Enter a name.'],
  ['a'.repeat(129), STREAM_NAME_RULE],
  ['a b', STREAM_NAME_RULE],
  ['a/b', STREAM_NAME_RULE],
  ['é', STREAM_NAME_RULE],
  ['a', undefined],
  ['..', undefined],
  ['create', undefined],
  ['a'.repeat(128), undefined],
])('validates stream name %s', (name, error) => {
  expect(checkStreamForm(form({ name })).errors.name).toBe(error);
});

it.each(['', '0', '-1', '1.5', 'abc', '1', '200'])('validates shard count %j only for Provisioned', (shardCount) => {
  expect(checkStreamForm(form({ shardCount })).errors.shardCount).toBe(
    shardCount === '1' || shardCount === '200' ? undefined : SHARD_COUNT_RULE,
  );
  expect(checkStreamForm(form({ shardCount, mode: 'ON_DEMAND' })).errors.shardCount).toBeUndefined();
});

it.each([
  ['', true],
  ['1024', true],
  ['10240', true],
  ['1023', false],
  ['10241', false],
  ['2048.5', false],
  ['abc', false],
])('validates the optional record size %j', (recordSize, valid) => {
  expect(checkStreamForm(form({ recordSize })).errors.recordSize === undefined).toBe(valid);
});

it('validates tag keys and values at their rows', () => {
  const tags = [
    { key: '', value: '' },
    { key: 'a'.repeat(129), value: '' },
    { key: 'aws:owner', value: '' },
    { key: 'team', value: 'v'.repeat(256) },
    { key: 'team', value: '' },
    { key: 'a'.repeat(128), value: 'v'.repeat(257) },
  ];
  const check = checkStreamForm(form({ name: 'orders', tags }));
  expect(check.tags.errors).toEqual([
    'Enter a key.',
    'A key can have up to 128 characters.',
    'A key cannot begin with “aws:”.',
    undefined,
    'This key is already used.',
    undefined,
  ]);
  expect(check.tags.valueErrors.slice(0, 5)).toEqual(Array(5).fill(undefined));
  expect(check.tags.valueErrors[5]).toBe('A value can have up to 256 characters.');
  expect(check.tags.tags).toEqual([tags[3]]);
});

it('allows 50 tags and marks the first extra row at 51', () => {
  const tags = Array.from({ length: 51 }, (_, index) => ({ key: String(index), value: '' }));
  expect(checkStreamForm(form({ name: 'orders', tags: tags.slice(0, 50) })).tagLimit).toBeUndefined();
  expect(checkStreamForm(form({ name: 'orders', tags }))).toMatchObject({
    tagLimit: 'You can add up to 50 tags.',
    firstInvalid: { field: 'tagKey', index: 50 },
  });
});

it('finds the first error in form order, including which tag control to focus', () => {
  const values = form({ shardCount: '0', recordSize: '1', tags: [{ key: '', value: 'v'.repeat(257) }] });
  expect(checkStreamForm(values).firstInvalid).toEqual({ field: 'name' });
  values.name = 'orders';
  expect(checkStreamForm(values).firstInvalid).toEqual({ field: 'shardCount' });
  values.shardCount = '1';
  expect(checkStreamForm(values).firstInvalid).toEqual({ field: 'recordSize' });
  values.recordSize = '';
  expect(checkStreamForm(values).firstInvalid).toEqual({ field: 'tagKey', index: 0 });
  values.tags = [{ key: 'team', value: 'v'.repeat(257) }];
  expect(checkStreamForm(values).firstInvalid).toEqual({ field: 'tagValue', index: 0 });
  values.tags = [{ key: 'team', value: '' }];
  expect(checkStreamForm(values).firstInvalid).toBeUndefined();
});

it('sends a provisioned count and omits absent optional members', () => {
  expect(createStreamInput(form({ name: 'orders', shardCount: '2' }))).toStrictEqual({
    StreamName: 'orders',
    StreamModeDetails: { StreamMode: 'PROVISIONED' },
    ShardCount: 2,
  });
});

it('omits the shard count for On-demand even when it is still filled in', () => {
  expect(createStreamInput(form({ name: 'orders', mode: 'ON_DEMAND', shardCount: '7' }))).toStrictEqual({
    StreamName: 'orders',
    StreamModeDetails: { StreamMode: 'ON_DEMAND' },
  });
});

it('includes record size and tags, keeping an empty tag value', () => {
  const tags = [
    { key: 'team', value: 'core' },
    { key: 'empty', value: '' },
  ];
  expect(createStreamInput(form({ name: 'orders', recordSize: '2048', tags }))).toStrictEqual({
    StreamName: 'orders',
    StreamModeDetails: { StreamMode: 'PROVISIONED' },
    ShardCount: 1,
    MaxRecordSizeInKiB: 2048,
    Tags: { team: 'core', empty: '' },
  });
});

it.each<Partial<StreamForm>>([
  { name: 'orders' },
  { mode: 'ON_DEMAND' },
  { shardCount: '2' },
  { recordSize: '2048' },
  { tags: [{ key: '', value: '' }] },
])('tracks a change of %j and restoration to its opening value', (patch) => {
  const changed = form(patch);
  expect(streamFormChanged(changed)).toBe(true);
  expect(streamFormChanged({ ...changed, ...INITIAL_STREAM_FORM })).toBe(false);
});
