import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { CLUSTERS_PATH, CLUSTERS_TITLE, EKS_PATH } from './contracts';
import { ClustersPage } from './pages/clusters';

const navigation: ScreenNavigation = { header: { text: 'EKS', href: EKS_PATH }, activeHref: CLUSTERS_PATH };

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CLUSTERS_PATH],
    title: CLUSTERS_TITLE,
    crumbs: [{ text: CLUSTERS_TITLE }],
    navigation,
    Page: ClustersPage,
  },
];
