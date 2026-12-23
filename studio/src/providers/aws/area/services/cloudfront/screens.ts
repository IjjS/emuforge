import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { DistributionPage } from './detail/distribution';
import { CreateDistributionPage, EditDistributionPage } from './editor/distribution/pages';
import { DistributionsPage } from './list/distributions';
import {
  CLOUDFRONT_PATH,
  CREATE_DISTRIBUTION_PATH,
  distributionPath,
  DISTRIBUTION_PATH,
  DISTRIBUTIONS_PATH,
  DISTRIBUTIONS_TITLE,
  EDIT_DISTRIBUTION_PATH,
} from './paths';

const navigation: ScreenNavigation = {
  header: { text: 'CloudFront', href: CLOUDFRONT_PATH },
  activeHref: DISTRIBUTIONS_PATH,
};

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
];
