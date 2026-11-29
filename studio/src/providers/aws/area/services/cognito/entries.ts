import type { EntryGroup } from '../../entries';
import { COGNITO_PATH, USER_POOLS_PATH } from './paths';

// The service's eight entries (issue 134, requirement "The service's entries"): the two models of `cognito`, each a
// group; in the first, the entry with a screen first, then the others by label.

export const ENTRIES: readonly EntryGroup[] = [
  {
    name: 'Cognito Identity Provider',
    entries: [
      { label: 'User pools', path: USER_POOLS_PATH, listedBy: 'ListUserPools' },
      { label: 'Groups', path: `${COGNITO_PATH}/groups`, listedBy: 'ListGroups', listedInside: USER_POOLS_PATH },
      {
        label: 'Identity providers',
        path: `${COGNITO_PATH}/identity-providers`,
        listedBy: 'ListIdentityProviders',
        listedInside: USER_POOLS_PATH,
      },
      {
        label: 'Resource servers',
        path: `${COGNITO_PATH}/resource-servers`,
        listedBy: 'ListResourceServers',
        listedInside: USER_POOLS_PATH,
      },
      { label: 'Terms', path: `${COGNITO_PATH}/terms`, listedBy: 'ListTerms', listedInside: USER_POOLS_PATH },
      {
        label: 'User pool clients',
        path: `${COGNITO_PATH}/user-pool-clients`,
        listedBy: 'ListUserPoolClients',
        listedInside: USER_POOLS_PATH,
        shownIn: { entry: USER_POOLS_PATH, place: "a user pool's User pool clients page" },
      },
      {
        label: 'Users',
        path: `${COGNITO_PATH}/users`,
        listedBy: 'ListUsers',
        listedInside: USER_POOLS_PATH,
        shownIn: { entry: USER_POOLS_PATH, place: "a user pool's Users page" },
      },
    ],
  },
  {
    name: 'Cognito Identity',
    subService: { name: 'Cognito Identity', path: `${COGNITO_PATH}/identity` },
    entries: [{ label: 'Identity pools', path: `${COGNITO_PATH}/identity-pools`, listedBy: 'ListIdentityPools' }],
  },
];
