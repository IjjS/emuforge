import { expect, it } from 'vitest';

import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { STREAM_SCREENS } from './stream';

it.each([
  ['name=orders', 'orders'],
  ['', 'Stream'],
  ['name=..', '..'],
  ['name=create', 'create'],
])('registers the stream route and names it from query %s', (search, title) => {
  expect(STREAM_SCREENS).toHaveLength(1);
  const [screen] = STREAM_SCREENS;
  if (screen === undefined) throw new Error('Stream screen is missing');
  const query = new URLSearchParams(search);
  expect(screen.paths).toEqual(['/aws/kinesis/streams/stream']);
  expect(screenTitle(screen, {}, query)).toBe(title);
  expect(screenCrumbs(screen, {}, query)).toEqual([{ text: 'Streams', href: '/aws/kinesis/streams' }, { text: title }]);
});
