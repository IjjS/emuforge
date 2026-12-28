import type { ServiceScreen } from '../../screens';
import { DB_SNAPSHOTS_PATH, DB_SNAPSHOTS_TITLE } from './format';
import { DB_SNAPSHOTS_NAVIGATION } from './navigation';
import { DbSnapshotsPage } from './pages/db-snapshots-page';

/** RDS's DB snapshot screens, which `screens.ts` collects; "DB snapshots" active. */
export const DB_SNAPSHOT_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [DB_SNAPSHOTS_PATH],
    title: DB_SNAPSHOTS_TITLE,
    crumbs: [{ text: DB_SNAPSHOTS_TITLE }],
    navigation: DB_SNAPSHOTS_NAVIGATION,
    Page: DbSnapshotsPage,
  },
];
