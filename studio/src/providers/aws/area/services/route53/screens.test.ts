import { expect, it } from 'vitest';

import { registryFaults } from '../../screens';
import { ZonesHelp } from './help/zones-help';
import { NAVIGATION, SCREENS } from './screens';
import { CREATE_SCREENS } from './screens/create';
import { ZONE_SCREENS } from './screens/zone';
import { ZONES_SCREENS } from './screens/zones';
import service from './service.json';

it('joins the three screen lists in order', () => {
  expect(SCREENS).toEqual([...ZONES_SCREENS, ...CREATE_SCREENS, ...ZONE_SCREENS]);
});

it('registers Hosted zones only at its entry, with its help and Hosted zones current', () => {
  expect(ZONES_SCREENS).toHaveLength(1);
  expect(ZONES_SCREENS[0]).toMatchObject({
    paths: ['/aws/route53/hosted-zones'],
    title: 'Hosted zones',
    navigation: { header: { text: 'Route 53', href: '/aws/route53' }, activeHref: '/aws/route53/hosted-zones' },
    help: ZonesHelp,
  });
  expect(ZONES_SCREENS[0]?.crumbs).toStrictEqual([{ text: 'Hosted zones' }]);
  expect(ZONES_SCREENS[0]?.navigation).toBe(NAVIGATION);
});

it('passes the area registry rules with its service registration', () => {
  expect(service).toStrictEqual({ label: 'Amazon Route 53', crumb: 'Route 53' });
  const services = { route53: service };
  expect(
    registryFaults(
      [{ folder: 'route53', screens: SCREENS }],
      (folder) => Object.hasOwn(services, folder),
      Object.keys(services),
    ),
  ).toEqual([]);
});
