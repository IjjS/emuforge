import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { WORK_GROUPS_TITLE } from './entries';
import { WorkGroupsPage } from './groups/list';
import { ATHENA_PATH, WORK_GROUPS_PATH, type AthenaEntryPath } from './paths';

const navigation = (activeHref: AthenaEntryPath): ScreenNavigation => ({
  header: { text: 'Athena', href: ATHENA_PATH },
  activeHref,
});

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [WORK_GROUPS_PATH],
    title: WORK_GROUPS_TITLE,
    crumbs: [{ text: WORK_GROUPS_TITLE }],
    navigation: navigation(WORK_GROUPS_PATH),
    Page: WorkGroupsPage,
  },
];
