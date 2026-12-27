import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { createSnapshot, deleteSnapshot, listSnapshots } from './snapshot-api';

const sent: Record<string, string>[] = [];
const answers: string[] = [];
const signal = new AbortController().signal;
const version = { Version: '2016-11-15' };
let port = 9850;
let endpoint: string;

function answer(action: string, body: string) {
  answers.push(
    `<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId>${body}</${action}Response>`,
  );
}

beforeEach(() => {
  sent.length = 0;
  answers.length = 0;
  endpoint = engineEndpoint(++port);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-token' });
    sent.push(Object.fromEntries(new URLSearchParams(await request.text())));
    const body = answers.shift();
    if (body === undefined) throw new Error('Unexpected request');
    return new Response(body, { status: 200, headers: { 'content-type': 'text/xml' } });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('snapshot requests', () => {
  it('asks for own snapshots alone on each page and keeps what the answer gave', async () => {
    answer(
      'DescribeSnapshots',
      '<snapshotSet><item><snapshotId>snap-1</snapshotId><volumeId>vol-1</volumeId><status>pending</status><progress>40%</progress><startTime>2026-12-26T06:04:29.515Z</startTime><volumeSize>3</volumeSize><description>before change</description><tagSet><item><key>env</key><value>dev</value></item></tagSet></item></snapshotSet><nextToken>page-two</nextToken>',
    );
    answer(
      'DescribeSnapshots',
      '<snapshotSet><item><snapshotId>snap-2</snapshotId><progress></progress><description></description></item></snapshotSet>',
    );
    const first = await listSnapshots(endpoint, undefined, signal);
    const second = await listSnapshots(endpoint, first.next, signal);
    const scope = { ...version, Action: 'DescribeSnapshots', 'Owner.1': 'self', MaxResults: '25' };
    expect(sent).toEqual([scope, { ...scope, NextToken: 'page-two' }]);
    expect(first).toEqual({
      items: [
        {
          id: 'snap-1',
          volumeId: 'vol-1',
          state: 'pending',
          progress: '40%',
          startedAt: new Date('2026-12-26T06:04:29.515Z'),
          size: 3,
          description: 'before change',
          tags: [{ key: 'env', value: 'dev' }],
        },
      ],
      next: 'page-two',
    });
    expect(second).toEqual({ items: [{ id: 'snap-2', tags: [] }] });
  });

  it('sends the volume alone, or with a description and snapshot tags, and never a location', async () => {
    answer('CreateSnapshot', '<snapshotId>snap-1</snapshotId>');
    answer('CreateSnapshot', '<snapshotId>snap-2</snapshotId>');
    await expect(createSnapshot(endpoint, { volumeId: 'vol-1' }, signal)).resolves.toBe('snap-1');
    await expect(
      createSnapshot(
        endpoint,
        {
          volumeId: 'vol-1',
          description: 'before change',
          tags: [
            { key: 'env', value: 'dev' },
            { key: 'keep', value: '' },
          ],
        },
        signal,
      ),
    ).resolves.toBe('snap-2');
    const minimal = { ...version, Action: 'CreateSnapshot', VolumeId: 'vol-1' };
    expect(sent).toEqual([
      minimal,
      {
        ...minimal,
        Description: 'before change',
        'TagSpecification.1.ResourceType': 'snapshot',
        'TagSpecification.1.Tag.1.Key': 'env',
        'TagSpecification.1.Tag.1.Value': 'dev',
        'TagSpecification.1.Tag.2.Key': 'keep',
        'TagSpecification.1.Tag.2.Value': '',
      },
    ]);
  });

  it('deletes by snapshot ID alone', async () => {
    answer('DeleteSnapshot', '<return>true</return>');
    await deleteSnapshot(endpoint, 'snap-1', signal);
    expect(sent).toEqual([{ ...version, Action: 'DeleteSnapshot', SnapshotId: 'snap-1' }]);
  });
});
