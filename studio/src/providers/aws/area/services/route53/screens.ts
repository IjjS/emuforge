import type { ServiceScreen } from '../../screens';
import { CREATE_SCREENS } from './screens/create';
import { ZONE_SCREENS } from './screens/zone';
import { ZONES_SCREENS } from './screens/zones';

export { NAVIGATION } from './screens/zones';

export const SCREENS: readonly ServiceScreen[] = [...ZONES_SCREENS, ...CREATE_SCREENS, ...ZONE_SCREENS];
