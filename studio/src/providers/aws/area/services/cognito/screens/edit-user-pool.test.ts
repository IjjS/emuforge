import { expect, it } from 'vitest';

import { areaPage } from '../../../area-page';
import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { cognitoNavigation } from '../navigation';

it('registers S4 at a pool\'s "edit" path with its crumbs, title and "User pools" current', () => {
  const page = areaPage('/aws/cognito/user-pools/us-east-1_abc123/edit');
  if (page.kind !== 'screen') throw new Error('S4 is not a screen');
  expect(page.params).toEqual({ pool_id: 'us-east-1_abc123' });
  expect(screenTitle(page.screen, page.params)).toBe('Edit user pool');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: 'us-east-1_abc123', href: '/aws/cognito/user-pools/us-east-1_abc123' },
    { text: 'Edit' },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});
