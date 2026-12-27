import type { ScreenNavigation } from '../../screens';
import {
  CLUSTER_PARAMETER_GROUPS_PATH,
  CLUSTERS_PATH,
  DB_SNAPSHOTS_PATH,
  INSTANCES_PATH,
  PARAMETER_GROUPS_PATH,
  RDS_PATH,
  SUBNET_GROUPS_PATH,
} from './format';

// RDS's side navigation (issue 573, requirement "Screens, routes, layer"): the header "RDS" and the active
// entry of each screen.

const HEADER: ScreenNavigation['header'] = { text: 'RDS', href: RDS_PATH };

/** The navigation of the DB instance screens (S1 to S3): "DB instances" active. */
export const INSTANCES_NAVIGATION: ScreenNavigation = { header: HEADER, activeHref: INSTANCES_PATH };

/** The navigation of the DB cluster screens (S4 to S7): "DB clusters" active. */
export const CLUSTERS_NAVIGATION: ScreenNavigation = { header: HEADER, activeHref: CLUSTERS_PATH };

/** The navigation of the DB snapshot screens: "DB snapshots" active. */
export const DB_SNAPSHOTS_NAVIGATION: ScreenNavigation = { header: HEADER, activeHref: DB_SNAPSHOTS_PATH };

/** The navigation of the DB subnet group screens: "DB subnet groups" active. */
export const SUBNET_GROUPS_NAVIGATION: ScreenNavigation = { header: HEADER, activeHref: SUBNET_GROUPS_PATH };

/** The navigation of the DB parameter group screens: "DB parameter groups" active. */
export const PARAMETER_GROUPS_NAVIGATION: ScreenNavigation = { header: HEADER, activeHref: PARAMETER_GROUPS_PATH };

/** The navigation of the DB cluster parameter group screens: "DB cluster parameter groups" active. */
export const CLUSTER_PARAMETER_GROUPS_NAVIGATION: ScreenNavigation = {
  header: HEADER,
  activeHref: CLUSTER_PARAMETER_GROUPS_PATH,
};
