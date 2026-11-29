import { expect, it } from 'vitest';

import { areaPage } from '../../../area-page';
import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { cognitoNavigation } from '../navigation';

const POOL = 'us-east-1_abc123';

function screenAt(path: string) {
  const page = areaPage(path);
  if (page.kind !== 'screen') throw new Error(`${path} is not a screen`);
  return page;
}

it('registers S8 with its crumbs, title and "User pools" current', () => {
  const page = screenAt(`/aws/cognito/user-pools/${POOL}/clients`);
  expect(page.params).toEqual({ pool_id: POOL });
  expect(screenTitle(page.screen, page.params)).toBe('User pool clients');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: POOL, href: `/aws/cognito/user-pools/${POOL}` },
    { text: 'User pool clients' },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});

it('registers S9 at "create", which no client id takes', () => {
  const page = screenAt(`/aws/cognito/user-pools/${POOL}/clients/create`);
  expect(screenTitle(page.screen, page.params)).toBe('Create user pool client');
  expect(screenCrumbs(page.screen, page.params).map(({ text }) => text)).toEqual([
    'User pools',
    POOL,
    'User pool clients',
    'Create user pool client',
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});

it('registers S10 at a client id, with the pool and the clients as links in its crumbs', () => {
  const page = screenAt(`/aws/cognito/user-pools/${POOL}/clients/abc123`);
  expect(page.params).toEqual({ pool_id: POOL, client_id: 'abc123' });
  expect(screenTitle(page.screen, page.params)).toBe('abc123');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: POOL, href: `/aws/cognito/user-pools/${POOL}` },
    { text: 'User pool clients', href: `/aws/cognito/user-pools/${POOL}/clients` },
    { text: 'abc123', href: `/aws/cognito/user-pools/${POOL}/clients/abc123` },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});
