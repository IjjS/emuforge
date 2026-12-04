import { expect, it } from 'vitest';

import { entryFaults } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

it('lists the streams and their consumers in one unnamed group', () => {
  expect(ENTRIES).toEqual([
    {
      entries: [
        { label: 'Streams', path: '/aws/kinesis/streams', listedBy: 'ListStreams' },
        {
          label: 'Stream consumers',
          path: '/aws/kinesis/stream-consumers',
          listedBy: 'ListStreamConsumers',
          listedInside: '/aws/kinesis/streams',
        },
      ],
    },
  ]);
});

it('introduces the service on its landing page', () => {
  expect(INTRODUCTION).toBe('Streams of records that producers put and consumers read in order.');
});

it('passes the area entry rules', () => {
  const screens = collectScreens([{ folder: 'kinesis', screens: SCREENS }]);
  expect(entryFaults([{ folder: 'kinesis', groups: ENTRIES }], screens)).toEqual([]);
});
