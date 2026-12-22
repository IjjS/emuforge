import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { ClusterDetailPage } from './pages/cluster-detail';
import { ClusterListPage } from './pages/cluster-list';
import { CreateClusterPage } from './pages/create-cluster';
import { ModifyClusterPage } from './pages/modify-cluster';
import {
  CLUSTER_PATH,
  CLUSTERS_PATH,
  CREATE_CLUSTER_PATH,
  CREATE_CLUSTER_TITLE,
  ELASTICACHE_PATH,
  MODIFY_CLUSTER_PATH,
  MODIFY_CLUSTER_TITLE,
  clusterPath,
  clusterIdFromParam,
} from './paths';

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
    paths: [CREATE_CLUSTER_PATH],
    title: CREATE_CLUSTER_TITLE,
    crumbs: [{ text: 'Cache clusters', href: CLUSTERS_PATH }, { text: CREATE_CLUSTER_TITLE }],
    navigation: NAVIGATION,
    Page: CreateClusterPage,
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
  {
    paths: [MODIFY_CLUSTER_PATH],
    title: MODIFY_CLUSTER_TITLE,
    crumbs: ({ cluster_id }) => {
      const id = clusterIdFromParam(cluster_id);
      if (id === undefined) return [{ text: 'Cache clusters', href: CLUSTERS_PATH }, { text: MODIFY_CLUSTER_TITLE }];
      return [
        { text: 'Cache clusters', href: CLUSTERS_PATH },
        { text: id, href: clusterPath(id) },
        { text: MODIFY_CLUSTER_TITLE },
      ];
    },
    navigation: NAVIGATION,
    Page: ModifyClusterPage,
  },
];
