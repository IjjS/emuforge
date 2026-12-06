import type { ServiceScreen } from '../../../screens';
import { ZoneHelp } from '../help/zone-help';
import { ZonePage } from '../pages/zone-page';
import { ZONE_PATH, ZONES_PATH } from '../paths';
import { NAVIGATION } from './zones';

export const ZONE_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [ZONE_PATH],
    title: ({ id }) => id ?? 'Hosted zone',
    crumbs: ({ id }) => [{ text: 'Hosted zones', href: ZONES_PATH }, { text: id ?? 'Hosted zone' }],
    navigation: NAVIGATION,
    help: ZoneHelp,
    Page: ZonePage,
  },
];
