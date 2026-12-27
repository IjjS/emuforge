import { describe, expect, it } from 'vitest';

import {
  deadLetterArnOf,
  deadLetterDescription,
  endpointName,
  queueFieldDescription,
  redrivePolicyOf,
  publishTabHref,
  settingsTabHref,
  subscribeHref,
  tabOf,
  topicHref,
  topicName,
  topicType,
} from './format';

const ARN = 'arn:aws:sns:us-east-1:000000000000:orders';

describe('format', () => {
  it("a topic's name is its ARN's text after the last colon; .fifo names are FIFO, the others Standard", () => {
    expect(topicName(ARN)).toBe('orders');
    expect(topicName('arn:aws:sns:us-east-1:000000000000:o.fifo')).toBe('o.fifo');
    expect(topicType('o.fifo')).toBe('FIFO');
    expect(topicType('orders')).toBe('Standard');
    expect(topicType('fifo')).toBe('Standard');
  });

  it("a topic's page holds its ARN percent-encoded as one segment; subscribe and publish addresses follow it", () => {
    const encoded = 'arn%3Aaws%3Asns%3Aus-east-1%3A000000000000%3Aorders';
    expect(topicHref(ARN)).toBe(`/aws/sns/topics/topic/${encoded}`);
    expect(topicHref('arn:x/y')).toBe('/aws/sns/topics/topic/arn%3Ax%2Fy');
    expect(subscribeHref(ARN)).toBe(`/aws/sns/topics/topic/${encoded}/subscribe`);
    expect(publishTabHref(ARN)).toBe(`/aws/sns/topics/topic/${encoded}?tab=publish`);
  });

  it('the query publish names "Publish"; none and any other value "Subscriptions"', () => {
    expect(tabOf('publish')).toBe('publish');
    expect(tabOf(null)).toBe('subscriptions');
    expect(tabOf(undefined)).toBe('subscriptions');
    expect(tabOf('')).toBe('subscriptions');
    expect(tabOf('Publish')).toBe('subscriptions');
    expect(tabOf('subscriptions')).toBe('subscriptions');
  });

  it('addresses Settings with the topic ARN encoded once', () => {
    expect(settingsTabHref(ARN)).toBe(
      '/aws/sns/topics/topic/arn%3Aaws%3Asns%3Aus-east-1%3A000000000000%3Aorders?tab=settings',
    );
  });

  it('selects Settings from the settings parameter', () => {
    expect(tabOf('settings')).toBe('settings');
  });

  it("an endpoint's name from a queue's or a function's ARN", () => {
    expect(endpointName('arn:aws:sqs:us-east-1:000000000000:jobs')).toBe('jobs');
    expect(endpointName('arn:aws:sqs:us-east-1:000000000000:jobs.fifo')).toBe('jobs.fifo');
    expect(endpointName('arn:aws:lambda:us-east-1:000000000000:function:printer')).toBe('printer');
    expect(endpointName('arn:aws:lambda:us-east-1:000000000000:function:printer:live')).toBe('printer');
  });

  it.each([
    'https://127.0.0.1:18443/integrations/order-events?tenant=europe&version=2',
    'https://hooks.example.com/integrations/order-events',
    'http://127.0.0.1:9/hook',
    'http://hooks.example.com/arn:aws:sqs:us-east-1:000000000000:jobs',
    'dev@example.com',
    '+15555550100',
  ])('an endpoint that is no ARN is whole: %s', (endpoint) => {
    expect(endpointName(endpoint)).toBe(endpoint);
  });

  it("an ARN of any other resource is cut to what follows its last ':'", () => {
    expect(endpointName('arn:aws:firehose:us-east-1:000000000000:deliverystream/audit')).toBe('deliverystream/audit');
    expect(endpointName('arn:aws-cn:sqs:cn-north-1:000000000000:jobs')).toBe('jobs');
  });
});

describe('the dead-letter queue of a subscription (issue 681)', () => {
  const dead = 'arn:aws:sqs:us-east-1:000000000000:dead';

  it('the target is read from a RedrivePolicy; none, an empty or unreadable policy → none', () => {
    expect(deadLetterArnOf(JSON.stringify({ deadLetterTargetArn: dead }))).toBe(dead);
    expect(deadLetterArnOf(undefined)).toBeUndefined();
    expect(deadLetterArnOf('{}')).toBeUndefined();
    expect(deadLetterArnOf('{"deadLetterTargetArn":""}')).toBeUndefined();
    expect(deadLetterArnOf('{"deadLetterTargetArn":3}')).toBeUndefined();
    expect(deadLetterArnOf('not json')).toBeUndefined();
  });

  it('the policy saved names the target alone', () => {
    expect(JSON.parse(redrivePolicyOf(dead))).toEqual({ deadLetterTargetArn: dead });
  });

  it("the sentences name the topic's kind", () => {
    expect(deadLetterDescription(false)).toContain('Only standard queues');
    expect(deadLetterDescription(true)).toContain('Only FIFO queues');
    expect(deadLetterDescription(false)).toContain("a dead-letter queue is of the topic's type.");
    expect(queueFieldDescription(false)).toBe(
      'Only standard queues: a standard topic does not deliver to a FIFO queue.',
    );
    expect(queueFieldDescription(true)).toBeUndefined();
  });

  it("with an SQS endpoint selected, the dead-letter sentence names the endpoint queue's kind", () => {
    expect(deadLetterDescription(false, true)).toContain(
      "Only standard queues: a dead-letter queue is of the endpoint queue's type.",
    );
    expect(deadLetterDescription(true, true)).toContain(
      "Only FIFO queues: a dead-letter queue is of the endpoint queue's type.",
    );
  });
});
