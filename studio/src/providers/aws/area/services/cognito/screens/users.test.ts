import { expect, it } from 'vitest';

import { areaPage } from '../../../area-page';
import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { cognitoNavigation } from '../navigation';

it('registers S5 at a pool\'s users path with its crumbs, title and "User pools" current', () => {
  const page = areaPage('/aws/cognito/user-pools/us-east-1_abc123/users');
  if (page.kind !== 'screen') throw new Error('S5 is not a screen');
  expect(page.params).toEqual({ pool_id: 'us-east-1_abc123' });
  expect(screenTitle(page.screen, page.params)).toBe('Users');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: 'us-east-1_abc123', href: '/aws/cognito/user-pools/us-east-1_abc123' },
    { text: 'Users' },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});

it('registers S6 at its path, which "create" takes before an id, with its crumbs and title', () => {
  const page = areaPage('/aws/cognito/user-pools/us-east-1_abc123/users/create');
  if (page.kind !== 'screen') throw new Error('S6 is not a screen');
  expect(screenTitle(page.screen, page.params)).toBe('Create user');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: 'us-east-1_abc123', href: '/aws/cognito/user-pools/us-east-1_abc123' },
    { text: 'Users', href: '/aws/cognito/user-pools/us-east-1_abc123/users' },
    { text: 'Create user' },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});
