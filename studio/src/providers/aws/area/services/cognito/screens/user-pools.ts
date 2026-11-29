import type { ServiceScreen } from '../../../screens';
import { cognitoNavigation } from '../navigation';
import { UserPoolListPage } from '../pages/user-pool-list-page';
import { COGNITO_PATH, PATTERNS } from '../paths';

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [PATTERNS.userPools, COGNITO_PATH],
    title: 'User pools',
    crumbs: [{ text: 'User pools' }],
    navigation: cognitoNavigation(),
    Page: UserPoolListPage,
  },
];
