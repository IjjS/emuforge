import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';

import { imageChoices } from './choices-queries';
import { IMAGE_KEYS, invalidateCreatedImage, invalidateImages } from './image-queries';
import { EC2_KEYS } from './queries';
import { SNAPSHOT_KEYS } from './snapshot-queries';
import { volumeSnapshotChoices } from './volume-queries';

const endpoint = 'http://127.0.0.1:8311';
const keys = {
  all: [...IMAGE_KEYS.list, {}, endpoint, 1],
  own: [...IMAGE_KEYS.list, { owner: 'self' }, endpoint, 1],
  choices: [...imageChoices(endpoint).key, 'al2023', endpoint, 1],
  snapshots: [...SNAPSHOT_KEYS.list, endpoint, 1],
  snapshotChoices: [...volumeSnapshotChoices(endpoint).key, '', endpoint, 1],
  sourceConsole: EC2_KEYS.instance('i-source', 'console-output', endpoint, 1),
  otherConsole: EC2_KEYS.instance('i-other', 'console-output', endpoint, 1),
};

async function invalidated(change: (client: QueryClient) => void) {
  const client = new QueryClient();
  for (const key of Object.values(keys)) client.setQueryData(key, { items: [] });
  change(client);
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve));
  return Object.entries(keys)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
    .map(([name]) => name);
}

it('reads both image scopes and the image choices again after an image is added or removed, and nothing else', async () => {
  expect(await invalidated(invalidateImages)).toEqual(['all', 'own', 'choices']);
});

it('also reads snapshots, their choices and the console of the source again after an image of an instance', async () => {
  expect(await invalidated((client) => invalidateCreatedImage(client, 'i-source'))).toEqual([
    'all',
    'own',
    'choices',
    'snapshots',
    'snapshotChoices',
    'sourceConsole',
  ]);
});
