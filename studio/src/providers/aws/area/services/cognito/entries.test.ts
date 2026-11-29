import { expect, it } from 'vitest';

import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES } from './entries';
import { SCREENS } from './screens';

const folder = 'cognito';
const screens = collectScreens([{ folder, screens: SCREENS }]);

// The requirement's table of the service's entries: group, label, path, list read, listed inside.
const TABLE = [
  ['Cognito Identity Provider', 'User pools', '/aws/cognito/user-pools', 'ListUserPools', undefined],
  ['Cognito Identity Provider', 'Groups', '/aws/cognito/groups', 'ListGroups', '/aws/cognito/user-pools'],
  [
    'Cognito Identity Provider',
    'Identity providers',
    '/aws/cognito/identity-providers',
    'ListIdentityProviders',
    '/aws/cognito/user-pools',
  ],
  [
    'Cognito Identity Provider',
    'Resource servers',
    '/aws/cognito/resource-servers',
    'ListResourceServers',
    '/aws/cognito/user-pools',
  ],
  ['Cognito Identity Provider', 'Terms', '/aws/cognito/terms', 'ListTerms', '/aws/cognito/user-pools'],
  [
    'Cognito Identity Provider',
    'User pool clients',
    '/aws/cognito/user-pool-clients',
    'ListUserPoolClients',
    '/aws/cognito/user-pools',
  ],
  ['Cognito Identity Provider', 'Users', '/aws/cognito/users', 'ListUsers', '/aws/cognito/user-pools'],
  ['Cognito Identity', 'Identity pools', '/aws/cognito/identity-pools', 'ListIdentityPools', undefined],
];

it("writes the requirement's entries, by group, in its order", () => {
  expect(
    ENTRIES.flatMap(({ name, entries }) =>
      entries.map(({ label, path, listedBy, listedInside }) => [name, label, path, listedBy, listedInside]),
    ),
  ).toEqual(TABLE);
  expect(ENTRIES.map(({ subService }) => subService)).toEqual([
    undefined,
    { name: 'Cognito Identity', path: '/aws/cognito/identity' },
  ]);
});

it('says where Users and User pool clients are shown, and nothing for the others', () => {
  const shown = ENTRIES.flatMap(({ entries }) => entries).flatMap(({ label, shownIn }) =>
    shownIn === undefined ? [] : [[label, shownIn]],
  );
  expect(shown).toEqual([
    ['User pool clients', { entry: '/aws/cognito/user-pools', place: "a user pool's User pool clients page" }],
    ['Users', { entry: '/aws/cognito/user-pools', place: "a user pool's Users page" }],
  ]);
});

it("meets the area's entry rules with the folder's screens", () => {
  expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
});

it('gives User pools its screen, and no other entry one at its own path', () => {
  const built = ENTRIES.flatMap(({ entries }) => entries).filter(({ path }) =>
    entryHasScreen(screens, '/cognito', path),
  );
  expect(built.map(({ label }) => label)).toEqual(['User pools']);
});
