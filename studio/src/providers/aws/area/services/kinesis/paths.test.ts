import { expect, it } from 'vitest';

import { isStreamName, streamName, streamPath } from './paths';

it.each(['a.b_c-1', '..', 'create'])('round-trips the stream name %s as a query value', (name) => {
  const path = streamPath(name);
  expect(path).toBe(`/aws/kinesis/streams/stream?name=${name}`);
  expect(streamName(new URLSearchParams(path.split('?')[1]))).toBe(name);
});

it('returns an empty name if the query does not name a stream', () => {
  expect(streamName(new URLSearchParams('other=name'))).toBe('');
});

it.each(['a', '.', '..', 'create', 'stream', 'A-b_c.9', 'a'.repeat(128)])('accepts %j as a name', (name) => {
  expect(isStreamName(name)).toBe(true);
});

it.each(['', 'a'.repeat(129), 'a b', 'a/b', 'a:b', 'a+b', 'a%b', '\t', 'é', '한글'])('refuses %j as a name', (name) => {
  expect(isStreamName(name)).toBe(false);
});
