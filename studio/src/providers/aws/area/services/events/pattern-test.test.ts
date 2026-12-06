import { expect, it } from 'vitest';

import { checkTesterTexts, sampleEvent } from './pattern-test';

const arn = 'arn:aws:events:eu-west-1:111122223333:rule/b/r';
const now = new Date('2026-01-02T07:30:54.999+02:00');
const id = 'sample-id';
const validEvent = sampleEvent('{}', arn, now, id);

function sample(pattern: string, ruleArn: string | undefined = arn): unknown {
  return JSON.parse(sampleEvent(pattern, ruleArn, now, id)) as unknown;
}

it('builds the sample from the pattern, ARN, caller time and caller ID', () => {
  expect(sample('{"source": ["shop"], "detail-type": ["order"]}')).toStrictEqual({
    version: '0',
    id,
    'detail-type': 'order',
    source: 'shop',
    account: '111122223333',
    time: '2026-01-02T05:30:54Z',
    region: 'eu-west-1',
    resources: [],
    detail: {},
  });
});

it.each([
  '{"source":"shop","detail-type":"order"}',
  '{"source":[7,"shop"],"detail-type":[{},"order"]}',
  '{"source":[],"detail-type":[]}',
  '{}',
  '',
  'invalid',
])('uses the example source and detail type for %j', (pattern) => {
  expect(sample(pattern)).toMatchObject({ source: 'example.source', 'detail-type': 'Example event' });
});

it.each([
  undefined,
  'not-an-arn',
  'arn:aws:events:eu-west-1:111122223333:event-bus/b',
  'arn:aws:events:eu-west-1:111122223333:rule/',
])('leaves account and region empty for %j', (ruleArn) => {
  expect(JSON.parse(sampleEvent('{}', ruleArn, now, id)) as unknown).toMatchObject({ account: '', region: '' });
});

it.each(['invalid', '[]', 'null'])('rejects %j as either text', (text) => {
  expect(checkTesterTexts(text, text)).toStrictEqual({
    pattern: 'Enter the pattern as a JSON object.',
    event: 'Enter the event as a JSON object.',
  });
});

it('names missing members in event order and allows a long JSON pattern', () => {
  expect(checkTesterTexts('{}', '{"region":"","id":"","source":"","detail-type":""}')).toStrictEqual({
    event: 'The event needs account, time.',
  });
  expect(checkTesterTexts('{}', '{}')).toStrictEqual({
    event: 'The event needs id, account, source, time, region, detail-type.',
  });
  const pattern = JSON.stringify({ key: 'x'.repeat(2990) });
  expect(pattern).toHaveLength(3000);
  expect(checkTesterTexts(pattern, validEvent)).toStrictEqual({});
});
