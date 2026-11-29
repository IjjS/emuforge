import { expect, it } from 'vitest';

import { comparePatterns, matchingScreens, patternParams } from '../../screen-paths';
import type { AreaScreen } from '../../screens';
import {
  clientPath,
  clientsPath,
  createClientPath,
  createUserPath,
  CREATE_USER_POOL_PATH,
  editClientPath,
  editUserPoolPath,
  isClientId,
  isPoolId,
  PATTERNS,
  userPath,
  usernameFromSearch,
  userPoolPath,
  USER_POOLS_PATH,
  usersPath,
} from './paths';

const pool = 'us-east-1_abc123DEF';
const client = '4kd8s9fj2lq0';

it('writes the paths of S1 to S11 as the requirement gives them', () => {
  expect(USER_POOLS_PATH).toBe('/aws/cognito/user-pools');
  expect(CREATE_USER_POOL_PATH).toBe('/aws/cognito/user-pools/create');
  expect(userPoolPath(pool)).toBe(`/aws/cognito/user-pools/${pool}`);
  expect(editUserPoolPath(pool)).toBe(`/aws/cognito/user-pools/${pool}/edit`);
  expect(usersPath(pool)).toBe(`/aws/cognito/user-pools/${pool}/users`);
  expect(createUserPath(pool)).toBe(`/aws/cognito/user-pools/${pool}/users/create`);
  expect(userPath(pool, 'alice')).toBe(`/aws/cognito/user-pools/${pool}/users/user?username=alice`);
  expect(clientsPath(pool)).toBe(`/aws/cognito/user-pools/${pool}/clients`);
  expect(createClientPath(pool)).toBe(`/aws/cognito/user-pools/${pool}/clients/create`);
  expect(clientPath(pool, client)).toBe(`/aws/cognito/user-pools/${pool}/clients/${client}`);
  expect(editClientPath(pool, client)).toBe(`/aws/cognito/user-pools/${pool}/clients/${client}/edit`);
});

it('writes a pool id and a client id as one path segment each', () => {
  const address = new URL(editClientPath('a/b c', 'x/y'), 'http://127.0.0.1');
  const params = patternParams(PATTERNS.editClient, address.pathname);
  expect(params).toEqual({ pool_id: 'a/b c', client_id: 'x/y' });
});

it.each(['a/b?c#d%e', '..', 'é', '한글', 'a+b@example.com', ' two  spaces '])(
  'writes the username %j only in the query and reads it back unchanged',
  (username) => {
    const address = new URL(userPath(pool, username), 'http://127.0.0.1');
    expect(address.pathname).toBe(`/aws/cognito/user-pools/${pool}/users/user`);
    expect([...address.searchParams.keys()]).toEqual(['username']);
    expect(usernameFromSearch(address.search)).toBe(username);
    expect(usernameFromSearch(address.searchParams)).toBe(username);
  },
);

it.each(['', '?other=x', '?username='])('reads no username from %j', (search) => {
  expect(usernameFromSearch(search)).toBeUndefined();
});

it.each(['us-east-1_abc123DEF', 'x_y'])('takes %j as of the form of a pool id', (text) => {
  expect(isPoolId(text)).toBe(true);
});

it.each(['create', 'us-east-1_', 'a b_c', 'a_b/c', ''])('takes %j as not of the form of a pool id', (text) => {
  expect(isPoolId(text)).toBe(false);
});

it.each(['a', 'abc+DEF_123', 'x'.repeat(128)])('takes %j as of the form of a client id', (text) => {
  expect(isClientId(text)).toBe(true);
});

it.each(['a b', 'a/b', '', 'x'.repeat(129)])('takes %j as not of the form of a client id', (text) => {
  expect(isClientId(text)).toBe(false);
});

const screens: AreaScreen[] = Object.entries(PATTERNS).map(([name, pattern]) => ({
  service: '/cognito',
  paths: [pattern],
  title: name,
  crumbs: [{ text: name }],
  navigation: { header: { text: 'Cognito', href: '/aws/cognito' }, activeHref: USER_POOLS_PATH },
  Page: () => null,
}));

/** The screen the area opens at `pathname`: of those matching, the one with a literal segment first. */
function screenAt(pathname: string): string | undefined {
  const [match] = matchingScreens(screens, '/cognito', pathname).sort((a, b) =>
    comparePatterns(a.pattern, b.pattern),
  );
  return match?.screen.title as string | undefined;
}

it('reads create, users, clients, user and edit as the literal screens, never as an id', () => {
  const addresses: [string, keyof typeof PATTERNS][] = [
    [USER_POOLS_PATH, 'userPools'],
    [CREATE_USER_POOL_PATH, 'createUserPool'],
    [userPoolPath(pool), 'userPool'],
    [editUserPoolPath(pool), 'editUserPool'],
    [usersPath(pool), 'users'],
    [createUserPath(pool), 'createUser'],
    [new URL(userPath(pool, 'alice'), 'http://127.0.0.1').pathname, 'user'],
    [clientsPath(pool), 'clients'],
    [createClientPath(pool), 'createClient'],
    [clientPath(pool, client), 'client'],
    [editClientPath(pool, client), 'editClient'],
  ];
  for (const [address, screen] of addresses) {
    expect(screenAt(address), address).toBe(screen);
  }
});
