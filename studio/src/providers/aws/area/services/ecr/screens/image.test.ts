import { expect, it } from 'vitest';

import { imagePath, repositoryPath } from '../paths';
import { IMAGE_SCREEN } from './image';
import { NAVIGATION } from './repositories';

it('titles the screen and builds crumbs from the decoded address', () => {
  const digest = 'sha256:aabb';
  const name = 'team/app.v2';
  const query = new URL(imagePath(name, digest), 'http://127.0.0.1').searchParams;
  expect(IMAGE_SCREEN.paths).toEqual(['/aws/ecr/repositories/image']);
  expect(IMAGE_SCREEN.title).toBeTypeOf('function');
  expect(IMAGE_SCREEN.crumbs).toBeTypeOf('function');
  if (typeof IMAGE_SCREEN.title !== 'function' || typeof IMAGE_SCREEN.crumbs !== 'function') {
    throw new Error('Expected address-based title and breadcrumbs');
  }
  expect(IMAGE_SCREEN.title({}, query)).toBe(digest);
  expect(IMAGE_SCREEN.title({}, new URLSearchParams())).toBe('Image');
  expect(IMAGE_SCREEN.crumbs({}, query)).toEqual([
    { text: 'Repositories', href: '/aws/ecr/repositories' },
    { text: name, href: repositoryPath(name) },
    { text: digest },
  ]);
  query.set('name', 'not a repository');
  expect(IMAGE_SCREEN.crumbs({}, query)).toEqual([
    { text: 'Repositories', href: '/aws/ecr/repositories' },
    { text: digest },
  ]);
});

it('keeps Repositories current in ECR navigation', () => {
  expect(IMAGE_SCREEN.navigation).toBe(NAVIGATION);
  expect(IMAGE_SCREEN.navigation?.activeHref).toBe('/aws/ecr/repositories');
});
