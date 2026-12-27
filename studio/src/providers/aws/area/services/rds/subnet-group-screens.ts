import type { ServiceScreen } from '../../screens';
import { CREATE_SUBNET_GROUP_PATH, CREATE_SUBNET_GROUP_TITLE, SUBNET_GROUPS_PATH, SUBNET_GROUPS_TITLE } from './format';
import { SUBNET_GROUPS_NAVIGATION } from './navigation';
import { SubnetGroupCreatePage } from './pages/subnet-group-create-page';
import { SubnetGroupsPage } from './pages/subnet-groups-page';

/** RDS's DB subnet group screens, which `screens.ts` collects; "DB subnet groups" active. */
export const SUBNET_GROUP_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [SUBNET_GROUPS_PATH],
    title: SUBNET_GROUPS_TITLE,
    crumbs: [{ text: SUBNET_GROUPS_TITLE }],
    navigation: SUBNET_GROUPS_NAVIGATION,
    Page: SubnetGroupsPage,
  },
  {
    paths: [CREATE_SUBNET_GROUP_PATH],
    title: CREATE_SUBNET_GROUP_TITLE,
    crumbs: [{ text: SUBNET_GROUPS_TITLE, href: SUBNET_GROUPS_PATH }, { text: CREATE_SUBNET_GROUP_TITLE }],
    navigation: SUBNET_GROUPS_NAVIGATION,
    Page: SubnetGroupCreatePage,
  },
];
