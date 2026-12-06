import { expect, it } from 'vitest';

import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { REGISTER_CONSUMER_SCREENS } from './register-consumer';

it('registers the form route with its stream and the Streams entry current', () => {
  expect(REGISTER_CONSUMER_SCREENS).toHaveLength(1);
  const [screen] = REGISTER_CONSUMER_SCREENS;
  if (screen === undefined) throw new Error('Register consumer screen is missing');
  const query = new URLSearchParams('stream=orders');

  expect(screen.paths).toEqual(['/aws/kinesis/streams/stream/register-consumer']);
  expect(screenTitle(screen, {}, query)).toBe('Register consumer');
  expect(screenCrumbs(screen, {}, query)).toEqual([
    { text: 'Streams', href: '/aws/kinesis/streams' },
    { text: 'orders', href: '/aws/kinesis/streams/stream?name=orders' },
    { text: 'Register consumer' },
  ]);
  expect(screen.navigation.activeHref).toBe('/aws/kinesis/streams');
});
