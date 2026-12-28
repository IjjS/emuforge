import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../test/area-preload';
import { connectedTo, present, renderApp } from '../../../../../test/home-test-kit';
import { entryFaults } from '../../entries';
import { collectScreens, registryFaults } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import {
  ATHENA_PATH,
  editPath,
  itemPath,
  listPath,
  NAMED_QUERIES_PATH,
  newPath,
  PREPARED_STATEMENTS_PATH,
  QUERY_EXECUTIONS_PATH,
  WORK_GROUPS_PATH,
} from './paths';
import { SCREENS } from './screens';
import service from './service.json';
import { choiceField, FakeAthena, flashText, paged } from './shared/athena-kit.test';

await preloadArea(() => import('../../index'));

const LABEL = 'Amazon Athena';
const SESSIONS_PATH = `${ATHENA_PATH}/sessions`;

const BUILT = [
  ['Query executions', QUERY_EXECUTIONS_PATH, 'ListQueryExecutions', undefined],
  ['Work groups', WORK_GROUPS_PATH, 'ListWorkGroups', undefined],
  ['Named queries', NAMED_QUERIES_PATH, 'ListNamedQueries', undefined],
  ['Prepared statements', PREPARED_STATEMENTS_PATH, 'ListPreparedStatements', WORK_GROUPS_PATH],
] as const;

/** The entries without a screen, with where their pages lead: the parent that lists them, or the service. */
const UNBUILT = [
  ['Calculation executions', 'calculation-executions', 'ListCalculationExecutions', SESSIONS_PATH],
  ['Capacity reservations', 'capacity-reservations', 'ListCapacityReservations', undefined],
  ['Data catalogs', 'data-catalogs', 'ListDataCatalogs', undefined],
  ['Notebook metadata', 'notebook-metadata', 'ListNotebookMetadata', WORK_GROUPS_PATH],
  ['Sessions', 'sessions', 'ListSessions', WORK_GROUPS_PATH],
] as const;

const GROUP_NAMES = ['primary', 'a', '.', '..'];
const STATEMENT = 'Daily:Report';
const SQL = ' SELECT  1\n\tFROM t ';

let athena: FakeAthena;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  athena = new FakeAthena().install();
  athena.engine.healthAnswers = [connectedTo('local')];
  const { handlers } = athena;
  handlers.ListWorkGroups = paged('WorkGroups', [GROUP_NAMES.map((Name) => ({ Name, State: 'ENABLED' }))]);
  handlers.GetWorkGroup = ({ WorkGroup: Name }) =>
    Response.json({ WorkGroup: { Name, State: 'ENABLED', Configuration: {} } });
  handlers.GetCallerIdentity = () =>
    new Response(
      '<GetCallerIdentityResponse><GetCallerIdentityResult><Account>000000000000</Account></GetCallerIdentityResult></GetCallerIdentityResponse>',
    );
  handlers.ListTagsForResource = () => Response.json({ Tags: [] });
  handlers.ListQueryExecutions = () => Response.json({ QueryExecutionIds: [] });
  handlers.GetQueryExecution = ({ QueryExecutionId }) =>
    Response.json({ QueryExecution: { QueryExecutionId, WorkGroup: 'a', Status: { State: 'SUCCEEDED' } } });
  handlers.ListNamedQueries = () => Response.json({ NamedQueryIds: [] });
  handlers.GetNamedQuery = ({ NamedQueryId }) =>
    Response.json({
      NamedQuery: { NamedQueryId, Name: 'two  words', Database: 'sales', WorkGroup: 'a', QueryString: SQL },
    });
  handlers.ListPreparedStatements = () => Response.json({ PreparedStatements: [{ StatementName: STATEMENT }] });
  handlers.GetPreparedStatement = ({ StatementName, WorkGroup }) =>
    Response.json({ PreparedStatement: { StatementName, WorkGroupName: WorkGroup, QueryStatement: SQL } });
  handlers.ListDataCatalogs = paged('DataCatalogsSummary', [[{ CatalogName: 'AwsDataCatalog', Type: 'GLUE' }]]);
  handlers.ListDatabases = paged('DatabaseList', [[{ Name: 'default' }, { Name: 'sales' }]]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const crumbLinks = () =>
  present(createWrapper().findBreadcrumbGroup(), 'breadcrumbs')
    .findBreadcrumbLinks()
    .map((crumb) => crumb.getElement());
const crumbs = () => crumbLinks().map(({ textContent }) => textContent);
/** Follow the crumb before the last one. */
const goUp = () => act(async () => fireEvent.click(present(crumbLinks().at(-2), 'the crumb above')));
const navigation = () => present(createWrapper().findSideNavigation(), 'side navigation');
const activeEntry = () => navigation().findActiveLink()?.getElement();
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const line = () => screen.getAllByText('Local emulator, not AWS');
const notice = () =>
  createWrapper()
    .findAllAlerts()
    .map((alert) => alert.findHeader()?.getElement().textContent)
    .find((text) => text?.endsWith('in your local emulator'));
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => act(async () => fireEvent.click(button(name)));
const follow = async (name: string) => {
  const link = await screen.findByRole('link', { name });
  await act(async () => fireEvent.click(link));
};
const addressOf = ({ router }: ReturnType<typeof renderApp>) =>
  `${router.state.location.pathname}${router.state.location.search}`;
/** The requests about one resource. */
const identified = () => athena.sent.filter(({ operation }) => /^(Get(?!CallerIdentity)|ListTags)/.test(operation));

it('registers the service, its entries and the screens of the built ones', () => {
  expect(service).toEqual({ label: LABEL, crumb: 'Athena' });
  const folders = [{ folder: 'athena', screens: SCREENS }];
  expect(registryFaults(folders, () => true)).toEqual([]);
  expect(
    entryFaults([{ folder: 'athena', groups: ENTRIES, introduction: INTRODUCTION }], collectScreens(folders)),
  ).toEqual([]);
  expect(SCREENS.flatMap(({ paths }) => paths)).toEqual(
    BUILT.flatMap(([, path]) => [
      path,
      `${path}/new`,
      `${path}/item/{id}`,
      ...(path === QUERY_EXECUTIONS_PATH ? [] : [`${path}/item/{id}/edit`]),
    ]),
  );
  expect(ENTRIES).toEqual([
    {
      entries: [
        ...BUILT,
        ...UNBUILT.map(
          ([label, segment, listedBy, parent]) => [label, `${ATHENA_PATH}/${segment}`, listedBy, parent] as const,
        ),
      ].map(([label, path, listedBy, parent]) => ({
        label,
        path,
        listedBy,
        ...(parent !== undefined && { listedInside: parent }),
      })),
    },
  ]);
});

it('is found from the AWS index, and its landing page introduces it and reads nothing', async () => {
  renderApp('/aws');
  const services = await screen.findByRole('list', { name: 'Services' });
  fireEvent.click(within(services).getByRole('link', { name: LABEL }));
  await heading(LABEL);
  expect(INTRODUCTION).toBe('Run SQL, inspect results and manage reusable queries and work groups.');
  expect(screen.getByText(INTRODUCTION)).toBeInTheDocument();
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'Athena']);
  expect(line().length).toBeGreaterThan(0);
  expect(notice()).toBeUndefined();

  const links = navigation()
    .findAll('a')
    .map((link) => link.getElement())
    .filter((link) => link.getAttribute('href')?.startsWith(`${ATHENA_PATH}/`));
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    ...BUILT.map(([, path]) => path),
    ...UNBUILT.map(([, segment]) => `${ATHENA_PATH}/${segment}`),
  ]);
  links.forEach((link, index) => {
    if (index < BUILT.length) expect(link).not.toHaveAccessibleDescription('No screen yet');
    else expect(link).toHaveAccessibleDescription('No screen yet');
  });
  expect(athena.sent).toEqual([]);
});

it.each(UNBUILT)('says %s has no screen yet and reads nothing', async (label, segment, listedBy, parent) => {
  renderApp(`${ATHENA_PATH}/${segment}`);
  await heading(label);
  expect(screen.getByText('Studio has no screen for this yet.')).toBeInTheDocument();
  expect(screen.getByText(listedBy)).toBeInTheDocument();
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'Athena', label]);
  const [name, path] =
    parent === WORK_GROUPS_PATH
      ? ['Go to Work groups', WORK_GROUPS_PATH]
      : parent === SESSIONS_PATH
        ? ['Go to Sessions', SESSIONS_PATH]
        : ['Go to Athena', ATHENA_PATH];
  expect(screen.getByRole('link', { name })).toHaveAttribute('href', path);
  expect(notice()).toBeUndefined();
  expect(athena.sent).toEqual([]);
});

describe('each built page, opened by its address', () => {
  const executions = ['Query executions', listPath(QUERY_EXECUTIONS_PATH, 'a')] as const;
  const groups = ['Work groups', WORK_GROUPS_PATH] as const;
  const queries = ['Named queries', listPath(NAMED_QUERIES_PATH, 'a')] as const;
  const statements = ['Prepared statements', listPath(PREPARED_STATEMENTS_PATH, 'a')] as const;

  it.each([
    // Address, heading, the crumbs that lead somewhere, the last crumb and title.
    [listPath(QUERY_EXECUTIONS_PATH, 'a'), 'Query executions', [], 'Query executions'],
    [newPath(QUERY_EXECUTIONS_PATH, 'a'), 'Run query', [executions], 'Run query'],
    [itemPath(QUERY_EXECUTIONS_PATH, 'run-1', 'a'), 'run-1', [executions], 'run-1'],
    [listPath(WORK_GROUPS_PATH), 'Work groups', [], 'Work groups'],
    [newPath(WORK_GROUPS_PATH), 'Create work group', [groups], 'Create work group'],
    [itemPath(WORK_GROUPS_PATH, '..'), '..', [groups], '..'],
    [
      editPath(WORK_GROUPS_PATH, '..'),
      'Edit work group ..',
      [groups, ['..', itemPath(WORK_GROUPS_PATH, '..')]],
      'Edit work group ..',
    ],
    [listPath(NAMED_QUERIES_PATH, 'a'), 'Named queries', [], 'Named queries'],
    [newPath(NAMED_QUERIES_PATH, 'a'), 'Create named query', [queries], 'Create named query'],
    [itemPath(NAMED_QUERIES_PATH, 'q-1', 'a'), 'two\\u0020\\u0020words', [queries], 'two\\u0020\\u0020words'],
    [
      editPath(NAMED_QUERIES_PATH, 'q-1', 'a'),
      'Edit named query two\\u0020\\u0020words',
      [queries, ['q-1', itemPath(NAMED_QUERIES_PATH, 'q-1', 'a')]],
      'Edit named query two\\u0020\\u0020words',
    ],
    [listPath(PREPARED_STATEMENTS_PATH, 'a'), 'Prepared statements', [], 'Prepared statements'],
    [newPath(PREPARED_STATEMENTS_PATH, 'a'), 'Create prepared statement', [statements], 'Create prepared statement'],
    [itemPath(PREPARED_STATEMENTS_PATH, STATEMENT, 'a'), STATEMENT, [statements], STATEMENT],
    [
      editPath(PREPARED_STATEMENTS_PATH, STATEMENT, 'a'),
      `Edit prepared statement ${STATEMENT}`,
      [statements, [STATEMENT, itemPath(PREPARED_STATEMENTS_PATH, STATEMENT, 'a')]],
      `Edit prepared statement ${STATEMENT}`,
    ],
  ] as const)('%s', async (path, title, above, last) => {
    renderApp(path);
    await heading(title);
    const [label, entry] = present(
      BUILT.find(([, each]) => path.startsWith(each)),
      `the entry of ${path}`,
    );
    await waitFor(() => expect(notice()).toBe(`These ${label.toLowerCase()} are in your local emulator`));
    expect(line().length).toBeGreaterThan(0);
    expect(activeEntry()).toHaveAttribute('href', entry);
    await waitFor(() => expect(document.title).toBe(`${last} | EmuForge Studio`));
    expect(crumbs()).toEqual(['EmuForge', 'AWS', 'Athena', ...above.map(([text]) => text), last]);
    expect(
      crumbLinks()
        .slice(2, -1)
        .map((crumb) => crumb.getAttribute('href')),
    ).toEqual([ATHENA_PATH, ...above.map(([, href]) => href)]);
  });
});

describe('a link to one resource leads to it and back', () => {
  it.each(['.', '..'])('for the work group %s', async (name) => {
    const view = renderApp(WORK_GROUPS_PATH);
    await follow(name);
    await heading(name);
    await follow('Edit');
    await heading(`Edit work group ${name}`);
    expect(addressOf(view)).toBe(editPath(WORK_GROUPS_PATH, name));
    await waitFor(() => expect(document.title).toBe(`Edit work group ${name} | EmuForge Studio`));
    expect(new Set(athena.asks('GetWorkGroup').map(({ WorkGroup }) => WorkGroup))).toEqual(new Set([name]));
    await goUp();
    await heading(name);
    await goUp();
    await heading('Work groups');
    expect(addressOf(view)).toBe(WORK_GROUPS_PATH);
  });

  it('for a statement with a colon, in its group', async () => {
    const view = renderApp(listPath(PREPARED_STATEMENTS_PATH, '..'));
    await follow(STATEMENT);
    await heading(STATEMENT);
    await follow('Edit');
    await heading(`Edit prepared statement ${STATEMENT}`);
    expect(addressOf(view)).toBe(editPath(PREPARED_STATEMENTS_PATH, STATEMENT, '..'));
    for (const ask of athena.asks('GetPreparedStatement')) {
      expect(ask).toEqual({ StatementName: STATEMENT, WorkGroup: '..' });
    }
    await goUp();
    await heading(STATEMENT);
    await goUp();
    await heading('Prepared statements');
    expect(addressOf(view)).toBe(listPath(PREPARED_STATEMENTS_PATH, '..'));
  });
});

describe('an address that names nothing opens nothing', () => {
  it.each([
    [`${QUERY_EXECUTIONS_PATH}/item/run-1`, 'Query execution', 'Query execution'],
    [`${WORK_GROUPS_PATH}/item/a`, 'Work group', 'Work group'],
    [`${WORK_GROUPS_PATH}/item/v/edit`, 'Edit work group', 'Edit work group'],
    [`${NAMED_QUERIES_PATH}/item/q-1?workGroup=a`, 'Named query', 'Named query'],
    [`${NAMED_QUERIES_PATH}/item/q-1/edit`, 'Edit named query', 'Edit named query'],
    [`${PREPARED_STATEMENTS_PATH}/item/one?workGroup=a`, 'Prepared statement', 'Prepared statement'],
    // The name alone is not enough.
    [itemPath(PREPARED_STATEMENTS_PATH, STATEMENT), 'Prepared statement', 'Prepared statement'],
    [editPath(PREPARED_STATEMENTS_PATH, STATEMENT), 'Prepared statement', 'Prepared statement'],
  ])('%s', async (path, title, last) => {
    renderApp(path);
    await heading(title);
    const [label, entry] = present(
      BUILT.find(([, each]) => path.startsWith(each)),
      `the entry of ${path}`,
    );
    await waitFor(() => expect(notice()).toBe(`These ${label.toLowerCase()} are in your local emulator`));
    expect(crumbs()).toEqual(['EmuForge', 'AWS', 'Athena', label, last]);
    expect(document.title).toBe(`${last} | EmuForge Studio`);
    // The side navigation, the crumb and the page itself lead to the list, the last two in the group of the address.
    const scope = new URL(path, 'http://127.0.0.1').search;
    expect(crumbLinks().at(-2)).toHaveAttribute('href', `${entry}${scope}`);
    const links = screen.getAllByRole('link', { name: new RegExp(`${label}$`, 'i') });
    expect(links).toHaveLength(3);
    expect(links.at(-1)).toHaveAttribute('href', `${entry}${scope}`);
    expect(identified()).toEqual([]);
  });

  it('a statement in a group without a name', async () => {
    renderApp(itemPath(PREPARED_STATEMENTS_PATH, STATEMENT, ''));
    await heading('Prepared statement');
    expect(screen.queryByText(STATEMENT)).toBeNull();
    expect(identified()).toEqual([]);
  });

  it.each([
    [`${WORK_GROUPS_PATH}/item/v%E0%A4%A`, 'Page not found'],
    [`${QUERY_EXECUTIONS_PATH}/item/vrun-1/edit`, 'No screen yet'],
    [`${WORK_GROUPS_PATH}/a`, 'No screen yet'],
    [`${ATHENA_PATH}/unknown`, 'No screen yet'],
  ])('%s, which is no page of Athena', async (path, title) => {
    renderApp(path);
    await heading(title);
    expect(notice()).toBeUndefined();
    expect(athena.sent).toEqual([]);
  });
});

describe('SQL opened in the query editor', () => {
  const EDITOR = newPath(QUERY_EXECUTIONS_PATH, 'a');
  const control = (label: string) =>
    createWrapper()
      .findAllFormFields()
      .find((field) => field.findLabel()?.getElement().textContent === label)
      ?.findControl();
  const sqlArea = () => present(control('SQL')?.findTextarea() ?? null, 'the SQL');
  const sqlField = () => sqlArea().getTextareaValue();
  const isBlocked = () => {
    const review = button('Review query');
    return review.hasAttribute('disabled') || review.getAttribute('aria-disabled') === 'true';
  };

  it.each([
    ['a named query', itemPath(NAMED_QUERIES_PATH, 'q-1', 'a'), 'two\\u0020\\u0020words', SQL],
    ['a prepared statement', itemPath(PREPARED_STATEMENTS_PATH, STATEMENT, 'a'), STATEMENT, `EXECUTE "${STATEMENT}"`],
  ])('%s is there on that visit alone, and nothing runs', async (_what, path, title, sql) => {
    const view = renderApp(path);
    await heading(title);
    await screen.findByText('Hidden until you show it.');
    await press('Open in query editor');
    await heading('Run query');
    expect(addressOf(view)).toBe(EDITOR);
    expect(sqlField()).toBe(sql);
    await waitFor(() => expect(choiceField('Work group').shown()).toContain('a'));
    expect(flashText()).toContain('Query loaded into editor.');
    await waitFor(() => expect(isBlocked()).toBe(false));

    await act(() => view.router.navigate(path));
    await heading(title);
    await act(() => view.router.navigate(EDITOR));
    await heading('Run query');
    expect(sqlField()).toBe('');
    expect(flashText()).toBe('');
    expect(athena.asks('StartQueryExecution')).toEqual([]);
  });

  it('a named query whose database is not listed waits for one to be chosen', async () => {
    athena.handlers.ListDatabases = paged('DatabaseList', [[{ Name: 'default' }]]);
    renderApp(itemPath(NAMED_QUERIES_PATH, 'q-1', 'a'));
    await screen.findByText('Hidden until you show it.');
    await press('Open in query editor');
    expect((await screen.findAllByText('Choose a database for this query.')).length).toBeGreaterThan(0);
    await waitFor(() => expect(athena.asks('ListDatabases')).not.toEqual([]));
    expect(sqlField()).toBe(SQL);
    expect(document.body.textContent).toContain('sales');
    expect(isBlocked()).toBe(true);
    await press('Review query');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(athena.asks('StartQueryExecution')).toEqual([]);
  });

  describe('from a failed execution', () => {
    const QUERY = ' SELECT  secret_column\n\tFROM secret_table ';
    const PARAMETERS = ["'secret_b'", '1', "'secret_b'"];
    // The address names another group than the one the execution ran in.
    const DETAIL = itemPath(QUERY_EXECUTIONS_PATH, 'run-1', 'primary');
    const parameter = (at: number) =>
      control(`Parameter ${String(at)}`)
        ?.findInput()
        ?.getInputValue();
    const announced = () =>
      [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')]
        .map(({ textContent }) => textContent)
        .join('|');
    const stored = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);

    const failed = (returned: object) => {
      athena.handlers.GetQueryExecution = ({ QueryExecutionId }) =>
        Response.json({
          QueryExecution: {
            QueryExecutionId,
            WorkGroup: 'a',
            Query: QUERY,
            ResultConfiguration: { OutputLocation: 's3://earlier-results/' },
            Status: {
              State: 'FAILED',
              StateChangeReason: 'secret_table not found',
              AthenaError: { ErrorCategory: 2, ErrorMessage: 'secret_table not found' },
            },
            ...returned,
          },
        });
    };
    const isConcealed = async () => {
      await heading('run-1');
      await screen.findByText('The SQL stays hidden until you show it.');
      expect(document.body.innerHTML).not.toContain('secret');
    };
    /** The query is in the form alone: in no address, history entry, title, announcement or storage. */
    const isInFormAlone = ({ router }: ReturnType<typeof renderApp>) => {
      for (const place of [JSON.stringify(router.state.location), document.title, announced(), stored()]) {
        expect(place).not.toContain('secret');
      }
    };

    beforeEach(() => {
      athena.handlers.ListDataCatalogs = paged('DataCatalogsSummary', [
        [
          { CatalogName: 'AwsDataCatalog', Type: 'GLUE' },
          { CatalogName: 'away', Type: 'HIVE' },
        ],
      ]);
      athena.handlers.ListDatabases = (input, signal) =>
        paged('DatabaseList', [[{ Name: input.CatalogName === 'away' ? 'orders' : 'default' }]])(input, signal);
    });

    it('is an editable copy in its own group and context on that visit alone, and nothing runs', async () => {
      failed({ QueryExecutionContext: { Catalog: 'away', Database: 'orders' }, ExecutionParameters: PARAMETERS });
      const view = renderApp(DETAIL);
      await isConcealed();
      await press('Open in query editor');
      await heading('Run query');
      expect(addressOf(view)).toBe(EDITOR);
      expect(crumbLinks().at(-2)).toHaveAttribute('href', listPath(QUERY_EXECUTIONS_PATH, 'a'));
      expect(flashText()).toBe('Query loaded into editor.');
      expect(sqlField()).toBe(QUERY);
      expect([1, 2, 3, 4].map(parameter)).toEqual([...PARAMETERS, undefined]);
      await waitFor(() => expect(isBlocked()).toBe(false));
      expect(choiceField('Work group').shown()).toContain('a');
      expect(choiceField('Work group').shown()).not.toContain('primary');
      expect(choiceField('Data catalog').shown()).toContain('away');
      expect(choiceField('Database').shown()).toContain('orders');
      expect(document.body.textContent).not.toContain('not found');
      expect(document.body.innerHTML).not.toContain('earlier-results');
      isInFormAlone(view);
      await act(async () => sqlArea().setTextareaValue(`${QUERY}LIMIT 1`));
      expect(sqlField()).toBe(`${QUERY}LIMIT 1`);

      // On to the history of its group, then Back to the editor and Back again to the execution.
      await goUp();
      await heading('Query executions');
      expect(addressOf(view)).toBe(listPath(QUERY_EXECUTIONS_PATH, 'a'));
      await act(() => view.router.navigate(-1));
      await heading('Run query');
      expect(addressOf(view)).toBe(EDITOR);
      await waitFor(() => expect(isBlocked()).toBe(false));
      expect(sqlField()).toBe('');
      expect(parameter(1)).toBeUndefined();
      expect(screen.queryByText('Original database')).toBeNull();
      expect(choiceField('Data catalog').shown()).not.toContain('away');
      expect(flashText()).toBe('');
      expect(document.body.innerHTML).not.toContain('secret');

      await act(() => view.router.navigate(-1));
      await isConcealed();
      expect(addressOf(view)).toBe(DETAIL);
      expect(flashText()).toBe('');
      isInFormAlone(view);
      expect(athena.asks('StartQueryExecution')).toEqual([]);
    });

    it('is not brought back by going Back to the execution and forward again', async () => {
      failed({});
      const view = renderApp(DETAIL);
      await isConcealed();
      await press('Open in query editor');
      await heading('Run query');
      expect(sqlField()).toBe(QUERY);
      await act(() => view.router.navigate(-1));
      await isConcealed();
      await act(() => view.router.navigate(1));
      await heading('Run query');
      expect(addressOf(view)).toBe(EDITOR);
      expect(sqlField()).toBe('');
      expect(flashText()).toBe('');
      expect(athena.asks('StartQueryExecution')).toEqual([]);
    });

    it('gets no context and no parameters that its read did not return', async () => {
      failed({});
      renderApp(DETAIL);
      await isConcealed();
      await press('Open in query editor');
      await heading('Run query');
      expect(sqlField()).toBe(QUERY);
      await waitFor(() => expect(isBlocked()).toBe(false));
      expect(parameter(1)).toBeUndefined();
      expect(screen.queryByText('Original database')).toBeNull();
      expect(choiceField('Data catalog').shown()).not.toMatch(/AwsDataCatalog|away/);
      expect(choiceField('Database').isLocked()).toBe(true);
      expect(athena.asks('StartQueryExecution')).toEqual([]);
    });

    it('waits for a catalog when its database came without one, and takes none for granted', async () => {
      failed({ QueryExecutionContext: { Database: 'orders' } });
      renderApp(DETAIL);
      await isConcealed();
      await press('Open in query editor');
      const guidance = 'Choose a catalog to resolve this database or clear it.';
      expect((await screen.findAllByText(guidance)).length).toBeGreaterThan(0);
      expect(choiceField('Data catalog').shown()).not.toMatch(/AwsDataCatalog|away/);
      await waitFor(() => expect(choiceField('Work group').shown()).toContain('a'));
      expect(isBlocked()).toBe(true);
      await press('Review query');
      expect(screen.queryByRole('dialog')).toBeNull();
      await choiceField('Data catalog').choose('away');
      await waitFor(() => expect(isBlocked()).toBe(false));
      expect(choiceField('Database').shown()).toContain('orders');
      expect(athena.asks('StartQueryExecution')).toEqual([]);
    });
  });
});
