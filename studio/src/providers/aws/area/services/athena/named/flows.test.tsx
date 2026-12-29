import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { PageTitleContext } from '../../../components/page-resources';
import { matchesPattern, patternParams } from '../../../screen-paths';
import {
  editPath,
  editPattern,
  itemPath,
  itemPattern,
  listPath,
  NAMED_QUERIES_PATH,
  newPath,
  newPattern,
  QUERY_EXECUTIONS_PATH,
} from '../paths';
import {
  choiceField,
  FakeAthena,
  flashText,
  paged,
  refused,
  renderAthena,
  type Input,
  type Pages,
} from '../shared/athena-kit.test';
import { useAthenaPage } from '../shared/visit';
import { AthenaVisit } from '../shared/athena-visit';
import { CreateNamedQueryPage } from './create';
import { NamedQueryPage } from './detail';
import { EditNamedQueryPage } from './edit';
import { NamedQueriesPage } from './list';

const GROUPS = 'ListWorkGroups';
const DATABASES = 'ListDatabases';
const LIST = 'ListNamedQueries';
const BATCH = 'BatchGetNamedQuery';
const GET = 'GetNamedQuery';
const CREATE = 'CreateNamedQuery';
const UPDATE = 'UpdateNamedQuery';
const DELETE = 'DeleteNamedQuery';

const LIST_A = listPath(NAMED_QUERIES_PATH, 'a');
const LIST_B = listPath(NAMED_QUERIES_PATH, 'b');
const NEW_A = newPath(NAMED_QUERIES_PATH, 'a');
const ONE = itemPath(NAMED_QUERIES_PATH, 'q-1', 'a');
const TWO = itemPath(NAMED_QUERIES_PATH, 'q-2', 'a');
const EDIT_ONE = editPath(NAMED_QUERIES_PATH, 'q-1', 'a');

const SQL = 'SELECT  secret_column\n  FROM t ';

const query = (NamedQueryId: string, more: Input = {}): Input => ({
  NamedQueryId,
  Name: `name of ${NamedQueryId}`,
  Database: 'sales',
  WorkGroup: 'a',
  QueryString: SQL,
  ...more,
});

/** The editor's place: what it was handed, as s4's page takes it. */
function Editor() {
  const { draft } = useAthenaPage().visit;
  return <output>{JSON.stringify(draft)}</output>;
}

const pages: Pages = ({ pathname, connection }) => {
  const at = (pattern: string) => (matchesPattern(pattern, pathname) ? patternParams(pattern, pathname) : undefined);
  const edit = at(editPattern(NAMED_QUERIES_PATH));
  const item = at(itemPattern(NAMED_QUERIES_PATH));
  if (pathname === NAMED_QUERIES_PATH) return <NamedQueriesPage connection={connection} />;
  if (pathname === newPattern(NAMED_QUERIES_PATH)) return <CreateNamedQueryPage connection={connection} />;
  if (edit !== undefined) return <EditNamedQueryPage connection={connection} params={edit} />;
  if (item !== undefined) return <NamedQueryPage connection={connection} params={item} />;
  if (pathname === newPattern(QUERY_EXECUTIONS_PATH)) {
    return (
      <AthenaVisit connection={connection}>
        <Editor />
      </AthenaVisit>
    );
  }
  return <p>Elsewhere</p>;
};

let athena: FakeAthena;

/** Play the lists of `a`, in pages of IDs, with a summary for each ID, given back in the reverse order. */
function lists(...idPages: string[][]) {
  athena.handlers[LIST] = (input, signal) =>
    input.WorkGroup === 'a'
      ? paged('NamedQueryIds', idPages as unknown as Input[][])(input, signal)
      : Response.json({ NamedQueryIds: [] });
}
const holds = (...all: Input[]) => {
  athena.handlers[GET] = ({ NamedQueryId: id }) => {
    const NamedQuery = all.find((each) => each.NamedQueryId === id);
    return NamedQuery === undefined
      ? refused('InvalidRequestException', `NamedQuery: ${String(id)} does not exist`)
      : Response.json({ NamedQuery });
  };
};

beforeEach(() => {
  athena = new FakeAthena().install();
  athena.handlers[GROUPS] = paged('WorkGroups', [[{ Name: 'primary' }, { Name: 'a' }, { Name: 'b' }]]);
  athena.handlers[DATABASES] = paged('DatabaseList', [[{ Name: 'default' }], [{ Name: 'sales', Description: 'Sold' }]]);
  athena.handlers[BATCH] = ({ NamedQueryIds: ids }) =>
    Response.json({ NamedQueries: (ids as string[]).map((id) => query(id)).reverse(), UnprocessedNamedQueryIds: [] });
  lists(['q-1']);
  holds(query('q-1', { Description: 'first' }), query('q-2'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const open = (path: string) => renderAthena(athena, path, pages);
const says = (text: string | RegExp) => screen.findByText(text);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => act(async () => fireEvent.click(button(name)));
const follow = (name: string) => act(async () => fireEvent.click(screen.getByRole('link', { name })));
const isOff = (name: string) => {
  const element = button(name);
  return element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';
};
const pageText = () => document.body.textContent;
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

const table = () => present(createWrapper().findTable(), 'the table');
const rows = () =>
  table()
    .findRows()
    .map((row) => [...row.getElement().children].map(({ textContent }) => textContent));
const links = () =>
  table()
    .findRows()
    .map((row) => row.findAll('a').map((link) => link.getElement().getAttribute('href')));
const listsIds = (...ids: string[]) => waitFor(() => expect(rows().map(([, id]) => id)).toEqual(ids));

const choosePageSize = async (size: number) => {
  const preferences = present(createWrapper().findCollectionPreferences(), 'the preferences');
  await act(async () => preferences.findTriggerButton().click());
  const modal = present(preferences.findModal(), 'the dialog');
  const sizes = present(modal.findPageSizePreference(), 'the page sizes').findOptions();
  const wanted = sizes.map((each) => each.findNativeInput()).find((input) => input.getElement().value === String(size));
  await act(async () => present(wanted, `the page size ${String(size)}`).click());
  await act(async () => present(modal.findConfirmButton(), 'Confirm').click());
};

const formField = (label: string) =>
  present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    `field ${label}`,
  );
const errorOf = (label: string) => formField(label).findError()?.getElement().textContent;
const inputOf = (label: string) =>
  present(
    formField(label).getElement().querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea'),
    `input ${label}`,
  );
const enter = (label: string, value: string) =>
  act(async () => fireEvent.change(inputOf(label), { target: { value } }));
const DESCRIPTION = 'Description - optional';

const dialog = () => createWrapper().findModal();
const inDialog = (text: string) => {
  const { textContent } = present(dialog(), 'the dialog').getElement();
  expect(textContent).toContain(text);
};
const answer = (text: string) =>
  act(async () => {
    const buttons = present(dialog(), 'the dialog').findFooter()?.findAllButtons() ?? [];
    present(
      buttons.find((each) => each.getElement().textContent === text),
      text,
    ).click();
  });
const typeInDialog = (value: string) =>
  act(async () => {
    const typed = present(dialog()?.getElement().querySelector('input') ?? null, 'the confirmation');
    fireEvent.change(typed, { target: { value } });
  });

const notImplemented = () => refused('NotImplemented', 'Not implemented.', 501);

/** Every failure a request can end with, and what a page says of it. */
const NO_ENGINE = () => Promise.reject<Response>(new TypeError('Failed to fetch'));
const READ_FAILURES: [string, () => Response | Promise<Response>, RegExp][] = [
  [
    'refusal',
    () => refused('InvalidRequestException', 'Not now.'),
    /Could not load .*InvalidRequestException: Not now\./,
  ],
  ['denial', () => refused('AccessDeniedException', 'No permission.'), /Access denied.* was refused: No permission\./],
  ['silent emulator', () => refused('EmulatorUnavailable', 'Refused.', 502), /The emulator did not answer/],
  ['silent engine', NO_ENGINE, /The EmuForge engine at .* did not answer/],
];

describe('the Named queries list', () => {
  it('goes through one group both ways, and asks for the details of each page in its order', async () => {
    lists(['q-3', 'q-1'], ['q-2']);
    open(LIST_A);
    await listsIds('q-3', 'q-1');
    await waitFor(() => expect(rows()[0]?.[0]).toBe('name of q-3'));
    await press('Next page');
    await listsIds('q-2');
    await press('Previous page');
    await listsIds('q-3', 'q-1');
    const first = { WorkGroup: 'a', MaxResults: 25 };
    expect(athena.asks(LIST)).toEqual([first, { ...first, NextToken: 't1' }, first]);
    await waitFor(() =>
      expect(athena.asks(BATCH)).toEqual([
        { NamedQueryIds: ['q-3', 'q-1'] },
        { NamedQueryIds: ['q-2'] },
        { NamedQueryIds: ['q-3', 'q-1'] },
      ]),
    );
  });

  it('starts again with the page size chosen', async () => {
    lists(['q-1'], ['q-2']);
    open(LIST_A);
    await listsIds('q-1');
    await press('Next page');
    await listsIds('q-2');
    await choosePageSize(50);
    await listsIds('q-1');
    expect(athena.asks(LIST).at(-1)).toEqual({ WorkGroup: 'a', MaxResults: 50 });
  });

  it('links queries of one name by their IDs, shows why an ID has no details, and no SQL', async () => {
    lists(['q-1', 'gone', 'q-2', 'unsaid']);
    athena.handlers[BATCH] = () =>
      Response.json({
        NamedQueries: [
          query('q-2', { Name: 'same', Description: 'two  spaces' }),
          query('q-1', { Name: 'same', Database: 'default' }),
        ],
        UnprocessedNamedQueryIds: [
          { NamedQueryId: 'gone', ErrorCode: 'NAMED_QUERY_NOT_FOUND', ErrorMessage: 'It was not found' },
        ],
      });
    open(LIST_A);
    await listsIds('q-1', 'gone', 'q-2', 'unsaid');
    await waitFor(() =>
      expect(rows()).toEqual([
        ['same', 'q-1', 'default', 'a', '-'],
        ['Details not returnedNAMED_QUERY_NOT_FOUND: It was not found', 'gone', '-', '-', '-'],
        ['same', 'q-2', 'sales', 'a', 'two  spaces'],
        ['Details not returnedNo details returned for this ID.', 'unsaid', '-', '-', '-'],
      ]),
    );
    expect(links()).toEqual(['q-1', 'gone', 'q-2', 'unsaid'].map((id) => [itemPath(NAMED_QUERIES_PATH, id, 'a')]));
    expect(pageText()).not.toContain('secret_column');
  });

  it('keeps the IDs and their links when the details fail, and reads the details alone again', async () => {
    lists(['q-1', 'q-2']);
    const details = athena.handlers[BATCH];
    athena.handlers[BATCH] = () => refused('InternalServerException', 'Try later.', 500);
    open(LIST_A);
    await says(/Try later\./);
    await says('Could not load details of these named queries.');
    expect(links()).toEqual([[ONE], [TWO]]);
    if (details !== undefined) athena.handlers[BATCH] = details;
    await press('Retry');
    await waitFor(() => expect(rows().map(([name]) => name)).toEqual(['name of q-1', 'name of q-2']));
    expect(athena.asks(LIST)).toHaveLength(1);
  });

  it('asks for no details of an empty group, and says that nothing is there', async () => {
    open(LIST_B);
    await says('No named queries found.');
    expect(athena.asks(LIST)).toEqual([{ WorkGroup: 'b', MaxResults: 25 }]);
    expect(athena.asks(BATCH)).toEqual([]);
  });

  it('offers the way back from a further page that came back empty', async () => {
    lists(['q-1'], []);
    open(LIST_A);
    await listsIds('q-1');
    await press('Next page');
    await says('No named queries found on this page.');
    await press('Previous');
    await listsIds('q-1');
  });

  it('reads the page and its details again, with none of the earlier details meanwhile', async () => {
    open(LIST_A);
    await waitFor(() => expect(rows()[0]?.[0]).toBe('name of q-1'));
    const details = athena.hold(BATCH);
    await press('Refresh');
    await waitFor(() => expect(rows()).toEqual([['Loading…', 'q-1', '-', '-', '-']]));
    await details(0, Response.json({ NamedQueries: [query('q-1', { Name: 'renamed outside' })] }));
    await waitFor(() => expect(rows()[0]?.[0]).toBe('renamed outside'));
  });

  it('shows nothing of a group after another is chosen, not even its late answer', async () => {
    const ids = athena.hold(LIST);
    const view = open(LIST_A);
    await waitFor(() => expect(athena.asks(LIST)).toHaveLength(1));
    await choiceField('Work group').choose('b');
    expect(view.address()).toBe(LIST_B);
    await waitFor(() => expect(athena.asks(LIST)).toHaveLength(2));
    await ids(0, Response.json({ NamedQueryIds: ['late'] }));
    await says('Loading named queries…');
    await ids(1, Response.json({ NamedQueryIds: ['of-b'] }));
    await listsIds('of-b');
    expect(athena.asks(LIST).map(({ WorkGroup }) => WorkGroup)).toEqual(['a', 'b']);
  });

  it('lists nothing until a group is settled, and never another group in its place', async () => {
    open(listPath(NAMED_QUERIES_PATH, 'gone'));
    await says('Choose a work group to see its named queries.');
    expect(choiceField('Work group').error()).toBe('Work group gone not found. Choose a work group.');
    expect(athena.asks(LIST)).toEqual([]);
  });

  it('leads to creation in the same group', async () => {
    const view = open(LIST_A);
    await listsIds('q-1');
    await follow('Create named query');
    expect(view.address()).toBe(NEW_A);
  });

  it.each([
    ['is not listed', () => Response.json({ WorkGroups: [{ Name: 'primary' }] }), /Work group .*gone.* not found/],
    ['cannot be looked up', () => refused('InternalServerException', 'Try later.', 500), 'Could not load work groups.'],
  ])('leads to creation in the group asked for when that %s', async (_what, groups, said) => {
    athena.handlers[GROUPS] = groups;
    const view = open(listPath(NAMED_QUERIES_PATH, 'gone & B'));
    await says(said);
    await follow('Create named query');
    expect(view.address()).toBe(newPath(NAMED_QUERIES_PATH, 'gone & B'));
    expect(athena.asks(LIST)).toEqual([]);
  });

  it('asks for no page again once one is not implemented, and still leads to creation', async () => {
    athena.handlers[LIST] = ({ NextToken }) =>
      NextToken === undefined ? Response.json({ NamedQueryIds: ['q-1'], NextToken: 'more' }) : notImplemented();
    const view = open(LIST_A);
    await listsIds('q-1');
    await press('Next page');
    await says('Not implemented by the emulator');
    const pagination = present(createWrapper().findPagination(), 'the pages');
    const controls = pagination.findAll('button').map((each) => each.getElement());
    expect(controls.length).toBeGreaterThan(2);
    for (const control of controls) await act(async () => fireEvent.click(control));
    await press('Refresh');
    expect(athena.asks(LIST)).toHaveLength(2);
    await follow('Create named query');
    expect(view.address()).toBe(NEW_A);
  });

  describe('when only the details are not implemented', () => {
    const REASON =
      /501 Not Implemented for BatchGetNamedQuery, so Studio cannot show the details of these named queries\./;

    beforeEach(() => {
      lists(['q-1'], ['q-2']);
      athena.handlers[BATCH] = notImplemented;
    });

    it('is still paged, resized and refreshed, and asks for them once', async () => {
      open(LIST_A);
      await says(REASON);
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(links()).toEqual([[ONE]]);
      const stillSays = async (path: string, id: string, asked: number) => {
        await waitFor(() => expect(athena.asks(LIST)).toHaveLength(asked));
        await listsIds(id);
        expect(rows()).toEqual([['-', id, '-', '-', '-']]);
        expect(links()).toEqual([[path]]);
        expect(pageText()).toMatch(REASON);
      };
      await press('Next page');
      await stillSays(TWO, 'q-2', 2);
      expect(isOff('Refresh')).toBe(false);
      await press('Refresh');
      await stillSays(TWO, 'q-2', 3);
      await press('Previous page');
      await stillSays(ONE, 'q-1', 4);
      await choosePageSize(50);
      await stillSays(ONE, 'q-1', 5);
      expect(athena.asks(LIST).at(-1)).toEqual({ WorkGroup: 'a', MaxResults: 50 });
      expect(athena.asks(BATCH)).toEqual([{ NamedQueryIds: ['q-1'] }]);
    });

    it.each<[string, (view: ReturnType<typeof open>) => Promise<void>]>([
      ['a return to the list', async (view) => (await view.go(NEW_A), await view.go(-1))],
      ['another group and back', async (view) => (await view.go(LIST_B), await view.go(-1))],
      ['another target', (view) => view.switchTarget('another')],
    ])('asks for them again after %s', async (_what, leave) => {
      const view = open(LIST_A);
      await says(REASON);
      athena.handlers[BATCH] = ({ NamedQueryIds: ids }) =>
        Response.json({ NamedQueries: (ids as string[]).map((id) => query(id)) });
      await leave(view);
      await waitFor(() => expect(rows()[0]?.[0]).toBe('name of q-1'));
      expect(pageText()).not.toMatch(REASON);
      expect(athena.asks(BATCH)).toHaveLength(2);
    });
  });

  it('asks for the details of each page again after a failure that can pass', async () => {
    lists(['q-1'], ['q-2']);
    athena.handlers[BATCH] = () => refused('InternalServerException', 'Try later.', 500);
    open(LIST_A);
    await says(/Try later\./);
    await press('Next page');
    await listsIds('q-2');
    await says(/Try later\./);
    await press('Refresh');
    await waitFor(() =>
      expect(athena.asks(BATCH)).toEqual([
        { NamedQueryIds: ['q-1'] },
        { NamedQueryIds: ['q-2'] },
        { NamedQueryIds: ['q-2'] },
      ]),
    );
  });

  it('does not look the group up again once that is not implemented', async () => {
    athena.handlers[GROUPS] = notImplemented;
    open(LIST_A);
    await says('The named queries were not read, because the work group could not be loaded.');
    const asked = athena.asks(GROUPS).length;
    expect(button('Refresh')).toHaveAccessibleDescription(`${GROUPS}: Not implemented by the emulator`);
    await press('Refresh');
    expect(athena.asks(GROUPS)).toHaveLength(asked);
  });
});

describe('names with white space', () => {
  const NAMES: [string, string, string][] = [
    ['q-1', ' ', String.raw`\u0020`],
    ['q-2', 'daily sales', 'daily sales'],
    ['q-3', 'daily  sales', String.raw`daily\u0020\u0020sales`],
  ];
  const all = NAMES.map(([id, Name]) => query(id, { Name }));

  beforeEach(() => {
    lists(NAMES.map(([id]) => id));
    athena.handlers[BATCH] = () => Response.json({ NamedQueries: all });
    holds(...all);
  });

  it('tells them apart in the links, the heading and the delete dialog', async () => {
    const view = open(LIST_A);
    for (const [id, name, identity] of NAMES) {
      const link = await screen.findByRole('link', { name: identity });
      if (name !== identity) expect(link.textContent).toContain(`(${identity})`);
      await follow(identity);
      expect(view.address()).toBe(itemPath(NAMED_QUERIES_PATH, id, 'a'));
      await screen.findByRole('heading', { level: 1, name: identity });
      await press('Delete');
      await screen.findByRole('dialog', { name: `Delete named query ${identity} from the local emulator?` });
      await typeInDialog(name);
      expect(present(dialog(), 'the dialog').findFooter()?.findAllButtons()[1]?.isDisabled()).toBe(true);
      await answer('Cancel');
      await view.go(-1);
    }
    expect(athena.asks(DELETE)).toEqual([]);
  });

  it('gives the frame the stored name for the title, which it makes readable itself', async () => {
    const report = vi.fn();
    const titled: Pages = (at) => <PageTitleContext value={report}>{pages(at)}</PageTitleContext>;
    const view = renderAthena(athena, itemPath(NAMED_QUERIES_PATH, 'q-3', 'a'), titled);
    await waitFor(() => expect(report).toHaveBeenLastCalledWith('daily  sales'));
    await view.go(editPath(NAMED_QUERIES_PATH, 'q-3', 'a'));
    await waitFor(() => expect(report).toHaveBeenLastCalledWith('Edit named query daily  sales'));
  });

  it('names the query in the heading of its edit page once it is read', async () => {
    const answers = athena.hold(GET);
    open(editPath(NAMED_QUERIES_PATH, 'q-3', 'a'));
    await says('Loading named query…');
    await screen.findByRole('heading', { level: 1, name: 'Edit named query' });
    await answers(0, Response.json({ NamedQuery: query('q-3', { Name: 'daily  sales' }) }));
    await screen.findByRole('heading', { level: 1, name: 'Edit named query daily\\u0020\\u0020sales' });
  });

  it('goes by the ID in the heading of the edit page when no name was returned', async () => {
    holds({ NamedQueryId: 'q-1', Database: 'sales', WorkGroup: 'a', QueryString: SQL });
    open(EDIT_ONE);
    await screen.findByRole('heading', { level: 1, name: 'Edit named query q-1' });
  });

  it('keeps the exact name in an edit of the SQL', async () => {
    athena.handlers[UPDATE] = () => Response.json({});
    open(editPath(NAMED_QUERIES_PATH, 'q-3', 'a'));
    await says('Query ID');
    expect(inputOf('Name').value).toBe('daily  sales');
    await enter('SQL', 'SELECT 2');
    await press('Save changes');
    expect(athena.asks(UPDATE)).toEqual([{ NamedQueryId: 'q-3', Name: 'daily  sales', QueryString: 'SELECT 2' }]);
  });

  it('keeps the line breaks of a name and of SQL that a browser field would change', async () => {
    holds(query('q-1', { Name: 'two\r\nlines', QueryString: 'SELECT 1\r\nFROM t' }));
    athena.handlers[UPDATE] = () => Response.json({});
    open(EDIT_ONE);
    await says('Query ID');
    expect(inputOf('Name').value).toBe('two\nlines');
    expect(isOff('Save changes')).toBe(true);
    await enter(DESCRIPTION, 'now described');
    await enter('SQL', 'SELECT 1\nFROM t2');
    await enter('SQL', 'SELECT 1\nFROM t');
    await press('Save changes');
    expect(athena.asks(UPDATE)).toEqual([
      {
        NamedQueryId: 'q-1',
        Name: 'two\r\nlines',
        QueryString: 'SELECT 1\r\nFROM t',
        Description: 'now described',
      },
    ]);
  });
});

describe('the detail of a named query', () => {
  const values = () =>
    Object.fromEntries(
      (createWrapper().findKeyValuePairs()?.findItems() ?? []).map((item) => [
        item.findLabel()?.getElement().textContent,
        item.findValue()?.getElement().textContent,
      ]),
    );

  it('shows what the emulator returned, read by ID', async () => {
    open(ONE);
    await says('first');
    expect(heading()).toBe('name of q-1');
    expect(values()).toMatchObject({
      Name: 'name of q-1',
      'Query ID': 'q-1',
      'Work group': 'a',
      Database: 'sales',
      Description: 'first',
    });
    expect(athena.sent).toEqual([{ operation: GET, input: { NamedQueryId: 'q-1' } }]);
  });

  it('tells an absent description from an empty one', async () => {
    holds(query('q-1', { Description: '' }), query('q-2'));
    const view = open(ONE);
    await waitFor(() => expect(values().Description).toBe('Empty'));
    await view.go(TWO);
    await waitFor(() => expect(values().Description).toBe('No value returned'));
  });

  it('shows the exact SQL on request only, and closes it for another query and on return', async () => {
    const view = open(ONE);
    await says('first');
    expect(pageText()).not.toContain('secret_column');
    await press('Show SQL');
    expect(pageText()).toContain(SQL);
    await press('Hide SQL');
    expect(pageText()).not.toContain('secret_column');
    await press('Show SQL');
    await view.go(TWO);
    await waitFor(() => expect(heading()).toBe('name of q-2'));
    expect(pageText()).not.toContain('secret_column');
    await view.go(-1);
    await says('first');
    expect(pageText()).not.toContain('secret_column');
    expect(athena.sent.map(({ operation }) => operation)).toEqual([GET, GET, GET]);
  });

  it('closes the SQL when only the group of the address changes', async () => {
    const view = open(ONE);
    await says('first');
    await press('Show SQL');
    expect(pageText()).toContain(SQL);
    await view.go(itemPath(NAMED_QUERIES_PATH, 'q-1', 'b'));
    await waitFor(() => expect(athena.asks(GET)).toHaveLength(2));
    await says('first');
    expect(pageText()).not.toContain('secret_column');
  });

  it('hands the saved SQL, group and database to the editor and runs nothing', async () => {
    const view = open(ONE);
    await says('first');
    await press('Open in query editor');
    expect(view.address()).toBe(newPath(QUERY_EXECUTIONS_PATH, 'a'));
    const draft = JSON.parse((await screen.findByRole('status')).textContent) as unknown;
    expect(draft).toEqual({ kind: 'named', workGroup: 'a', sql: SQL, database: 'sales' });
    expect(athena.sent.map(({ operation }) => operation)).toEqual([GET]);
  });

  it('goes by the group the query is in, whatever the address says', async () => {
    const view = open(itemPath(NAMED_QUERIES_PATH, 'q-1', 'b'));
    await says('first');
    await follow('Edit');
    expect(view.address()).toBe(EDIT_ONE);
  });

  it('refuses an answer about another query', async () => {
    athena.handlers[GET] = () => Response.json({ NamedQuery: query('q-2') });
    open(ONE);
    await says(/The response did not identify the requested named query\./);
    expect(pageText()).not.toContain('name of q-2');
  });

  it.each([
    ['detail', ONE],
    ['edit', EDIT_ONE],
  ])('leads from a failed read on the %s page back to the list of its group', async (_page, path) => {
    holds();
    const view = open(path);
    await says(/NamedQuery: q-1 does not exist/);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    await follow('Named queries');
    expect(view.address()).toBe(LIST_A);
  });

  it.each([`${NAMED_QUERIES_PATH}/item/q-1?workGroup=a`, `${NAMED_QUERIES_PATH}/item/v/edit?workGroup=a`])(
    'reads nothing at %s, which names no query',
    async (path) => {
      const view = open(path);
      await says('This address does not name a query.');
      expect(athena.sent).toEqual([]);
      await follow('Named queries');
      expect(view.address()).toBe(LIST_A);
    },
  );
});

/** Each page that reads, with its read and what it shows once that read answered. */
const READERS: [string, string, string, string, string][] = [
  ['list', LIST_A, LIST, 'Loading named queries…', 'name of q-1'],
  ['detail', ONE, GET, 'Loading named query…', 'first'],
  ['edit', EDIT_ONE, GET, 'Loading named query…', 'Fixed when it was created'],
];

describe.each(READERS)('the states of the %s page', (_page, path, operation, loading, shown) => {
  it('says that it reads, then shows the answer', async () => {
    const good = present(athena.handlers[operation], operation);
    const answers = athena.hold(operation);
    open(path);
    await says(loading);
    const input = present(athena.asks(operation)[0], 'the request');
    await answers(0, await good(input, new AbortController().signal));
    await says(shown);
  });

  it.each(READ_FAILURES)('puts a %s in the place of what was shown, and recovers', async (_what, fail, reason) => {
    const good = present(athena.handlers[operation], operation);
    open(path);
    await says(shown);
    athena.handlers[operation] = fail;
    await press('Refresh');
    await waitFor(() => expect(pageText()).toMatch(reason));
    expect(screen.queryByText(shown)).toBeNull();
    expect(pageText()).not.toContain('not found');
    athena.handlers[operation] = good;
    await press('Retry');
    await says(shown);
  });

  it('names an operation the emulator does not implement, with nothing to try again', async () => {
    athena.handlers[operation] = notImplemented;
    open(path);
    await says('Not implemented by the emulator');
    expect(pageText()).toContain(`501 Not Implemented for ${operation}`);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(isOff('Refresh')).toBe(true);
    expect(button('Refresh')).toHaveAccessibleDescription(`${operation}: Not implemented by the emulator`);
    await press('Refresh');
    expect(athena.asks(operation)).toHaveLength(1);
  });

  it('shows nothing of the target before', async () => {
    const good = present(athena.handlers[operation], operation);
    const view = open(path);
    await says(shown);
    const answers = athena.hold(operation);
    await view.switchTarget('second');
    await says(loading);
    expect(screen.queryByText(shown)).toBeNull();
    const input = present(athena.asks(operation).at(-1), 'the request');
    await answers(0, await good(input, new AbortController().signal));
    await says(shown);
  });
});

/** A page with a write that is ready to send. */
interface Writer {
  path: string;
  operation: string;
  /** Fill in or open what sends it. */
  prepare: () => Promise<unknown>;
  send: () => Promise<unknown>;
  /** The button that sends it, off while it cannot. */
  isSendOff: () => boolean;
  accept: () => Response;
  lands: string;
  flash: string;
  /** What the failure is named by. */
  action: string;
  /** What must still be there after a refusal. */
  kept: () => void;
}

async function fillNew() {
  await waitFor(() => expect(choiceField('Work group').shown()).toContain('a'));
  await enter('Name', ' daily  sales ');
  await enter('SQL', SQL);
  await chooseSales();
}
/** `sales` is on the second page of the databases. */
async function chooseSales() {
  const field = choiceField('Database');
  await field.open();
  await waitFor(() => expect(field.list()).toContain('default'));
  await field.loadMore();
  await waitFor(() => expect(field.list()).toMatch(/sales.*Sold/));
  await act(async () => field.select.selectOptionByValue('sales'));
}
const deleteButton = () => present(dialog()?.findFooter()?.findAllButtons()[1], 'Delete');

const WRITERS: [string, Writer][] = [
  [
    'creation',
    {
      path: NEW_A,
      operation: CREATE,
      prepare: fillNew,
      send: () => press('Create named query'),
      isSendOff: () => isOff('Create named query'),
      accept: () => Response.json({ NamedQueryId: 'q-1' }),
      lands: ONE,
      flash: 'Named query q-1 created.',
      action: 'Create named query',
      kept: () => {
        expect(inputOf('Name').value).toBe(' daily  sales ');
        expect(inputOf('SQL').value).toBe(SQL);
        expect(choiceField('Database').shown()).toContain('sales');
      },
    },
  ],
  [
    'update',
    {
      path: EDIT_ONE,
      operation: UPDATE,
      prepare: async () => {
        await says('Fixed when it was created');
        await enter('SQL', 'SELECT 2');
      },
      send: () => press('Save changes'),
      isSendOff: () => isOff('Save changes'),
      accept: () => Response.json({}),
      lands: ONE,
      flash: 'Named query q-1 updated.',
      action: 'Update named query',
      kept: () => expect(inputOf('SQL').value).toBe('SELECT 2'),
    },
  ],
  [
    'deletion',
    {
      path: ONE,
      operation: DELETE,
      prepare: async () => {
        await says('first');
        await press('Delete');
        await typeInDialog('q-1');
      },
      send: () => answer('Delete'),
      isSendOff: () => deleteButton().isDisabled(),
      accept: () => Response.json({}),
      lands: LIST_A,
      flash: 'Named query q-1 deleted.',
      action: 'Delete named query',
      kept: () => expect(present(dialog()?.getElement().querySelector('input'), 'the input').value).toBe('q-1'),
    },
  ],
];

describe.each(WRITERS)('a %s', (_name, writer) => {
  const { path, operation, prepare, send, isSendOff, accept, lands, flash, action, kept } = writer;

  it('is sent once, lands in its group, and its result outlives a failed read there', async () => {
    const answers = athena.hold(operation);
    const view = open(path);
    await prepare();
    expect(athena.asks(operation)).toEqual([]);
    await send();
    await waitFor(() => expect(athena.asks(operation)).toHaveLength(1));
    if (operation === DELETE)
      expect(deleteButton().isDisabled() || deleteButton().getElement().ariaDisabled).toBeTruthy();
    else fireEvent.submit(present(document.querySelector('form'), 'the form'));
    expect(flashText()).toBe('');
    const read = lands === LIST_A ? LIST : GET;
    athena.handlers[read] = () => refused('InternalServerException', 'Try later.', 500);
    await answers(0, accept());
    await waitFor(() => expect(view.address()).toBe(lands));
    expect(flashText()).toBe(flash);
    await waitFor(() => expect(pageText()).toContain('Try later.'));
    expect(flashText()).toBe(flash);
    await press('Refresh');
    expect(flashText()).toBe(flash);
    expect(athena.asks(operation)).toHaveLength(1);
    expect(athena.asks('StartQueryExecution')).toEqual([]);
  });

  it.each<[string, () => Response | Promise<Response>, RegExp]>([
    [
      'refusal',
      () => refused('InvalidRequestException', 'NamedQuery: q-1 does not exist'),
      new RegExp(`${action} failed\\..*InvalidRequestException: NamedQuery: q-1 does not exist`),
    ],
    [
      'denial',
      () => refused('AccessDeniedException', 'No.'),
      new RegExp(`Access denied.*${operation} was refused: No\\.`),
    ],
    [
      'silent emulator',
      () => refused('EmulatorUnavailable', 'Connection refused.', 502),
      /The emulator did not answer.*Check that the emulator is running\. .* may have been .*Connection refused\./,
    ],
    [
      'silent engine',
      NO_ENGINE,
      /The EmuForge engine at .* did not answer.*Start the EmuForge engine\. .* may have been/,
    ],
  ])('keeps everything on a %s, says why, and can be sent again', async (_what, fail, reason) => {
    athena.handlers[operation] = fail;
    const view = open(path);
    await prepare();
    await send();
    await waitFor(() => expect(pageText()).toMatch(reason));
    kept();
    expect(flashText()).toBe('');
    expect(view.address()).toBe(path);
    expect(isSendOff()).toBe(false);
    athena.handlers[operation] = accept;
    await send();
    await waitFor(() => expect(view.address()).toBe(lands));
    expect(flashText()).toBe(flash);
    expect(athena.asks(operation)).toHaveLength(2);
  });

  it('is unavailable once the emulator says it does not implement it', async () => {
    athena.handlers[operation] = notImplemented;
    open(path);
    await prepare();
    await send();
    await waitFor(() => expect(pageText()).toContain(`501 Not Implemented for ${operation}`));
    kept();
    expect(isSendOff()).toBe(true);
    expect(flashText()).toBe('');
  });

  it.each<[string, (view: ReturnType<typeof open>) => Promise<unknown>]>([
    ['another page', (view) => view.go(LIST_B)],
    ['another page and back', async (view) => (await view.go(LIST_B), await view.go(-1))],
    ['another target', (view) => view.switchTarget('second')],
  ])('announces nothing when it ends after a move to %s', async (_what, move) => {
    const answers = athena.hold(operation);
    const view = open(path);
    await prepare();
    await send();
    await waitFor(() => expect(athena.asks(operation)).toHaveLength(1));
    await move(view);
    const before = view.address();
    await answers(0, accept());
    expect(view.address()).toBe(before);
    expect(flashText()).not.toContain(flash);
    expect(athena.asks(operation)).toHaveLength(1);
  });
});

describe('creating a named query', () => {
  beforeEach(() => {
    athena.handlers[CREATE] = () => Response.json({ NamedQueryId: 'q-1' });
  });

  it('sends the least it needs, exactly, with another token for each submission', async () => {
    const view = open(NEW_A);
    for (const at of [0, 1]) {
      if (at === 1) await view.go(NEW_A);
      await fillNew();
      await press('Create named query');
      await waitFor(() => expect(view.address()).toBe(ONE));
    }
    const sent = athena.asks(CREATE);
    const token = expect.any(String) as string;
    const least = {
      Name: ' daily  sales ',
      QueryString: SQL,
      Database: 'sales',
      WorkGroup: 'a',
      ClientRequestToken: token,
    };
    expect(sent).toEqual([least, least]);
    const tokens = sent.map(({ ClientRequestToken }) => String(ClientRequestToken));
    expect(new Set(tokens).size).toBe(2);
    for (const each of tokens) expect(each.length).toBeGreaterThanOrEqual(32);
    expect(athena.asks(DATABASES).slice(0, 2)).toEqual([
      { CatalogName: 'AwsDataCatalog', MaxResults: 50 },
      { CatalogName: 'AwsDataCatalog', MaxResults: 50, NextToken: 't1' },
    ]);
  });

  it('sends the description and the group chosen on the way, the draft kept', async () => {
    const view = open(NEW_A);
    await fillNew();
    await enter(DESCRIPTION, ' for\nfinance ');
    await choiceField('Work group').choose('b');
    expect(view.address()).toBe(newPath(NAMED_QUERIES_PATH, 'b'));
    await waitFor(() => expect(isOff('Create named query')).toBe(false));
    await press('Create named query');
    expect(athena.asks(CREATE)[0]).toMatchObject({
      Name: ' daily  sales ',
      QueryString: SQL,
      Description: ' for\nfinance ',
      Database: 'sales',
      WorkGroup: 'b',
    });
    await waitFor(() => expect(view.address()).toBe(itemPath(NAMED_QUERIES_PATH, 'q-1', 'b')));
  });

  it('states its rules first, and stops at the first input that is missing', async () => {
    open(NEW_A);
    await waitFor(() => expect(isOff('Create named query')).toBe(false));
    expect(pageText()).toContain('1 to 128 characters.');
    expect(pageText()).toContain('Up to 1,024 characters.');
    expect(pageText()).toContain('1 to 262,144 characters');
    expect(['Name', 'Database', 'SQL'].map(errorOf)).toEqual([undefined, undefined, undefined]);
    await press('Create named query');
    expect(['Name', 'Database', 'SQL'].map(errorOf)).toEqual(['Enter a name.', 'Choose a database.', 'Enter the SQL.']);
    expect(formField('Database').getElement().contains(document.activeElement)).toBe(true);
    await chooseSales();
    await press('Create named query');
    expect(document.activeElement).toBe(inputOf('Name'));
    await enter('Name', 'x'.repeat(129));
    await enter(DESCRIPTION, 'x'.repeat(1025));
    expect(errorOf('Name')).toBe('Use at most 128 characters.');
    expect(errorOf(DESCRIPTION)).toBe('Use at most 1,024 characters.');
    await enter('Name', '😀'.repeat(128));
    expect(errorOf('Name')).toBeUndefined();
    expect(athena.asks(CREATE)).toEqual([]);
  });

  it('cannot be sent without a group that is listed', async () => {
    open(newPath(NAMED_QUERIES_PATH, 'gone'));
    await waitFor(() => expect(choiceField('Work group').error()).toContain('gone not found'));
    expect(isOff('Create named query')).toBe(true);
  });

  it('leaves at once when nothing was entered', async () => {
    const view = open(NEW_A);
    await enter('Name', 'x');
    await enter('Name', '');
    await press('Cancel');
    expect(view.address()).toBe(LIST_A);
  });

  it('asks before it discards, and goes back to the group it came from', async () => {
    const view = open(NEW_A);
    await fillNew();
    await choiceField('Work group').choose('b');
    await press('Cancel');
    inDialog('Discard what you entered?');
    await answer('Keep editing');
    expect(inputOf('SQL').value).toBe(SQL);
    await press('Cancel');
    await answer('Discard');
    expect(view.address()).toBe(LIST_A);
    expect(athena.asks(CREATE)).toEqual([]);
  });
});

describe('editing a named query', () => {
  beforeEach(() => {
    athena.handlers[UPDATE] = () => Response.json({});
  });
  const openEdit = async () => {
    const view = open(EDIT_ONE);
    await says('Fixed when it was created');
    return view;
  };

  it('opens the latest read in its fields, with the rest fixed and nothing to save', async () => {
    await openEdit();
    expect([inputOf('Name').value, inputOf(DESCRIPTION).value, inputOf('SQL').value]).toEqual([
      'name of q-1',
      'first',
      SQL,
    ]);
    const fixed = present(createWrapper().findKeyValuePairs(), 'the fixed values').getElement().textContent;
    expect(fixed).toMatch(/Query ID.*q-1.*Work group.*a.*Database.*sales/);
    expect(createWrapper().findAllSelects()).toEqual([]);
    expect(pageText()).toContain('Saved as entered. It is not run when saved.');
    expect(isOff('Save changes')).toBe(true);
    await enter('SQL', 'x');
    expect(isOff('Save changes')).toBe(false);
    await enter('SQL', SQL);
    expect(isOff('Save changes')).toBe(true);
  });

  it.each<[string, string, string, Input]>([
    ['a new description with the required rest', DESCRIPTION, 'second', { Description: 'second' }],
    ['an empty description to clear it', DESCRIPTION, '', { Description: '' }],
    ['new SQL without the description', 'SQL', ' SELECT\t2 ', { QueryString: ' SELECT\t2 ' }],
    ['a new name without the description', 'Name', ' x ', { Name: ' x ' }],
  ])('sends %s', async (_what, label, value, changed) => {
    const view = await openEdit();
    await enter(label, value);
    await press('Save changes');
    expect(athena.asks(UPDATE)).toEqual([{ NamedQueryId: 'q-1', Name: 'name of q-1', QueryString: SQL, ...changed }]);
    await waitFor(() => expect(view.address()).toBe(ONE));
  });

  it('refuses an empty name or SQL', async () => {
    await openEdit();
    await enter('Name', '');
    await enter('SQL', '');
    await press('Save changes');
    expect([errorOf('Name'), errorOf('SQL')]).toEqual(['Enter a name.', 'Enter the SQL.']);
    expect(document.activeElement).toBe(inputOf('Name'));
    expect(athena.asks(UPDATE)).toEqual([]);
  });

  it('asks before it discards, and goes back to the query', async () => {
    const view = await openEdit();
    await enter('SQL', 'SELECT 2');
    await press('Cancel');
    await answer('Keep editing');
    expect(inputOf('SQL').value).toBe('SELECT 2');
    await press('Cancel');
    await answer('Discard');
    expect(view.address()).toBe(ONE);
    expect(athena.asks(UPDATE)).toEqual([]);
  });

  it('opens again from a new read, after asking about what was entered', async () => {
    await openEdit();
    await enter('SQL', 'SELECT 2');
    holds(query('q-1', { Name: 'renamed outside' }));
    await press('Refresh');
    await answer('Keep editing');
    expect(inputOf('SQL').value).toBe('SELECT 2');
    await press('Refresh');
    await answer('Discard');
    await waitFor(() => expect(inputOf('Name').value).toBe('renamed outside'));
    expect(inputOf('SQL').value).toBe(SQL);
    expect(isOff('Save changes')).toBe(true);
  });

  it('shows the result whatever order the reads after it answer in', async () => {
    const view = await openEdit();
    await enter('Name', 'renamed');
    const reads = athena.hold(GET);
    await press('Save changes');
    await waitFor(() => expect(view.address()).toBe(ONE));
    const last = () => athena.asks(GET).length - 2;
    await waitFor(() => expect(last()).toBeGreaterThanOrEqual(0));
    await reads(last(), Response.json({ NamedQuery: query('q-1', { Name: 'renamed' }) }));
    await waitFor(() => expect(heading()).toBe('renamed'));
    if (last() > 0) await reads(0, refused('InvalidRequestException', 'Late.'));
    expect(heading()).toBe('renamed');
    expect(flashText()).toBe('Named query q-1 updated.');
  });
});

describe('deleting a named query', () => {
  const openDelete = async () => {
    const view = open(ONE);
    await says('first');
    await press('Delete');
    return view;
  };

  it('needs the exact ID, and sends only that', async () => {
    athena.handlers[DELETE] = () => Response.json({});
    const view = await openDelete();
    inDialog('Delete named query name of q-1 from the local emulator?');
    inDialog('Type q-1 to confirm.');
    inDialog('saved in work group a');
    for (const wrong of ['name of q-1', 'q-', 'Q-1', 'q-1 ']) {
      await typeInDialog(wrong);
      expect(deleteButton().isDisabled()).toBe(true);
    }
    await typeInDialog('q-1');
    await answer('Delete');
    await waitFor(() => expect(view.address()).toBe(LIST_A));
    expect(athena.asks(DELETE)).toEqual([{ NamedQueryId: 'q-1' }]);
  });

  it('shows its result though the query read as gone before the deletion answered', async () => {
    const reads = athena.hold(DELETE);
    const view = await openDelete();
    holds();
    await typeInDialog('q-1');
    await answer('Delete');
    await press('Refresh');
    await says(/q-1 does not exist/);
    lists([]);
    await reads(0, Response.json({}));
    await waitFor(() => expect(view.address()).toBe(LIST_A));
    await says('No named queries found.');
    expect(flashText()).toBe('Named query q-1 deleted.');
  });

  it('drops its result with a change of group', async () => {
    athena.handlers[DELETE] = () => Response.json({});
    const view = await openDelete();
    await typeInDialog('q-1');
    await answer('Delete');
    await waitFor(() => expect(flashText()).toBe('Named query q-1 deleted.'));
    await choiceField('Work group').choose('b');
    expect(flashText()).toBe('');
    await view.go(-1);
    expect(view.address()).toBe(LIST_A);
    expect(flashText()).toBe('');
  });

  it('reports a query deleted elsewhere as refused, then closes and refreshes on their own', async () => {
    const gone = () => refused('InvalidRequestException', 'NamedQuery: q-1 does not exist');
    athena.handlers[DELETE] = gone;
    const view = await openDelete();
    holds();
    await typeInDialog('q-1');
    await answer('Delete');
    await waitFor(() => inDialog('InvalidRequestException: NamedQuery: q-1 does not exist'));
    expect(flashText()).toBe('');
    await answer('Cancel');
    expect(dialog()).toBeNull();
    expect(view.address()).toBe(ONE);
    expect(heading()).toBe('name of q-1');
    await press('Refresh');
    await says(/NamedQuery: q-1 does not exist/);
    expect(heading()).toBe('q-1');
    expect(isOff('Delete')).toBe(true);
  });
});
