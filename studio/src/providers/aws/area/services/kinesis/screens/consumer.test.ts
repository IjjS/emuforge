import { expect, it } from 'vitest';

import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { CONSUMER_SCREENS } from './consumer';

it('registers the consumer route with its stream and the Streams entry current', () => {
  expect(CONSUMER_SCREENS).toHaveLength(1);
  const [screen] = CONSUMER_SCREENS;
  if (screen === undefined) throw new Error('Consumer screen is missing');
  const query = new URLSearchParams('stream=orders&name=app-1');

  expect(screen.paths).toEqual(['/aws/kinesis/streams/stream/consumer']);
  expect(screenTitle(screen, {}, query)).toBe('app-1');
  expect(screenCrumbs(screen, {}, query)).toEqual([
    { text: 'Streams', href: '/aws/kinesis/streams' },
    { text: 'orders', href: '/aws/kinesis/streams/stream?name=orders' },
    { text: 'app-1' },
  ]);
  expect(screen.navigation.activeHref).toBe('/aws/kinesis/streams');
  expect(screenTitle(screen, {}, new URLSearchParams('stream=orders'))).toBe('Consumer');
});
