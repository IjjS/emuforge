import type { ScreenNavigation, ServiceScreen } from '../../../screens';
import { ZonesHelp } from '../help/zones-help';
import { ZonesPage } from '../pages/zones-page';
import { ROUTE53_PATH, ZONES_PATH } from '../paths';

export const NAVIGATION: ScreenNavigation = {
  header: { text: 'Route 53', href: ROUTE53_PATH },
  activeHref: ZONES_PATH,
};

export const ZONES_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [ZONES_PATH],
    title: 'Hosted zones',
    crumbs: [{ text: 'Hosted zones' }],
    navigation: NAVIGATION,
    help: ZonesHelp,
    Page: ZonesPage,
  },
];
