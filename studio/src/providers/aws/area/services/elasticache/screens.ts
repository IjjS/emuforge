import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { ClusterDetailPage } from './pages/cluster-detail';
import { ClusterListPage } from './pages/cluster-list';
import { CLUSTER_PATH, CLUSTERS_PATH, ELASTICACHE_PATH, clusterIdFromParam } from './paths';

const NAVIGATION: ScreenNavigation = {
  header: { text: 'ElastiCache', href: ELASTICACHE_PATH },
  activeHref: CLUSTERS_PATH,
};

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CLUSTERS_PATH],
    title: 'Cache clusters',
    crumbs: [{ text: 'Cache clusters' }],
    navigation: NAVIGATION,
    Page: ClusterListPage,
  },
  {
    paths: [CLUSTER_PATH],
    title: ({ cluster_id }) => clusterIdFromParam(cluster_id) ?? 'Cache cluster',
    crumbs: ({ cluster_id }) => [
      { text: 'Cache clusters', href: CLUSTERS_PATH },
      { text: clusterIdFromParam(cluster_id) ?? 'Cache cluster' },
    ],
    navigation: NAVIGATION,
    Page: ClusterDetailPage,
  },
];
