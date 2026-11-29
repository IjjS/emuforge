import type { ScreenParams, ServiceScreen } from '../../../screens';
import { cognitoNavigation } from '../navigation';
import { CreateUserPage } from '../pages/create-user-page';
import { UserListPage } from '../pages/user-list-page';
import { PATTERNS, POOL_ID_PARAM, USER_POOLS_PATH, userPoolPath, usersPath } from '../paths';

// S5 Users and S6 Create user. The crumbs and the title of a screen come from its address alone, so a pool is shown by
// its id here (issue 134, `decisions-needed.md`); the page's own heading says what the screen is.

const poolCrumbs = (params: ScreenParams) => {
  const poolId = params[POOL_ID_PARAM] ?? 'User pool';
  return [
    { text: 'User pools', href: USER_POOLS_PATH },
    { text: poolId, href: userPoolPath(poolId) },
  ];
};

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [PATTERNS.users],
    title: 'Users',
    crumbs: (params) => [...poolCrumbs(params), { text: 'Users' }],
    navigation: cognitoNavigation(),
    Page: UserListPage,
  },
  {
    paths: [PATTERNS.createUser],
    title: 'Create user',
    crumbs: (params) => [
      ...poolCrumbs(params),
      { text: 'Users', href: usersPath(params[POOL_ID_PARAM] ?? '') },
      { text: 'Create user' },
    ],
    navigation: cognitoNavigation(),
    Page: CreateUserPage,
  },
];
