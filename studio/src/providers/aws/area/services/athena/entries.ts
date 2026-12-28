import type { EntryGroup } from '../../entries';
import {
  ATHENA_PATH,
  NAMED_QUERIES_PATH,
  PREPARED_STATEMENTS_PATH,
  QUERY_EXECUTIONS_PATH,
  WORK_GROUPS_PATH,
} from './paths';

export const INTRODUCTION = 'Run SQL, inspect results and manage reusable queries and work groups.';

export const WORK_GROUPS_TITLE = 'Work groups';
export const PREPARED_STATEMENTS_TITLE = 'Prepared statements';

const SESSIONS_PATH = `${ATHENA_PATH}/sessions`;

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: 'Query executions', path: QUERY_EXECUTIONS_PATH, listedBy: 'ListQueryExecutions' },
      { label: WORK_GROUPS_TITLE, path: WORK_GROUPS_PATH, listedBy: 'ListWorkGroups' },
      { label: 'Named queries', path: NAMED_QUERIES_PATH, listedBy: 'ListNamedQueries' },
      {
        label: PREPARED_STATEMENTS_TITLE,
        path: PREPARED_STATEMENTS_PATH,
        listedBy: 'ListPreparedStatements',
        listedInside: WORK_GROUPS_PATH,
      },
      {
        label: 'Calculation executions',
        path: `${ATHENA_PATH}/calculation-executions`,
        listedBy: 'ListCalculationExecutions',
        listedInside: SESSIONS_PATH,
      },
      {
        label: 'Capacity reservations',
        path: `${ATHENA_PATH}/capacity-reservations`,
        listedBy: 'ListCapacityReservations',
      },
      { label: 'Data catalogs', path: `${ATHENA_PATH}/data-catalogs`, listedBy: 'ListDataCatalogs' },
      {
        label: 'Notebook metadata',
        path: `${ATHENA_PATH}/notebook-metadata`,
        listedBy: 'ListNotebookMetadata',
        listedInside: WORK_GROUPS_PATH,
      },
      { label: 'Sessions', path: SESSIONS_PATH, listedBy: 'ListSessions', listedInside: WORK_GROUPS_PATH },
    ],
  },
];
