import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';

import { invalidateSnapshots, SNAPSHOT_KEYS, snapshotVolumeChoices } from './snapshot-queries';
import { VOLUME_KEYS, volumeSnapshotChoices } from './volume-queries';

const endpoint = 'http://127.0.0.1:8311';

it('invalidates every snapshot list and snapshot choice, held open or not, and nothing else', () => {
  const client = new QueryClient();
  const list = [...SNAPSHOT_KEYS.list, endpoint, 1];
  const choices = [...volumeSnapshotChoices(endpoint).key, '', endpoint, 1];
  const volumes = [...VOLUME_KEYS.list, endpoint, 1];
  for (const key of [list, choices, volumes]) client.setQueryData(key, { items: [] });
  invalidateSnapshots(client);
  expect([list, choices, volumes].map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([true, true, false]);
});

it('describes a volume by its size, state and zone, leaving out what was not returned', () => {
  const { optionOf, readAgainOnOpen } = snapshotVolumeChoices(endpoint);
  expect(readAgainOnOpen).toBe(true);
  expect(optionOf({ id: 'vol-1', size: 3, state: 'in-use', zone: 'us-east-1a', attachments: [] })).toEqual({
    value: 'vol-1',
    label: 'vol-1',
    description: '3 GiB · in-use · us-east-1a',
  });
  expect(optionOf({ id: 'vol-2', state: 'available', attachments: [] }).description).toBe('available');
});

it('names the instance and the device of each attachment, leaving out what was not returned', () => {
  const { optionOf } = snapshotVolumeChoices(endpoint);
  const attachments = [
    { instanceId: 'i-1', device: '/dev/xvda', state: 'attached' },
    { instanceId: 'i-2' },
    { device: '/dev/sdf' },
    { state: 'attaching' },
  ];
  expect(optionOf({ id: 'vol-1', size: 8, state: 'in-use', attachments })).toEqual({
    value: 'vol-1',
    label: 'vol-1',
    description: '8 GiB · in-use',
    tags: ['i-1 /dev/xvda', 'i-2', '/dev/sdf'],
  });
  expect(optionOf({ id: 'vol-2', attachments: [{ state: 'attaching' }] })).not.toHaveProperty('tags');
});
