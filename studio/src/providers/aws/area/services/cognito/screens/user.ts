import type { ServiceScreen } from '../../../screens';
import { cognitoNavigation } from '../navigation';
import { UserPage } from '../pages/user-page';
import { PATTERNS, POOL_ID_PARAM, USER_POOLS_PATH, userPoolPath, usernameFromSearch, usersPath } from '../paths';

// S7 a user. The crumbs and the title come from the address: the pool by its id, the user by the `username` of its
// query (issue 134, `decisions-needed.md`).

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [PATTERNS.user],
    title: (_, query) => usernameFromSearch(query) ?? 'User',
    crumbs: (params, query) => {
      const poolId = params[POOL_ID_PARAM] ?? 'User pool';
      return [
        { text: 'User pools', href: USER_POOLS_PATH },
        { text: poolId, href: userPoolPath(poolId) },
        { text: 'Users', href: usersPath(poolId) },
        { text: usernameFromSearch(query) ?? 'User' },
      ];
    },
    navigation: cognitoNavigation(),
    Page: UserPage,
  },
];
