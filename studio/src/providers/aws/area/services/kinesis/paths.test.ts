import { expect, it } from 'vitest';

import {
  consumerAddress,
  consumerPath,
  isConsumerName,
  isStreamName,
  registerConsumerPath,
  streamName,
  streamPath,
} from './paths';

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

it.each(['..', '.', 'app-1_consumer'])('round-trips the consumer name %s as a query value', (name) => {
  const path = consumerPath('orders', name);
  expect(path).toBe(`/aws/kinesis/streams/stream/consumer?stream=orders&name=${name}`);
  expect(consumerAddress(new URLSearchParams(path.split('?')[1]))).toStrictEqual({ stream: 'orders', name });
});

it('addresses the register page by stream', () => {
  expect(registerConsumerPath('orders')).toBe('/aws/kinesis/streams/stream/register-consumer?stream=orders');
});

it.each(['a', 'A-b_c.9', 'A1_.-'.repeat(25) + 'z0_'])('accepts %j as a consumer name', (name) => {
  expect(isConsumerName(name)).toBe(true);
});

it.each(['', 'a'.repeat(129), 'a b', 'a/b', 'a:b', 'a@b', 'é'])('refuses %j as a consumer name', (name) => {
  expect(isConsumerName(name)).toBe(false);
});
