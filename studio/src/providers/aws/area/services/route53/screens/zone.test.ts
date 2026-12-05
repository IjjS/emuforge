import { expect, it } from 'vitest';

import { matchingScreens, screenCrumbs, screenTitle } from '../../../screen-paths';
import { collectScreens } from '../../../screens';
import { ZoneHelp } from '../help/zone-help';
import { ZonePage } from '../pages/zone-page';
import { ZONE_SCREENS } from './zone';

const screens = collectScreens([{ folder: 'route53', screens: ZONE_SCREENS }]);

it('registers a zone ID with its crumbs, page, help and Hosted zones current', () => {
  const id = 'Z0123456789ABCD';
  const matches = matchingScreens(screens, '/route53', `/aws/route53/hosted-zones/zone/${id}`);
  expect(matches).toHaveLength(1);
  expect(matches[0]?.pattern).toBe('/aws/route53/hosted-zones/zone/{id}');
  const [screen] = screens;
  if (screen === undefined) throw new Error('Expected a registered zone screen');
  expect(screenTitle(screen, { id })).toBe(id);
  expect(screenCrumbs(screen, { id })).toStrictEqual([
    { text: 'Hosted zones', href: '/aws/route53/hosted-zones' },
    { text: id },
  ]);
  expect(screen.navigation.activeHref).toBe('/aws/route53/hosted-zones');
  expect(screen.help).toBe(ZoneHelp);
  expect(screen.Page).toBe(ZonePage);
});

it('does not match the create page', () => {
  expect(matchingScreens(screens, '/route53', '/aws/route53/hosted-zones/create')).toEqual([]);
});
