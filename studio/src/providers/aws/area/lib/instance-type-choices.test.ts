import { EC2Client, type DescribeInstanceTypesCommand } from '@aws-sdk/client-ec2';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import * as ec2Choices from '../services/ec2/choices-api';
import { listInstanceTypeChoices } from './instance-type-choices';

const ENDPOINT = 'http://127.0.0.1:9971';
const send = vi.fn<(input: DescribeInstanceTypesCommand['input']) => Promise<unknown>>();

beforeEach(() => {
  send.mockReset();
  vi.spyOn(
    EC2Client.prototype as unknown as { send: (command: DescribeInstanceTypesCommand) => Promise<unknown> },
    'send',
  ).mockImplementation((command) => send(command.input));
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('sends the typed text and the page token, and returns the fields the EC2 forms use', async () => {
  send
    .mockResolvedValueOnce({
      InstanceTypes: [
        {
          InstanceType: 'm5.large',
          VCpuInfo: { DefaultVCpus: 2 },
          MemoryInfo: { SizeInMiB: 8192 },
          ProcessorInfo: { SupportedArchitectures: ['x86_64'] },
        },
        { InstanceType: 'm5.unknown' },
        { VCpuInfo: { DefaultVCpus: 4 } },
      ],
      NextToken: 'more',
    })
    .mockResolvedValueOnce({ InstanceTypes: [{ InstanceType: 'm5.xlarge' }] });
  const { signal } = new AbortController();

  expect(await listInstanceTypeChoices(ENDPOINT, 'm5', undefined, signal)).toEqual({
    choices: [
      { type: 'm5.large', vcpus: 2, memoryMiB: 8192, architectures: ['x86_64'] },
      { type: 'm5.unknown', architectures: [] },
    ],
    nextToken: 'more',
  });
  expect(await listInstanceTypeChoices(ENDPOINT, 'm5', 'more', signal)).toEqual({
    choices: [{ type: 'm5.xlarge', architectures: [] }],
  });

  const Filters = [{ Name: 'instance-type', Values: ['*m5*'] }];
  expect(send.mock.calls).toEqual([[{ MaxResults: 50, Filters }], [{ MaxResults: 50, Filters, NextToken: 'more' }]]);
});

it('is the reader the EC2 forms call', () => {
  expect(ec2Choices.listInstanceTypeChoices).toBe(listInstanceTypeChoices);
});
