import { DescribeRegionsCommand, EC2Client } from '@aws-sdk/client-ec2';
import { afterEach, expect, it, vi } from 'vitest';

import * as route53 from '../services/route53/record-choices/ec2-reads';
import { DESCRIBE_REGIONS, listRoutingRegions } from './ec2-regions';

afterEach(() => vi.restoreAllMocks());

it('shares the Route 53 all-Regions read and preserves ordered codes and available opt-in statuses', async () => {
  const ec2 = vi
    .spyOn(
      EC2Client.prototype as {
        send: (command: DescribeRegionsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    )
    .mockResolvedValue({
      Regions: [
        { RegionName: 'us-east-1', OptInStatus: 'opt-in-not-required' },
        { RegionName: 'af-south-1', OptInStatus: 'not-opted-in' },
        {},
        { RegionName: 'cn-north-1' },
      ],
    });
  const { signal } = new AbortController();
  expect(route53.DESCRIBE_REGIONS).toBe(DESCRIBE_REGIONS);
  expect(DESCRIBE_REGIONS).toBe('DescribeRegions');
  expect(route53.listRoutingRegions).toBe(listRoutingRegions);
  expect(await listRoutingRegions('http://127.0.0.1:8311', signal)).toEqual([
    { name: 'us-east-1', optInStatus: 'opt-in-not-required' },
    { name: 'af-south-1', optInStatus: 'not-opted-in' },
    { name: 'cn-north-1' },
  ]);
  expect(ec2).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeRegionsCommand), { abortSignal: signal });
  expect(ec2.mock.calls[0]?.[0].input).toStrictEqual({ AllRegions: true });
});
