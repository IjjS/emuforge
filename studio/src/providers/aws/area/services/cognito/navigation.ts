import type { ScreenNavigation } from '../../screens';
import { COGNITO_PATH, USER_POOLS_PATH } from './paths';

/** The navigation of every Cognito screen: the header "Cognito", and "User pools" current. */
export function cognitoNavigation(activeHref = USER_POOLS_PATH): ScreenNavigation {
  return {
    header: { text: 'Cognito', href: COGNITO_PATH },
    activeHref,
  };
}
