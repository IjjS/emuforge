import type { ServiceScreen } from '../../../screens';
import { cognitoNavigation } from '../navigation';
import { EditClientPage } from '../pages/edit-client-page';
import {
  CLIENT_ID_PARAM,
  clientPath,
  clientsPath,
  PATTERNS,
  POOL_ID_PARAM,
  USER_POOLS_PATH,
  userPoolPath,
} from '../paths';

// S11 Edit user pool client. Its crumbs come from its address alone, so the pool and the client are named by their ids
// (issue 134, `decisions-needed.md`).

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [PATTERNS.editClient],
    title: 'Edit user pool client',
    crumbs: (params) => {
      const poolId = params[POOL_ID_PARAM] ?? '';
      const clientId = params[CLIENT_ID_PARAM] ?? '';
      return [
        { text: 'User pools', href: USER_POOLS_PATH },
        { text: poolId || 'User pool', href: userPoolPath(poolId) },
        { text: 'User pool clients', href: clientsPath(poolId) },
        { text: clientId || 'User pool client', href: clientPath(poolId, clientId) },
        { text: 'Edit' },
      ];
    },
    navigation: cognitoNavigation(),
    Page: EditClientPage,
  },
];
