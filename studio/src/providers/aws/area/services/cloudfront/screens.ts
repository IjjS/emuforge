import type { ScreenParams } from '../../screen-paths';
import type { ScreenCrumbs, ScreenNavigation, ServiceScreen } from '../../screens';
import { DistributionPage } from './detail/distribution';
import { CreateDistributionPage, EditDistributionPage } from './editor/distribution/pages';
import { CreateInvalidationPage } from './invalidations/create';
import { InvalidationPage } from './invalidations/detail';
import { InvalidationsPage } from './invalidations/list';
import { DistributionsPage } from './list/distributions';
import {
  CLOUDFRONT_PATH,
  CREATE_DISTRIBUTION_PATH,
  CREATE_INVALIDATION_PATH,
  distributionPath,
  DISTRIBUTION_PATH,
  DISTRIBUTIONS_PATH,
  DISTRIBUTIONS_TITLE,
  EDIT_DISTRIBUTION_PATH,
  INVALIDATION_PATH,
  invalidationsPath,
  INVALIDATIONS_PATH,
} from './paths';

const navigation: ScreenNavigation = {
  header: { text: 'CloudFront', href: CLOUDFRONT_PATH },
  activeHref: DISTRIBUTIONS_PATH,
};

function batchCrumbs({ id = '' }: ScreenParams, title?: string): ScreenCrumbs {
  const parents = [
    { text: DISTRIBUTIONS_TITLE, href: DISTRIBUTIONS_PATH },
    { text: id, href: distributionPath(id) },
  ] as const;
  return title === undefined
    ? [...parents, { text: 'Invalidations' }]
    : [...parents, { text: 'Invalidations', href: invalidationsPath(id) }, { text: title }];
}

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [DISTRIBUTIONS_PATH],
    title: DISTRIBUTIONS_TITLE,
    crumbs: [{ text: DISTRIBUTIONS_TITLE }],
    navigation,
    Page: DistributionsPage,
  },
  {
    paths: [CREATE_DISTRIBUTION_PATH],
    title: 'Create distribution',
    crumbs: [{ text: DISTRIBUTIONS_TITLE, href: DISTRIBUTIONS_PATH }, { text: 'Create distribution' }],
    navigation,
    Page: CreateDistributionPage,
  },
  {
    paths: [EDIT_DISTRIBUTION_PATH],
    title: 'Edit distribution',
    crumbs: ({ id }) => [
      { text: DISTRIBUTIONS_TITLE, href: DISTRIBUTIONS_PATH },
      { text: id ?? '', href: distributionPath(id ?? '') },
      { text: 'Edit distribution' },
    ],
    navigation,
    Page: EditDistributionPage,
  },
  {
    paths: [DISTRIBUTION_PATH],
    title: ({ id }) => id ?? '',
    crumbs: ({ id }) => [{ text: DISTRIBUTIONS_TITLE, href: DISTRIBUTIONS_PATH }, { text: id ?? '' }],
    navigation,
    Page: DistributionPage,
  },
  {
    paths: [INVALIDATIONS_PATH],
    title: 'Invalidations',
    crumbs: (params) => batchCrumbs(params),
    navigation,
    Page: InvalidationsPage,
  },
  {
    paths: [CREATE_INVALIDATION_PATH],
    title: 'Create invalidation',
    crumbs: (params) => batchCrumbs(params, 'Create invalidation'),
    navigation,
    Page: CreateInvalidationPage,
  },
  {
    paths: [INVALIDATION_PATH],
    title: ({ batch }) => batch ?? '',
    crumbs: (params) => batchCrumbs(params, params.batch ?? ''),
    navigation,
    Page: InvalidationPage,
  },
];
