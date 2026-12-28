import type { ServiceScreen } from '../../screens';
import {
  DB_SNAPSHOTS_PATH,
  DB_SNAPSHOTS_TITLE,
  RESTORE_DB_SNAPSHOT_PATTERN,
  RESTORE_DB_SNAPSHOT_TITLE,
} from './format';
import { DB_SNAPSHOTS_NAVIGATION } from './navigation';
import { DbRestorePage } from './pages/db-restore-page';

/** The restore of a DB snapshot, below its list; "DB snapshots" active. */
export const DB_RESTORE_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [RESTORE_DB_SNAPSHOT_PATTERN],
    title: RESTORE_DB_SNAPSHOT_TITLE,
    crumbs: [{ text: DB_SNAPSHOTS_TITLE, href: DB_SNAPSHOTS_PATH }, { text: RESTORE_DB_SNAPSHOT_TITLE }],
    navigation: DB_SNAPSHOTS_NAVIGATION,
    Page: DbRestorePage,
  },
];
