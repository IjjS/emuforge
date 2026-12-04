import { expect, it } from 'vitest';

import { FORM_SCREENS } from './forms';

it('registers Create repository with a link back to Repositories', () => {
  expect(FORM_SCREENS.find(({ title }) => title === 'Create repository')).toMatchObject({
    paths: ['/aws/ecr/repositories/create'],
    crumbs: [{ text: 'Repositories', href: '/aws/ecr/repositories' }, { text: 'Create repository' }],
  });
});

it('registers Edit repository with links to the list and the repository', () => {
  const edit = FORM_SCREENS.find(({ title }) => title === 'Edit repository');

  expect(edit?.paths).toEqual(['/aws/ecr/repositories/edit']);
  expect(edit?.crumbs).toBeTypeOf('function');
  if (typeof edit?.crumbs !== 'function') throw new Error('Expected edit crumbs to read the address');
  expect(edit.crumbs({}, new URLSearchParams('name=team%2Fapp'))).toEqual([
    { text: 'Repositories', href: '/aws/ecr/repositories' },
    { text: 'team/app', href: '/aws/ecr/repositories/detail?name=team%2Fapp' },
    { text: 'Edit' },
  ]);
});
