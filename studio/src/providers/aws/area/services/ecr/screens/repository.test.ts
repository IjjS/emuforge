import { expect, it } from 'vitest';

import { REPOSITORY_SCREENS } from './repository';

it('registers the detail screen with the repository name in the title and the last crumb', () => {
  expect(REPOSITORY_SCREENS).toHaveLength(1);
  const screen = REPOSITORY_SCREENS[0];
  expect(screen?.paths).toEqual(['/aws/ecr/repositories/detail']);
  if (typeof screen?.title !== 'function' || typeof screen.crumbs !== 'function') {
    throw new Error('Expected a title and crumbs based on the address');
  }
  for (const [search, name] of [
    ['name=team/app', 'team/app'],
    ['', 'Repository'],
  ] as const) {
    const query = new URLSearchParams(search);
    expect(screen.title({}, query)).toBe(name);
    expect(screen.crumbs({}, query)).toEqual([{ text: 'Repositories', href: '/aws/ecr/repositories' }, { text: name }]);
  }
});
