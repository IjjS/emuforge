import { expect, it } from 'vitest';

import { POLICY_SCREENS } from './policies';
import { NAVIGATION } from './repositories';

it.each([
  ['Edit repository policy', '/aws/ecr/repositories/policy', 'Repository policy'],
  ['Edit lifecycle policy', '/aws/ecr/repositories/lifecycle-policy', 'Lifecycle policy'],
])('registers %s with the ECR navigation and repository crumbs', (title, path, current) => {
  const entry = POLICY_SCREENS.find((item) => item.title === title);
  expect(entry?.paths).toEqual([path]);
  expect(entry?.navigation).toBe(NAVIGATION);
  expect(entry?.navigation?.activeHref).toBe('/aws/ecr/repositories');
  const crumbs = entry?.crumbs;
  if (typeof crumbs !== 'function') throw new Error('Expected crumbs to read the address');
  const list = { text: 'Repositories', href: '/aws/ecr/repositories' };
  expect(crumbs({}, new URLSearchParams('name=team%2Fapp'))).toEqual([
    list,
    { text: 'team/app', href: '/aws/ecr/repositories/detail?name=team%2Fapp' },
    { text: current },
  ]);
  for (const address of ['', 'name=Bad']) {
    expect(crumbs({}, new URLSearchParams(address))).toEqual([list, { text: current }]);
  }
});
