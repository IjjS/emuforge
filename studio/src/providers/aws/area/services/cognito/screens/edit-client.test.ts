import { expect, it } from 'vitest';

import { areaPage } from '../../../area-page';
import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { cognitoNavigation } from '../navigation';

const POOL = 'us-east-1_abc123';
const CLIENT = '1a2b3c4d5e6f7a8b9c0d1e2f3a';

it('registers S11 at a client\'s "edit" path with its crumbs, title and "User pools" current', () => {
  const page = areaPage(`/aws/cognito/user-pools/${POOL}/clients/${CLIENT}/edit`);
  if (page.kind !== 'screen') throw new Error('S11 is not a screen');
  expect(page.params).toEqual({ pool_id: POOL, client_id: CLIENT });
  expect(screenTitle(page.screen, page.params)).toBe('Edit user pool client');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: POOL, href: `/aws/cognito/user-pools/${POOL}` },
    { text: 'User pool clients', href: `/aws/cognito/user-pools/${POOL}/clients` },
    { text: CLIENT, href: `/aws/cognito/user-pools/${POOL}/clients/${CLIENT}` },
    { text: 'Edit' },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});
