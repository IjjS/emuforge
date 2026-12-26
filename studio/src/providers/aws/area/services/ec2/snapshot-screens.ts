import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { VOLUMES_NAVIGATION } from './navigation';
import { CreateSnapshotPage } from './pages/create-snapshot-page';
import { SnapshotListPage } from './pages/snapshot-list-page';
import { CREATE_SNAPSHOT_PATH, SNAPSHOTS_PATH } from './snapshot-format';

const SNAPSHOTS_NAVIGATION: ScreenNavigation = { header: VOLUMES_NAVIGATION.header, activeHref: SNAPSHOTS_PATH };

export const snapshotScreens: readonly ServiceScreen[] = [
  {
    paths: [SNAPSHOTS_PATH],
    title: 'Snapshots',
    crumbs: [{ text: 'Snapshots' }],
    navigation: SNAPSHOTS_NAVIGATION,
    Page: SnapshotListPage,
  },
  {
    paths: [CREATE_SNAPSHOT_PATH],
    title: 'Create snapshot',
    crumbs: [{ text: 'Snapshots', href: SNAPSHOTS_PATH }, { text: 'Create snapshot' }],
    navigation: SNAPSHOTS_NAVIGATION,
    Page: CreateSnapshotPage,
  },
];
