import type { ServiceScreen } from '../../screens';
import { CLUSTER_SCREENS } from './cluster-screens';
import { CREATE_SCREENS } from './create-screens';
import { DB_RESTORE_SCREENS } from './db-restore-screens';
import { DB_SNAPSHOT_SCREENS } from './db-snapshot-screens';
import { INSTANCE_PATTERN, INSTANCES_PATH, INSTANCES_TITLE } from './format';
import { INSTANCES_NAVIGATION } from './navigation';
import { InstanceListPage } from './pages/instance-list-page';
import { InstancePage } from './pages/instance-page';
import { PARAMETER_GROUP_SCREENS } from './parameter-group-screens';
import { SUBNET_GROUP_SCREENS } from './subnet-group-screens';

// RDS's screens, which the area collects (issue 573, design "Code layout and the cut"): the DB instance screens here,
// then those of the create forms, the DB clusters, the DB snapshots, the DB subnet groups and the parameter groups, each from
// its own file. An identifier in a path is one segment, decoded once by the area.

/** S1 and S3, the DB instances (tasks 1, 3). */
const INSTANCE_SCREENS: readonly ServiceScreen[] = [
  // S1: at its own path; the service's route is the landing page's.
  {
    paths: [INSTANCES_PATH],
    title: INSTANCES_TITLE,
    crumbs: [{ text: INSTANCES_TITLE }],
    navigation: INSTANCES_NAVIGATION,
    Page: InstanceListPage,
  },
  // S3: a DB instance, its crumb the identifier of the address.
  {
    paths: [INSTANCE_PATTERN],
    title: ({ id }) => id ?? '',
    crumbs: ({ id }) => [{ text: INSTANCES_TITLE, href: INSTANCES_PATH }, { text: id ?? '' }],
    navigation: INSTANCES_NAVIGATION,
    Page: InstancePage,
  },
];

export const SCREENS: readonly ServiceScreen[] = [
  ...INSTANCE_SCREENS,
  ...CREATE_SCREENS,
  ...CLUSTER_SCREENS,
  ...DB_SNAPSHOT_SCREENS,
  ...DB_RESTORE_SCREENS,
  ...SUBNET_GROUP_SCREENS,
  ...PARAMETER_GROUP_SCREENS,
];
