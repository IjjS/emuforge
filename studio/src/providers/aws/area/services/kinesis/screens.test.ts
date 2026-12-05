import { expect, it } from 'vitest';

import { registryFaults } from '../../screens';
import { NAVIGATION, SCREENS } from './screens';
import { CONSUMER_SCREENS } from './screens/consumer';
import { CREATE_SCREENS } from './screens/create';
import { STREAM_SCREENS } from './screens/stream';
import { STREAMS_SCREENS } from './screens/streams';

it('joins the four screen lists in order', () => {
  expect(SCREENS).toEqual([...STREAMS_SCREENS, ...CREATE_SCREENS, ...STREAM_SCREENS, ...CONSUMER_SCREENS]);
});

it('registers Streams at its entry path with Streams current', () => {
  expect(STREAMS_SCREENS).toHaveLength(1);
  expect(STREAMS_SCREENS[0]).toMatchObject({
    paths: ['/aws/kinesis/streams'],
    title: 'Streams',
    crumbs: [{ text: 'Streams' }],
    navigation: {
      header: { text: 'Kinesis', href: '/aws/kinesis' },
      activeHref: '/aws/kinesis/streams',
    },
  });
  expect(STREAMS_SCREENS[0]?.crumbs).toEqual([{ text: 'Streams' }]);
  expect(STREAMS_SCREENS[0]?.navigation).toBe(NAVIGATION);
  expect(SCREENS.flatMap(({ paths }) => paths)).not.toContain('/aws/kinesis');
});

it('passes the area screen registry rules', () => {
  expect(registryFaults([{ folder: 'kinesis', screens: SCREENS }], (folder) => folder === 'kinesis')).toEqual([]);
});
