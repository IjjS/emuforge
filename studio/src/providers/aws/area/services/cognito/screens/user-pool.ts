import type { ServiceScreen } from '../../../screens';
import { cognitoNavigation } from '../navigation';
import { CreateUserPoolPage } from '../pages/create-user-pool-page';
import { UserPoolPage } from '../pages/user-pool-page';
import { CREATE_USER_POOL_PATH, PATTERNS, POOL_ID_PARAM, USER_POOLS_PATH, userPoolPath } from '../paths';

// S2 Create user pool and S3 a user pool. The crumbs and the title of a screen come from its address alone, so S3's
// show the pool's id; the pool's name is the page's own heading (issue 134, `decisions-needed.md`).

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CREATE_USER_POOL_PATH],
    title: 'Create user pool',
    crumbs: [{ text: 'User pools', href: USER_POOLS_PATH }, { text: 'Create user pool' }],
    navigation: cognitoNavigation(),
    Page: CreateUserPoolPage,
  },
  {
    paths: [PATTERNS.userPool],
    title: (params) => params[POOL_ID_PARAM] ?? 'User pool',
    crumbs: (params) => [
      { text: 'User pools', href: USER_POOLS_PATH },
      { text: params[POOL_ID_PARAM] ?? 'User pool', href: userPoolPath(params[POOL_ID_PARAM] ?? '') },
    ],
    navigation: cognitoNavigation(),
    Page: UserPoolPage,
  },
];
