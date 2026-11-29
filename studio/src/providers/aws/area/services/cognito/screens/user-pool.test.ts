import { expect, it } from 'vitest';

import { areaPage } from '../../../area-page';
import { screenCrumbs, screenTitle } from '../../../screen-paths';
import { cognitoNavigation } from '../navigation';

it('registers S2 at its path with its crumbs, title and "User pools" current', () => {
  const page = areaPage('/aws/cognito/user-pools/create');
  if (page.kind !== 'screen') throw new Error('S2 is not a screen');
  expect(screenTitle(page.screen, page.params)).toBe('Create user pool');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'User pools', href: '/aws/cognito/user-pools' },
    { text: 'Create user pool' },
  ]);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});

it('registers S3 at a pool\'s path, which "create" does not take, with its crumbs and "User pools" current', () => {
  const page = areaPage('/aws/cognito/user-pools/us-east-1_abc123');
  if (page.kind !== 'screen') throw new Error('S3 is not a screen');
  expect(page.params).toEqual({ pool_id: 'us-east-1_abc123' });
  expect(screenTitle(page.screen, page.params)).toBe('us-east-1_abc123');
  expect(screenCrumbs(page.screen, page.params).map(({ text }) => text)).toEqual(['User pools', 'us-east-1_abc123']);
  expect(page.navigation).toMatchObject(cognitoNavigation());
});
