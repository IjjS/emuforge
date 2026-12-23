import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { DistributionsPage } from './list/distributions';
import { CLOUDFRONT_PATH, DISTRIBUTIONS_PATH, DISTRIBUTIONS_TITLE } from './paths';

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
];
