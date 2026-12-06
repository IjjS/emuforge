import type { ServiceScreen } from '../../screens';
import { FORM_SCREENS } from './screens/forms';
import { IMAGE_SCREEN } from './screens/image';
import { POLICY_SCREENS } from './screens/policies';
import { REPOSITORIES_SCREENS } from './screens/repositories';
import { REPOSITORY_SCREENS } from './screens/repository';

export { NAVIGATION } from './screens/repositories';

export const SCREENS: readonly ServiceScreen[] = [
  ...REPOSITORIES_SCREENS,
  ...REPOSITORY_SCREENS,
  ...FORM_SCREENS,
  ...POLICY_SCREENS,
  IMAGE_SCREEN,
];
