import { expect, it } from 'vitest';

import { areaPage } from '../../../area-page';
import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { cognitoNavigation } from '../navigation';

it('registers S7 at a pool\'s users/user path, which "users" and "user" take before an id, titled and crumbed by the username of its query', () => {
  const page = areaPage('/aws/cognito/user-pools/us-east-1_abc123/users/user');
  if (page.kind !== 'screen') throw new Error('S7 is not a screen');
  expect(page.params).toEqual({ pool_id: 'us-east-1_abc123' });
  const query = new URLSearchParams({ username: 'a/b?c#d%e' });
  expect(screenTitle(page.screen, page.params, query)).toBe('a/b?c#d%e');
  expect(screenCrumbs(page.screen, page.params, query)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: 'us-east-1_abc123', href: '/aws/cognito/user-pools/us-east-1_abc123' },
    { text: 'Users', href: '/aws/cognito/user-pools/us-east-1_abc123/users' },
    { text: 'a/b?c#d%e' },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});

it('titles S7 "User" when the address gives no username', () => {
  const page = areaPage('/aws/cognito/user-pools/us-east-1_abc123/users/user');
  if (page.kind !== 'screen') throw new Error('S7 is not a screen');
  expect(screenTitle(page.screen, page.params)).toBe('User');
});
