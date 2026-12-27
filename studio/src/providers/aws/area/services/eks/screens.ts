import type { ScreenNavigation, ServiceScreen } from '../../screens';
import {
  CLUSTER_PATH,
  clusterPath,
  CLUSTERS_PATH,
  CLUSTERS_TITLE,
  CREATE_CLUSTER_PATH,
  CREATE_CLUSTER_TITLE,
  EDIT_CLUSTER_PATH,
  EDIT_CLUSTER_TITLE,
  EKS_PATH,
  REGISTER_CLUSTER_PATH,
  REGISTER_CLUSTER_TITLE,
} from './contracts';
import { ClusterPage } from './pages/cluster-page';
import { ClustersPage } from './pages/clusters';
import { CreateClusterPage } from './pages/create-page';
import { EditClusterPage } from './pages/edit-page';
import { RegisterClusterPage } from './pages/register-page';
import { boundToTarget } from './queries';

const navigation: ScreenNavigation = { header: { text: 'EKS', href: EKS_PATH }, activeHref: CLUSTERS_PATH };
const clustersCrumb = { text: CLUSTERS_TITLE, href: CLUSTERS_PATH };

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CLUSTERS_PATH],
    title: CLUSTERS_TITLE,
    crumbs: [{ text: CLUSTERS_TITLE }],
    navigation,
    Page: boundToTarget(ClustersPage),
  },
  {
    paths: [CREATE_CLUSTER_PATH],
    title: CREATE_CLUSTER_TITLE,
    crumbs: [clustersCrumb, { text: CREATE_CLUSTER_TITLE }],
    navigation,
    Page: boundToTarget(CreateClusterPage),
  },
  {
    paths: [REGISTER_CLUSTER_PATH],
    title: REGISTER_CLUSTER_TITLE,
    crumbs: [clustersCrumb, { text: REGISTER_CLUSTER_TITLE }],
    navigation,
    Page: boundToTarget(RegisterClusterPage),
  },
  {
    paths: [CLUSTER_PATH],
    title: ({ name = '' }) => name,
    crumbs: ({ name = '' }) => [clustersCrumb, { text: name }],
    navigation,
    Page: boundToTarget(ClusterPage),
  },
  {
    paths: [EDIT_CLUSTER_PATH],
    title: ({ name = '' }) => `${EDIT_CLUSTER_TITLE} ${name}`,
    crumbs: ({ name = '' }) => [clustersCrumb, { text: name, href: clusterPath(name) }, { text: EDIT_CLUSTER_TITLE }],
    navigation,
    Page: boundToTarget(EditClusterPage),
  },
];
