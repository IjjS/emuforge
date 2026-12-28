import type { ComponentType } from 'react';

import type { ScreenCrumbLink, ScreenNavigation, ScreenPageProps, ScreenParams, ServiceScreen } from '../../screens';
import { PREPARED_STATEMENTS_TITLE, WORK_GROUPS_TITLE } from './entries';
import { QueryExecutionPage } from './executions/detail';
import { QUERY_EXECUTIONS_TITLE, QueryExecutionsPage } from './executions/list';
import { CreateWorkGroupPage } from './group-form/create';
import { EditWorkGroupPage } from './group-form/edit';
import { CREATE_WORK_GROUP_TITLE, EDIT_WORK_GROUP_TITLE } from './group-form/titles';
import { WorkGroupPage } from './groups/detail';
import { WorkGroupsPage } from './groups/list';
import { CreateNamedQueryPage } from './named/create';
import { NamedQueryPage } from './named/detail';
import { EditNamedQueryPage } from './named/edit';
import { NamedQueriesPage } from './named/list';
import { CREATE_NAMED_QUERY_TITLE, EDIT_NAMED_QUERY_TITLE, NAMED_QUERIES_TITLE } from './named/titles';
import {
  ATHENA_PATH,
  editPattern,
  identityFrom,
  itemPath,
  itemPattern,
  listPath,
  NAMED_QUERIES_PATH,
  newPattern,
  PREPARED_STATEMENTS_PATH,
  QUERY_EXECUTIONS_PATH,
  WORK_GROUPS_PATH,
  workGroupFrom,
  type AthenaEntryPath,
} from './paths';
import { RUN_QUERY_TITLE } from './run/draft';
import { RunQueryPage } from './run/page';
import { CreatePreparedStatementPage } from './statements/create';
import { PreparedStatementPage } from './statements/detail';
import { EditPreparedStatementPage } from './statements/edit';
import { PreparedStatementsPage } from './statements/list';

type Page = ComponentType<ScreenPageProps>;

interface AthenaEntry {
  path: AthenaEntryPath;
  list: { title: string; Page: Page };
  create: { title: string; Page: Page };
  /** Titled by the resource's identity, or by `unnamed` when the address names none. */
  detail: { unnamed: string; Page: Page };
  /** Titled by `title` and the resource's identity, or by `unnamed`. */
  edit?: { title: string; unnamed: string; Page: Page };
}

function entryScreens({ path, list, create, detail, edit }: AthenaEntry): ServiceScreen[] {
  const navigation: ScreenNavigation = { header: { text: 'Athena', href: ATHENA_PATH }, activeHref: path };

  /** The work group an address is scoped to. Work groups themselves are in none. */
  const scopeOf = (query: URLSearchParams) => (path === WORK_GROUPS_PATH ? undefined : workGroupFrom(query));
  const listCrumb = (query: URLSearchParams): ScreenCrumbLink => ({
    text: list.title,
    href: listPath(path, scopeOf(query)),
  });
  /** What an address names. A statement is named with its work group, never by its name alone. */
  const named = (params: ScreenParams, query: URLSearchParams) =>
    path === PREPARED_STATEMENTS_PATH && !scopeOf(query) ? undefined : identityFrom(params);

  const detailTitle = (params: ScreenParams, query: URLSearchParams) => named(params, query) ?? detail.unnamed;

  const screens: ServiceScreen[] = [
    { paths: [path], title: list.title, crumbs: [{ text: list.title }], navigation, Page: list.Page },
    {
      paths: [newPattern(path)],
      title: create.title,
      crumbs: (_params, query) => [listCrumb(query), { text: create.title }],
      navigation,
      Page: create.Page,
    },
    {
      paths: [itemPattern(path)],
      title: detailTitle,
      crumbs: (params, query) => [listCrumb(query), { text: detailTitle(params, query) }],
      navigation,
      Page: detail.Page,
    },
  ];
  if (edit === undefined) return screens;

  // The last crumb is the whole title, as it is once the page has loaded and gives the title itself.
  const editTitle = (id: string | undefined) => (id === undefined ? edit.unnamed : `${edit.title} ${id}`);
  return [
    ...screens,
    {
      paths: [editPattern(path)],
      title: (params, query) => editTitle(named(params, query)),
      crumbs: (params, query) => {
        const id = named(params, query);
        const last = { text: editTitle(id) };
        return id === undefined
          ? [listCrumb(query), last]
          : [listCrumb(query), { text: id, href: itemPath(path, id, scopeOf(query)) }, last];
      },
      navigation,
      Page: edit.Page,
    },
  ];
}

const ATHENA_ENTRIES: readonly AthenaEntry[] = [
  {
    path: QUERY_EXECUTIONS_PATH,
    list: { title: QUERY_EXECUTIONS_TITLE, Page: QueryExecutionsPage },
    create: { title: RUN_QUERY_TITLE, Page: RunQueryPage },
    detail: { unnamed: 'Query execution', Page: QueryExecutionPage },
  },
  {
    path: WORK_GROUPS_PATH,
    list: { title: WORK_GROUPS_TITLE, Page: WorkGroupsPage },
    create: { title: CREATE_WORK_GROUP_TITLE, Page: CreateWorkGroupPage },
    detail: { unnamed: 'Work group', Page: WorkGroupPage },
    edit: { title: EDIT_WORK_GROUP_TITLE, unnamed: EDIT_WORK_GROUP_TITLE, Page: EditWorkGroupPage },
  },
  {
    path: NAMED_QUERIES_PATH,
    list: { title: NAMED_QUERIES_TITLE, Page: NamedQueriesPage },
    create: { title: CREATE_NAMED_QUERY_TITLE, Page: CreateNamedQueryPage },
    detail: { unnamed: 'Named query', Page: NamedQueryPage },
    edit: { title: EDIT_NAMED_QUERY_TITLE, unnamed: EDIT_NAMED_QUERY_TITLE, Page: EditNamedQueryPage },
  },
  {
    path: PREPARED_STATEMENTS_PATH,
    list: { title: PREPARED_STATEMENTS_TITLE, Page: PreparedStatementsPage },
    create: { title: 'Create prepared statement', Page: CreatePreparedStatementPage },
    detail: { unnamed: 'Prepared statement', Page: PreparedStatementPage },
    edit: { title: 'Edit prepared statement', unnamed: 'Prepared statement', Page: EditPreparedStatementPage },
  },
];

export const SCREENS: readonly ServiceScreen[] = ATHENA_ENTRIES.flatMap(entryScreens);
