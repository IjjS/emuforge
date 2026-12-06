import type { ServiceScreen } from '../../../screens';
import { CreateHelp } from '../help/create-help';
import { CreateZonePage } from '../pages/create-zone-page';
import { CREATE_ZONE_PATH, ZONES_PATH } from '../paths';
import { NAVIGATION } from './zones';

export const CREATE_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CREATE_ZONE_PATH],
    title: 'Create hosted zone',
    crumbs: [{ text: 'Hosted zones', href: ZONES_PATH }, { text: 'Create hosted zone' }],
    navigation: NAVIGATION,
    help: CreateHelp,
    Page: CreateZonePage,
  },
];
