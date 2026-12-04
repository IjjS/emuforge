import { expect, it } from 'vitest';

import { FORM_SCREENS } from './forms';

it('registers Create repository with a link back to Repositories', () => {
  expect(FORM_SCREENS.find(({ title }) => title === 'Create repository')).toMatchObject({
    paths: ['/aws/ecr/repositories/create'],
    crumbs: [{ text: 'Repositories', href: '/aws/ecr/repositories' }, { text: 'Create repository' }],
  });
});
