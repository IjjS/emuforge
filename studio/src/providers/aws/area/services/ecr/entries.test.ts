import { expect, it } from 'vitest';

import { entryFaults } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

it('lists the five ECR resource kinds in one unnamed group', () => {
  expect(ENTRIES).toEqual([
    {
      entries: [
        { label: 'Repositories', path: '/aws/ecr/repositories', listedBy: 'DescribeRepositories' },
        {
          label: 'Images',
          path: '/aws/ecr/images',
          listedBy: 'ListImages',
          listedInside: '/aws/ecr/repositories',
          shownIn: { entry: '/aws/ecr/repositories', place: 'the Images section of a repository' },
        },
        {
          label: 'Pull through cache rules',
          path: '/aws/ecr/pull-through-cache-rules',
          listedBy: 'DescribePullThroughCacheRules',
        },
        {
          label: 'Pull time update exclusions',
          path: '/aws/ecr/pull-time-update-exclusions',
          listedBy: 'ListPullTimeUpdateExclusions',
        },
        {
          label: 'Repository creation templates',
          path: '/aws/ecr/repository-creation-templates',
          listedBy: 'DescribeRepositoryCreationTemplates',
        },
      ],
    },
  ]);
});

it('introduces repositories and the images they hold', () => {
  expect(INTRODUCTION).toBe('Repositories that hold container images, each image named by its digest and its tags.');
});

it('satisfies the area entry rules', () => {
  const screens = collectScreens([{ folder: 'ecr', screens: SCREENS }]);
  expect(entryFaults([{ folder: 'ecr', groups: ENTRIES }], screens)).toEqual([]);
});
