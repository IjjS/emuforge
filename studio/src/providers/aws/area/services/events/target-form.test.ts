import type { Target } from '@aws-sdk/client-eventbridge';
import { expect, it } from 'vitest';

import {
  buildTarget,
  chooseTargetKind,
  chooseTargetResource,
  editTargetInput,
  emptyTarget,
  isFifoTargetArn,
  setTargetQueueArn,
  targetDraftDiffers,
  targetDraftFrom,
  validatePathRows,
  validateTarget,
  validateTargetEdit,
  type TargetDraft,
  type TargetField,
} from './target-form';

const queue = { value: 'https://127.0.0.1/1/events.fifo', label: 'events.fifo', description: 'Queue URL' };
const standard = { value: 'https://127.0.0.1/1/events', label: 'events', description: 'Queue URL' };
const topic = { value: 'arn:topic', label: 'Topic', description: 'arn:topic' };
const topicDraft = { ...emptyTarget(), kind: 'sns', resource: topic, id: 'delivery_1' } as const;
const draft = chooseTargetResource(chooseTargetKind({ ...emptyTarget(), id: 'delivery_1' }, 'sqs'), queue);

it.each(['', 'a'.repeat(65), 'has space', 'ends\n'])('rejects an invalid target ID %j', (id) => {
  expect(validateTarget({ ...topicDraft, id }).id).toBeDefined();
});

it('rejects duplicate row IDs and IDs already held by the rule', () => {
  expect(validateTarget(topicDraft, { duplicate: true }).id).toBe('Use each target ID only once.');
  expect(validateTarget(topicDraft, { existingIds: ['delivery_1'] }).id).toBe(
    'The rule already holds a target with this ID.',
  );
});

it('needs a resource and waits for the chosen queue ARN', () => {
  expect(validateTarget({ ...draft, resource: undefined }).resource).toBe('Choose a target resource.');
  expect(validateTarget(draft).resource).toBe('The queue ARN must be read before saving.');
  expect(buildTarget(draft)).toBeUndefined();
});

it('accepts only the selected queue ARN and clears it when the queue or kind changes', () => {
  const withGroup = { ...draft, messageGroupId: 'orders' };
  expect(setTargetQueueArn(withGroup, standard.value, 'wrong')).toBe(withGroup);
  const ready = setTargetQueueArn(withGroup, queue.value, 'arn:queue');
  expect(validateTarget(ready)).toEqual({});
  expect(buildTarget(ready)?.Arn).toBe('arn:queue');
  expect(chooseTargetResource(ready, standard).queueArn).toBeUndefined();
  expect(chooseTargetKind(ready, 'sns')).toMatchObject({ resource: undefined, queueArn: undefined });
});

it('requires a message group ID only for a FIFO queue', () => {
  expect(validateTarget(setTargetQueueArn(draft, queue.value, 'arn:fifo')).messageGroupId).toBeDefined();
  expect(validateTarget(chooseTargetResource(draft, standard)).messageGroupId).toBeUndefined();
});

it('requires JSON for constant input and a path for partial input', () => {
  expect(validateTarget({ ...topicDraft, inputKind: 'constant', input: '{bad' }).input).toBe('Enter valid JSON.');
  expect(validateTarget({ ...topicDraft, inputKind: 'path', path: '' }).path).toBe('Enter a JSON path.');
});

it('builds only the parameters for the selected resource and input mode', () => {
  const fifo = setTargetQueueArn({ ...draft, messageGroupId: 'orders' }, queue.value, 'arn:fifo');
  expect(buildTarget(fifo)).toEqual({ Id: 'delivery_1', Arn: 'arn:fifo', SqsParameters: { MessageGroupId: 'orders' } });
  const regular = setTargetQueueArn(chooseTargetResource(fifo, standard), standard.value, 'arn:standard');
  expect(
    buildTarget({ ...regular, messageGroupId: 'unused', inputKind: 'constant', input: ' {"a": 1} ', path: '$.a' }),
  ).toEqual({ Id: 'delivery_1', Arn: 'arn:standard', Input: ' {"a": 1} ' });
  expect(buildTarget({ ...topicDraft, inputKind: 'path', path: '$.detail', input: '{}' })).toEqual({
    Id: 'delivery_1',
    Arn: 'arn:topic',
    InputPath: '$.detail',
  });
});

it('builds a new queue target with exactly the existing members by default', () => {
  const selected = chooseTargetResource(chooseTargetKind({ ...emptyTarget(), id: 'delivery' }, 'sqs'), standard);
  expect(buildTarget(setTargetQueueArn(selected, standard.value, 'arn:standard'))).toStrictEqual({
    Id: 'delivery',
    Arn: 'arn:standard',
  });
});

const pathRow = (key: number, name: string, path: string) => ({ key, name, path });
const transformed = { ...topicDraft, inputKind: 'transformed', template: '{"n":<n>}' } as const;

it.each([0, 8192, 8193])('checks a transformed template of %i code points', (size) => {
  expect(validateTarget({ ...transformed, template: '📦'.repeat(size) }).template).toBe(
    size === 8192 ? undefined : 'Enter a template of 1 to 8192 characters.',
  );
});

it('checks empty and repeated names and paths starting with $', () => {
  expect(
    validatePathRows({
      ...transformed,
      paths: [pathRow(0, '', 'detail.n'), pathRow(1, 'n', '$'), pathRow(2, 'n', '$.a b'), pathRow(3, 'other', '$.a b')],
    }),
  ).toEqual([
    { name: 'Enter a name.', path: 'Enter a path that starts with $.' },
    {},
    { name: 'This name is already used by another row.' },
    {},
  ]);
  expect(
    validateTarget({
      ...transformed,
      paths: Array.from({ length: 101 }, (_, key) => pathRow(key, String(key), '$')),
    }),
  ).toEqual({ paths: 'Up to 100. A path starts with $.' });
});

it('checks a read row only after either value changes and checks newly added rows on edit', () => {
  const read = {
    Id: 'delivery',
    Arn: 'arn:target',
    InputTransformer: {
      InputPathsMap: { '': '$' },
      InputTemplate: '{}',
    },
  };
  const draft = targetDraftFrom(read);
  expect(validateTargetEdit(draft, read)).toEqual({});
  const withRow = (name: string, path: string) => ({
    ...draft,
    paths: [{ ...pathRow(0, name, path), start: { name: '', path: '$' } }],
  });
  expect(validatePathRows(withRow('', '$.n'))).toEqual([{ name: 'Enter a name.' }]);
  expect(validatePathRows(withRow('n', '$'))).toEqual([{}]);
  expect(
    validateTargetEdit(
      {
        ...draft,
        paths: [...draft.paths, pathRow(1, 'n', 'detail.n')],
      },
      read,
    ),
  ).toEqual({ paths: 'Enter a path that starts with $.' });
});

it('limits constant and partial input by code points', () => {
  expect(validateTarget({ ...topicDraft, inputKind: 'constant', input: JSON.stringify('📦'.repeat(8191)) }).input).toBe(
    'Enter at most 8192 characters.',
  );
  expect(validateTarget({ ...topicDraft, inputKind: 'path', path: '$' + '📦'.repeat(256) }).path).toBe(
    'Enter at most 256 characters.',
  );
});

it.each(['-1', '186', '1.5', 'a', '0', '185', ''])('checks retry attempts %j', (retryAttempts) => {
  expect(validateTarget({ ...topicDraft, retryAttempts }).retryAttempts).toBe(
    ['0', '185', ''].includes(retryAttempts) ? undefined : 'Enter a whole number from 0 to 185.',
  );
});

it.each(['59', '86401', '60', '86400', ''])('checks event age %j', (eventAge) => {
  expect(validateTarget({ ...topicDraft, eventAge }).eventAge).toBe(
    ['59', '86401'].includes(eventAge) ? 'Enter a whole number from 60 to 86400.' : undefined,
  );
});

it('reports the invalid fields in focus order', () => {
  const fields: TargetField[] = ['id', 'kind', 'paths', 'template', 'retryAttempts', 'eventAge'];
  expect(
    Object.keys(
      validateTarget({
        ...emptyTarget(),
        inputKind: 'transformed',
        paths: [pathRow(0, '', '$')],
        retryAttempts: 'a',
        eventAge: '5',
      }),
    ),
  ).toEqual(fields);
});

const fifoArn = 'arn:aws:sqs:us-east-1:123456789012:orders.fifo';
const queueArn = 'arn:aws:sqs:us-east-1:123456789012:orders';
const roleArn = 'arn:aws:iam::123456789012:role/deliver';

it('uses held SQS parameters or the FIFO queue ARN to offer the edit message group', () => {
  expect(isFifoTargetArn({ Id: 'delivery', Arn: queueArn, SqsParameters: {} })).toBe(true);
  expect(isFifoTargetArn({ Id: 'delivery', Arn: fifoArn })).toBe(true);
  for (const Arn of [
    queueArn,
    'arn:aws:sns:us-east-1:123456789012:topic.fifo',
    'arn:aws:logs:us-east-1:123456789012:log-group:orders',
  ]) {
    expect(isFifoTargetArn({ Id: 'delivery', Arn })).toBe(false);
  }
  const fifo = { Id: 'delivery', Arn: fifoArn, SqsParameters: { MessageGroupId: 'orders' } };
  expect(validateTargetEdit({ ...targetDraftFrom(fifo), messageGroupId: '' }, fifo)).toEqual({
    messageGroupId: 'Enter a message group ID.',
  });
  const read = { Id: 'delivery', Arn: queueArn };
  expect(validateTargetEdit(targetDraftFrom(read), read)).toEqual({});
});

it('builds transformed input in row order with only the filled delivery members', () => {
  const draft = {
    ...transformed,
    paths: [pathRow(0, 'z', '$.z'), pathRow(1, 'a', '$.a')],
    deadLetter: { arn: queueArn, label: 'orders' },
    eventAge: '60',
    role: { arn: roleArn, name: 'deliver' },
  };
  const result = buildTarget(draft);
  expect(result).toEqual({
    Id: 'delivery_1',
    Arn: topic.value,
    InputTransformer: { InputPathsMap: { z: '$.z', a: '$.a' }, InputTemplate: transformed.template },
    DeadLetterConfig: { Arn: queueArn },
    RetryPolicy: { MaximumEventAgeInSeconds: 60 },
    RoleArn: roleArn,
  });
  expect(Object.keys(result?.InputTransformer?.InputPathsMap ?? {})).toEqual(['z', 'a']);
  const noPathsOrRetry = buildTarget({ ...draft, paths: [], eventAge: '' });
  expect(noPathsOrRetry?.InputTransformer).toStrictEqual({ InputTemplate: transformed.template });
  expect(noPathsOrRetry).not.toHaveProperty('RetryPolicy');
});

it.each([
  [{ Input: '{}' }, 'constant', 'input', '{}'],
  [{ InputPath: '$.n' }, 'path', 'path', '$.n'],
  [{}, 'matched', 'input', ''],
] as const)('starts from the held input %j', (settings, inputKind, field, value) => {
  expect(targetDraftFrom({ Id: 'delivery', Arn: queueArn, ...settings })).toMatchObject({ inputKind, [field]: value });
});

const read: Target = {
  Id: 'delivery',
  Arn: fifoArn,
  InputTransformer: { InputPathsMap: { '': '$', n: '$.detail.n' }, InputTemplate: transformed.template },
  DeadLetterConfig: { Arn: queueArn },
  RetryPolicy: { MaximumEventAgeInSeconds: 60, MaximumRetryAttempts: 0 },
  RoleArn: roleArn,
  SqsParameters: { MessageGroupId: 'orders' },
  KinesisParameters: { PartitionKeyPath: '$.id' },
};

it('starts from the read transform and settings, preserving the order and values of its rows', () => {
  expect(targetDraftFrom(read)).toMatchObject({
    inputKind: 'transformed',
    paths: [
      { name: '', path: '$', start: { name: '', path: '$' } },
      { name: 'n', path: '$.detail.n', start: { name: 'n', path: '$.detail.n' } },
    ],
    template: transformed.template,
    deadLetter: { arn: queueArn, label: 'orders' },
    retryAttempts: '0',
    eventAge: '60',
    role: { arn: roleArn },
    messageGroupId: 'orders',
  });
});

it('preserves the full read, including an empty retry policy and parameters not offered', () => {
  const target = { ...read, RetryPolicy: {} };
  expect(editTargetInput(targetDraftFrom(target), target)).toStrictEqual(target);
});

it('replaces input and group and omits cleared settings in the whole-target request', () => {
  const draft = {
    ...targetDraftFrom(read),
    inputKind: 'constant',
    input: '{}',
    deadLetter: undefined,
    role: undefined,
    retryAttempts: '',
    eventAge: '',
    messageGroupId: 'next',
  } as const;
  expect(editTargetInput(draft, read)).toStrictEqual({
    Id: read.Id,
    Arn: read.Arn,
    Input: '{}',
    SqsParameters: { MessageGroupId: 'next' },
    KinesisParameters: read.KinesisParameters,
  });
});

it('compares edits by value, including each setting and row, and detects restoration', () => {
  const start = targetDraftFrom(read);
  expect(targetDraftDiffers(start, start)).toBe(false);
  expect(targetDraftDiffers(start, targetDraftFrom(read))).toBe(false);
  const edits: Partial<TargetDraft>[] = [
    { inputKind: 'matched' },
    { template: '{}' },
    { paths: [] },
    { deadLetter: undefined },
    { retryAttempts: '1' },
    { eventAge: '' },
    { role: undefined },
    { messageGroupId: 'next' },
  ];
  for (const edit of edits) expect(targetDraftDiffers(start, { ...start, ...edit })).toBe(true);
  const changed = { ...start, eventAge: '100' };
  expect(targetDraftDiffers(start, { ...changed, eventAge: start.eventAge })).toBe(false);
});
