import { DescribeVpcsCommand, EC2Client } from '@aws-sdk/client-ec2';
import { afterEach, expect, it, vi } from 'vitest';

import { ROUTE53_KEY } from './queries';
import { vpcChoices } from './vpc-choices';

const ENDPOINT = 'http://127.0.0.1:8315';

afterEach(() => vi.restoreAllMocks());

it('reads DescribeVpcs pages in API order with their tokens, under the Route 53 key', async () => {
  const send = vi
    .spyOn(
      EC2Client.prototype as {
        send: (command: DescribeVpcsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    )
    .mockResolvedValueOnce({
      Vpcs: [{ VpcId: 'vpc-1', Tags: [{ Key: 'Name', Value: 'Internal' }], CidrBlock: '10.0.0.0/16', IsDefault: true }],
      NextToken: 'next-vpc',
    })
    .mockResolvedValueOnce({ Vpcs: [{ VpcId: 'vpc-2' }] });

  const source = vpcChoices(ENDPOINT);
  const signal = new AbortController().signal;
  expect(source.key.slice(0, ROUTE53_KEY.length)).toEqual(ROUTE53_KEY);
  expect(source).toMatchObject({ endpoint: ENDPOINT, operation: 'DescribeVpcs', readAgainOnOpen: true });
  const first = await source.read(ENDPOINT, '', undefined, signal);
  expect(first).toStrictEqual({
    items: [{ id: 'vpc-1', name: 'Internal', cidr: '10.0.0.0/16', isDefault: true }],
    next: 'next-vpc',
  });
  expect(await source.read(ENDPOINT, '', first.next, signal)).toStrictEqual({
    items: [{ id: 'vpc-2', isDefault: false }],
  });
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { MaxResults: 50 },
    { MaxResults: 50, NextToken: 'next-vpc' },
  ]);
  expect(
    send.mock.calls.every(
      ([command, options]) => command instanceof DescribeVpcsCommand && options.abortSignal === signal,
    ),
  ).toBe(true);
});

it('describes a VPC with its name, block and default status, when given', () => {
  const { optionOf } = vpcChoices(ENDPOINT);
  expect(optionOf({ id: 'vpc-1', name: 'Internal', cidr: '10.0.0.0/16', isDefault: true })).toMatchObject({
    value: 'vpc-1',
    label: 'vpc-1',
    description: 'Internal',
    tags: ['10.0.0.0/16', 'Default VPC'],
  });
  expect(optionOf({ id: 'vpc-2', isDefault: false })).toStrictEqual({ value: 'vpc-2', label: 'vpc-2', tags: [] });
});
