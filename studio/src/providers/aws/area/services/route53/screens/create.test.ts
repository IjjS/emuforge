import { matchPath } from 'react-router';
import { expect, it } from 'vitest';

import { CreateHelp } from '../help/create-help';
import { CreateZonePage } from '../pages/create-zone-page';
import { ZONE_PATH } from '../paths';
import { CREATE_SCREENS } from './create';
import { NAVIGATION } from './zones';

const path = '/aws/route53/hosted-zones/create';

it('registers the create screen with its title, crumbs, navigation and help', () => {
  expect(CREATE_SCREENS).toHaveLength(1);
  expect(CREATE_SCREENS[0]).toMatchObject({
    paths: [path],
    title: 'Create hosted zone',
    crumbs: [{ text: 'Hosted zones', href: '/aws/route53/hosted-zones' }, { text: 'Create hosted zone' }],
    navigation: { activeHref: '/aws/route53/hosted-zones' },
    help: CreateHelp,
    Page: CreateZonePage,
  });
  expect(CREATE_SCREENS[0]?.navigation).toBe(NAVIGATION);
});

it('matches the create address only to S2', () => {
  expect(CREATE_SCREENS[0]?.paths.some((pattern) => matchPath(pattern, path) !== null)).toBe(true);
  expect(matchPath(ZONE_PATH.replace('{id}', ':id'), path)).toBeNull();
});
