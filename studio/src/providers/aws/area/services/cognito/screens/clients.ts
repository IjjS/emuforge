import type { ServiceScreen } from '../../../screens';
import { cognitoNavigation } from '../navigation';
import { ClientListPage } from '../pages/client-list-page';
import { ClientPage } from '../pages/client-page';
import { CreateClientPage } from '../pages/create-client-page';
import {
  CLIENT_ID_PARAM,
  clientPath,
  clientsPath,
  PATTERNS,
  POOL_ID_PARAM,
  USER_POOLS_PATH,
  userPoolPath,
} from '../paths';

// S8 User pool clients, S9 Create user pool client and S10 a client. The crumbs and the title of a screen come from its
// address alone, so they show the pool's id and the client's id; the names are the pages' own headings (issue 134,
// `decisions-needed.md`).

const poolCrumbs = (params: Readonly<Record<string, string>>) => {
  const poolId = params[POOL_ID_PARAM] ?? '';
  return [
    { text: 'User pools', href: USER_POOLS_PATH },
    { text: poolId || 'User pool', href: userPoolPath(poolId) },
    { text: 'User pool clients', href: clientsPath(poolId) },
  ] as const;
};

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [PATTERNS.clients],
    title: 'User pool clients',
    crumbs: (params) => {
      const [users, pool] = poolCrumbs(params);
      return [users, pool, { text: 'User pool clients' }];
    },
    navigation: cognitoNavigation(),
    Page: ClientListPage,
  },
  {
    paths: [PATTERNS.createClient],
    title: 'Create user pool client',
    crumbs: (params) => [...poolCrumbs(params), { text: 'Create user pool client' }],
    navigation: cognitoNavigation(),
    Page: CreateClientPage,
  },
  {
    paths: [PATTERNS.client],
    title: (params) => params[CLIENT_ID_PARAM] ?? 'User pool client',
    crumbs: (params) => {
      const poolId = params[POOL_ID_PARAM] ?? '';
      const clientId = params[CLIENT_ID_PARAM] ?? '';
      return [...poolCrumbs(params), { text: clientId || 'User pool client', href: clientPath(poolId, clientId) }];
    },
    navigation: cognitoNavigation(),
    Page: ClientPage,
  },
];
