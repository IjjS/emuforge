import type { ServiceScreen } from '../../../screens';
import { cognitoNavigation } from '../navigation';
import { EditUserPoolPage } from '../pages/edit-user-pool-page';
import { PATTERNS, POOL_ID_PARAM, USER_POOLS_PATH, userPoolPath } from '../paths';

// S4 Edit user pool. Its crumbs come from its address alone, so the pool is named by its id (issue 134,
// `decisions-needed.md`).

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [PATTERNS.editUserPool],
    title: 'Edit user pool',
    crumbs: (params) => [
      { text: 'User pools', href: USER_POOLS_PATH },
      { text: params[POOL_ID_PARAM] ?? 'User pool', href: userPoolPath(params[POOL_ID_PARAM] ?? '') },
      { text: 'Edit' },
    ],
    navigation: cognitoNavigation(),
    Page: EditUserPoolPage,
  },
];
