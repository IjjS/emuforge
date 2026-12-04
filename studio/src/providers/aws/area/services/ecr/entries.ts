import type { EntryGroup } from '../../entries';
import { ECR_PATH, REPOSITORIES_PATH } from './paths';

export const INTRODUCTION = 'Repositories that hold container images, each image named by its digest and its tags.';

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: 'Repositories', path: REPOSITORIES_PATH, listedBy: 'DescribeRepositories' },
      {
        label: 'Images',
        path: `${ECR_PATH}/images`,
        listedBy: 'ListImages',
        listedInside: REPOSITORIES_PATH,
        shownIn: { entry: REPOSITORIES_PATH, place: 'the Images section of a repository' },
      },
      {
        label: 'Pull through cache rules',
        path: `${ECR_PATH}/pull-through-cache-rules`,
        listedBy: 'DescribePullThroughCacheRules',
      },
      {
        label: 'Pull time update exclusions',
        path: `${ECR_PATH}/pull-time-update-exclusions`,
        listedBy: 'ListPullTimeUpdateExclusions',
      },
      {
        label: 'Repository creation templates',
        path: `${ECR_PATH}/repository-creation-templates`,
        listedBy: 'DescribeRepositoryCreationTemplates',
      },
    ],
  },
];
