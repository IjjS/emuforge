import { expect, it } from 'vitest';

import {
  CREATE_SERVICE_START,
  checkServiceTags,
  createServiceMessages,
  createServiceRequestOf,
} from './create-service-form';

const filled = {
  ...CREATE_SERVICE_START,
  name: 'api',
  family: 'web',
  revision: { family: 'web', revision: 2, value: 'web:2' },
  subnets: [{ id: 'subnet-a' }, { id: 'subnet-b' }],
  groups: [{ id: 'sg-a' }, { id: 'sg-b' }],
};

it.each(['', '  '])('reports the required choices and a blank service name (%j)', (name) => {
  expect(createServiceMessages({ ...CREATE_SERVICE_START, name })).toEqual({
    name: 'Enter a service name.',
    family: 'Choose a task definition family.',
    revision: 'Choose a revision.',
    subnets: 'Choose at least one subnet.',
  });
});

it.each(['', '-1', '1.5', 'abc'])('rejects the desired count %j', (count) => {
  const form = { ...filled, count };
  expect(createServiceMessages(form)).toEqual({ count: 'Enter a whole number, 0 or more.' });
  expect(createServiceRequestOf('dev', form)).toBeUndefined();
});

it.each(['0', '2'])('sends all configuration with desired count %s', (count) => {
  expect(createServiceRequestOf('dev', { ...filled, count })).toEqual({
    cluster: 'dev',
    serviceName: 'api',
    taskDefinition: 'web:2',
    desiredCount: Number(count),
    launchType: 'FARGATE',
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: ['subnet-a', 'subnet-b'],
        securityGroups: ['sg-a', 'sg-b'],
        assignPublicIp: 'ENABLED',
      },
    },
  });
});

it('disables public IP and omits an empty optional group selection', () => {
  expect(createServiceRequestOf('dev', { ...filled, publicIp: false, groups: [] })?.networkConfiguration).toEqual({
    awsvpcConfiguration: { subnets: ['subnet-a', 'subnet-b'], assignPublicIp: 'DISABLED' },
  });
});

it('sends the network and the ordered tags, including an empty value', () => {
  const tags = [
    { key: 'env', value: 'dev' },
    { key: 'owner', value: '' },
  ];
  expect(createServiceRequestOf('dev', { ...filled, groups: [{ id: 'sg-a' }], tags })).toMatchObject({
    tags,
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: ['subnet-a', 'subnet-b'],
        securityGroups: ['sg-a'],
        assignPublicIp: 'ENABLED',
      },
    },
  });
  expect(createServiceRequestOf('dev', filled)).not.toHaveProperty('tags');
});

it.each([
  {
    tags: [
      { key: 'env', value: 'a' },
      { key: 'env', value: 'b' },
    ],
    index: 1,
    error: 'This key is already used.',
  },
  { tags: [{ key: 'aws:env', value: '' }], index: 0, error: 'A key cannot begin with “aws:”.' },
  { tags: [{ key: 'x'.repeat(129), value: '' }], index: 0, error: 'A key can have up to 128 characters.' },
  { tags: [{ key: 'env', value: 'x'.repeat(257) }], index: 0, valueError: 'A value can have up to 256 characters.' },
])('rejects an invalid tag without building a request', ({ tags, index, error, valueError }) => {
  const checked = checkServiceTags(tags);
  expect(checked.firstInvalid).toBe(index);
  expect(checked.errors[index]).toBe(error);
  expect(checked.valueErrors[index]).toBe(valueError);
  expect(createServiceRequestOf('dev', { ...filled, tags })).toBeUndefined();
});

it('rejects the 51st tag', () => {
  const tags = Array.from({ length: 51 }, (_, index) => ({ key: String(index), value: '' }));
  expect(createServiceRequestOf('dev', { ...filled, tags })).toBeUndefined();
});
