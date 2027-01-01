import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { creationDateText } from '../../../components/format-date';
import { editPath, itemPath, listPath, newPath, PREPARED_STATEMENTS_PATH, QUERY_EXECUTIONS_PATH } from '../paths';
import {
  choiceField,
  FakeAthena,
  flashText,
  paged,
  refused,
  renderAthena,
  type Pages,
} from '../shared/athena-kit.test';
import { AthenaVisit } from '../shared/athena-visit';
import { useAthenaPage } from '../shared/visit';
import { CreatePreparedStatementPage } from './create';
import { PreparedStatementPage } from './detail';
import { EditPreparedStatementPage } from './edit';
import { PreparedStatementsPage } from './list';

const GROUPS = 'ListWorkGroups';
const LIST = 'ListPreparedStatements';
const GET = 'GetPreparedStatement';
const CREATE = 'CreatePreparedStatement';
const UPDATE = 'UpdatePreparedStatement';
const DELETE = 'DeletePreparedStatement';

const PATH = PREPARED_STATEMENTS_PATH;
const NAME = 'daily:Sales';
const SQL = 'SELECT  *\n\tFROM sales WHERE day = ?  ';
const MODIFIED = 1_798_419_227;
const LIST_A = listPath(PATH, 'a');
const NEW_A = newPath(PATH, 'a');
const DETAIL = itemPath(PATH, NAME, 'a');
const EDIT = editPath(PATH, NAME, 'a');

/** Stands for the query editor: it shows the draft it was handed, and sends nothing. */
function Editor() {
  return <p data-testid="draft">{JSON.stringify(useAthenaPage().visit.draft)}</p>;
}
const handed = (): unknown => JSON.parse(present(screen.getByTestId('draft').textContent, 'the draft'));

const pages: Pages = ({ pathname, connection }) => {
  const item = /\/prepared-statements\/item\/([^/]+)(\/edit)?$/.exec(pathname);
  if (item !== null) {
    const params = { id: decodeURIComponent(present(item[1], 'the segment')) };
    const Page = item[2] === undefined ? PreparedStatementPage : EditPreparedStatementPage;
    return <Page connection={connection} params={params} />;
  }
  if (pathname === PATH) return <PreparedStatementsPage connection={connection} />;
  if (pathname === newPath(PATH)) return <CreatePreparedStatementPage connection={connection} />;
  return (
    <AthenaVisit connection={connection}>
      {pathname === newPath(QUERY_EXECUTIONS_PATH) ? <Editor /> : <p>Elsewhere</p>}
    </AthenaVisit>
  );
};

let athena: FakeAthena;

const statement = (more = {}) => ({
  StatementName: NAME,
  WorkGroupName: 'a',
  QueryStatement: SQL,
  Description: 'By  day',
  LastModifiedTime: MODIFIED,
  ...more,
});
const answered = (more = {}) => Response.json({ PreparedStatement: statement(more) });
const listed = (...names: string[]) =>
  Response.json({ PreparedStatements: names.map((StatementName) => ({ StatementName })) });
const missing = () => refused('ResourceNotFoundException', 'No such statement.');
const notImplemented = () => refused('NotImplemented', 'Not implemented.', 501);
const accepted = () => Response.json({});

beforeEach(() => {
  athena = new FakeAthena().install();
  athena.handlers[GROUPS] = paged('WorkGroups', [
    [
      { Name: 'primary', State: 'ENABLED' },
      { Name: 'a', State: 'ENABLED' },
      { Name: 'b', State: 'DISABLED' },
    ],
  ]);
  athena.handlers[LIST] = () => listed(NAME);
  // Every statement asked for is there, in the group asked for.
  athena.handlers[GET] = ({ StatementName, WorkGroup }) => answered({ StatementName, WorkGroupName: WorkGroup });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const open = (path: string) => renderAthena(athena, path, pages);
const says = (text: string | RegExp) => screen.findByText(text);
const button = (name: string) => screen.getByRole('button', { name });
const isOff = (name: string) =>
  button(name).hasAttribute('disabled') || button(name).getAttribute('aria-disabled') === 'true';
const press = (name: string) => act(async () => fireEvent.click(button(name)));
const follow = (name: string) => act(async () => fireEvent.click(screen.getByRole('link', { name })));
const pageText = () => document.body.textContent;

const table = () => present(createWrapper().findTable(), 'the table');
const rows = () =>
  table()
    .findRows()
    .map((row) => [...row.getElement().children].map(({ textContent }) => textContent));
const shows = (...names: string[]) => waitFor(() => expect(rows().map(([name]) => name)).toEqual(names));

const field = (label: string) =>
  present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    `field ${label}`,
  );
const control = (label: string) =>
  present(field(label).getElement().querySelector<HTMLInputElement>('input, textarea'), `the control of ${label}`);
const enter = (label: string, value: string) =>
  act(async () => fireEvent.change(control(label), { target: { value } }));
const errorOf = (label: string) => field(label).findError()?.getElement().textContent;

const dialog = () => createWrapper().findAllModals().at(-1);
const dialogText = () => dialog()?.getElement().textContent ?? '';
const pressInDialog = (name: string) =>
  act(async () => {
    const element = present(dialog(), 'the dialog').getElement();
    fireEvent.click(within(element).getByRole('button', { name }));
  });
const typeInDialog = (value: string) =>
  act(async () => {
    const input = present(dialog(), 'the dialog').getElement().querySelector('input');
    fireEvent.change(present(input, 'the confirmation'), { target: { value } });
  });

/** Every page that reads on entry, with what it reads and what it shows once it has. */
const READING: [page: string, path: string, operation: string, things: string, loaded: () => Promise<unknown>][] = [
  ['the list', LIST_A, LIST, 'prepared statements', () => shows(NAME)],
  ['the detail', DETAIL, GET, 'prepared statement', () => says('Details')],
  ['the edit form', EDIT, GET, 'prepared statement', () => screen.findByRole('button', { name: 'Save changes' })],
  ['the create form', NEW_A, GROUPS, 'work groups', () => waitFor(() => expect(groupShown()).toMatch(/^a/))],
];
const groupShown = () => choiceField('Work group').shown();

describe('the Prepared statements list', () => {
  it('pages both ways through the statements of the group, with the exact names and no further read', async () => {
    athena.handlers[LIST] = paged('PreparedStatements', [
      [{ StatementName: 'st_0', LastModifiedTime: MODIFIED }, { StatementName: 'ST_0' }],
      [{ StatementName: 'a@b:c' }],
    ]);
    open(LIST_A);
    await shows('st_0', 'ST_0');
    expect(rows()).toEqual([
      ['st_0', creationDateText(new Date(MODIFIED * 1000))],
      ['ST_0', '-'],
    ]);
    await press('Next page');
    await shows('a@b:c');
    expect(screen.getByRole('link', { name: 'a@b:c' }).getAttribute('href')).toBe(itemPath(PATH, 'a@b:c', 'a'));
    await press('Previous page');
    await shows('st_0', 'ST_0');
    const first = { WorkGroup: 'a', MaxResults: 25 };
    expect(athena.asks(LIST)).toEqual([first, { ...first, NextToken: 't1' }, first]);
    expect(new Set(athena.sent.map(({ operation }) => operation))).toEqual(new Set([GROUPS, LIST]));
  });

  it('moves to another group, a disabled one included, from its first page and with nothing of the one before', async () => {
    athena.handlers[LIST] = paged('PreparedStatements', [[{ StatementName: 'one' }], [{ StatementName: 'two' }]]);
    const view = open(LIST_A);
    await shows('one');
    await press('Next page');
    await shows('two');
    const answer = athena.hold(LIST);
    await choiceField('Work group').choose('b');
    expect(view.address()).toBe(listPath(PATH, 'b'));
    await says('Loading prepared statements…');
    expect(pageText()).not.toContain('two');
    await answer(0, listed('of b'));
    await shows('of b');
    expect(athena.asks(LIST).at(-1)).toEqual({ WorkGroup: 'b', MaxResults: 25 });
    await follow('Create prepared statement');
    expect(view.address()).toBe(newPath(PATH, 'b'));
  });

  it('takes primary without a scope, and reads no statements for a group that is not there', async () => {
    const view = open(listPath(PATH));
    await shows(NAME);
    expect(athena.asks(LIST)).toEqual([{ WorkGroup: 'primary', MaxResults: 25 }]);
    await view.go(listPath(PATH, 'gone'));
    await says('Work group gone not found. Choose a work group.');
    expect(athena.asks(LIST)).toHaveLength(1);
    expect(createWrapper().findTable()).toBeNull();
  });

  it('says that a group holds none, and shows one made outside on Refresh', async () => {
    athena.handlers[LIST] = () => listed();
    open(LIST_A);
    await says('No prepared statements found.');
    athena.handlers[LIST] = () => listed('outside');
    await press('Refresh');
    await shows('outside');
  });

  it('uses another page size from the first page', async () => {
    open(LIST_A);
    await shows(NAME);
    const preferences = present(createWrapper().findCollectionPreferences(), 'the preferences');
    await act(async () => preferences.findTriggerButton().click());
    const modal = present(preferences.findModal(), 'the preferences dialog');
    const sizes = present(modal.findPageSizePreference(), 'the page sizes').findOptions();
    const five = sizes.map((size) => size.findNativeInput()).find((input) => input.getElement().value === '5');
    await act(async () => present(five, 'the page size 5').click());
    await act(async () => present(modal.findConfirmButton(), 'Confirm').click());
    await waitFor(() => expect(athena.asks(LIST).at(-1)).toEqual({ WorkGroup: 'a', MaxResults: 5 }));
  });

  it('asks for no page again once one is not implemented, and still leads to creation and to another group', async () => {
    athena.handlers[LIST] = ({ WorkGroup, NextToken }) => {
      if (WorkGroup === 'b') return listed('of b');
      return NextToken === undefined
        ? Response.json({ PreparedStatements: [{ StatementName: NAME }], NextToken: 'more' })
        : notImplemented();
    };
    const view = open(LIST_A);
    await shows(NAME);
    await press('Next page');
    await says('Not implemented by the emulator');
    for (const name of ['Previous page', 'Page 1', 'Page 2', 'Next page', 'Refresh', 'Preferences']) {
      expect(isOff(name), name).toBe(true);
      await press(name);
    }
    expect(dialog()?.isVisible() ?? false).toBe(false);
    expect(athena.asks(LIST)).toHaveLength(2);
    await choiceField('Work group').choose('b');
    await shows('of b');
    expect(isOff('Refresh')).toBe(false);
    await view.go(LIST_A);
    await follow('Create prepared statement');
    expect(view.address()).toBe(NEW_A);
  });

  it('is still paged and refreshed after a refusal that is not a missing operation', async () => {
    athena.handlers[LIST] = ({ NextToken }) =>
      NextToken === undefined
        ? Response.json({ PreparedStatements: [{ StatementName: NAME }], NextToken: 'more' })
        : refused('InvalidRequestException', 'Not now.');
    open(LIST_A);
    await shows(NAME);
    await press('Next page');
    await says('Could not load prepared statements.');
    expect(isOff('Refresh')).toBe(false);
    await press('Previous page');
    await shows(NAME);
    expect(athena.asks(LIST)).toHaveLength(3);
  });

  it.each([
    ['the list', LIST_A, LIST],
    ['the detail', DETAIL, GET],
    ['the list without a group', LIST_A, GROUPS],
  ])('says why %s cannot be refreshed once the emulator lacks its read', async (_what, path, operation) => {
    athena.handlers[operation] = notImplemented;
    open(path);
    await waitFor(() => expect(isOff('Refresh')).toBe(true));
    expect(button('Refresh')).toHaveAccessibleDescription(`${operation}: Not implemented by the emulator`);
    const asked = athena.asks(operation).length;
    await press('Refresh');
    expect(athena.asks(operation)).toHaveLength(asked);
  });
});

describe('the reads of every page', () => {
  it.each(READING)('%s says that it reads, then why it was refused, and recovers', async (...row) => {
    const [, path, operation, things, loaded] = row;
    const works = present(athena.handlers[operation], operation);
    const answer = athena.hold(operation);
    open(path);
    await waitFor(() => expect(pageText()).toContain(`Loading ${things}…`));
    await answer(0, refused('InvalidRequestException', 'Not now.'));
    await says(`Could not load ${things}.`);
    expect(pageText()).toContain('InvalidRequestException: Not now.');
    expect(pageText()).not.toMatch(/No prepared statements found|not found/);
    athena.handlers[operation] = works;
    await press('Retry');
    await loaded();
    expect(pageText()).not.toContain('Not now.');
  });

  it.each(READING)('%s tells the kinds of failure apart', async (...row) => {
    const [, path, operation, things] = row;
    athena.handlers[operation] = () => refused('AccessDeniedException', 'No permission.');
    open(path);
    await says('Access denied');
    expect(pageText()).toContain(`${operation} was refused: No permission.`);
    athena.handlers[operation] = () => Promise.reject(new TypeError('Failed to fetch'));
    await press('Retry');
    await waitFor(() => expect(pageText()).toMatch(/The EmuForge engine at .* did not answer/));
    athena.handlers[operation] = () => refused('EmulatorUnavailable', 'Connection refused.', 502);
    await press('Retry');
    await says('The emulator did not answer');
    athena.handlers[operation] = notImplemented;
    await press('Retry');
    await says('Not implemented by the emulator');
    expect(pageText()).toContain(`501 Not Implemented for ${operation}, so Studio cannot show the ${things}.`);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it.each(READING)('%s shows nothing of the target before, nor its late answer', async (...row) => {
    const [, path, operation, things, loaded] = row;
    const works = present(athena.handlers[operation], operation);
    const view = open(path);
    await loaded();
    const answer = athena.hold(operation);
    await view.switchTarget('second');
    await waitFor(() => expect(pageText()).toContain(`Loading ${things}…`));
    expect(pageText()).not.toMatch(/Details|Save changes/);
    expect(screen.queryByRole('link', { name: NAME })).toBeNull();
    await view.switchTarget('third');
    await answer(0, refused('InvalidRequestException', 'Late.'));
    await waitFor(() => expect(pageText()).toContain(`Loading ${things}…`));
    expect(pageText()).not.toContain('Late.');
    const last = athena.asks(operation).at(-1);
    await answer(1, await works(present(last, 'the last request'), new AbortController().signal));
    await loaded();
  });

  it('shows why a refresh failed in the place of the old content', async () => {
    const view = open(LIST_A);
    await shows(NAME);
    athena.handlers[LIST] = () => refused('InvalidRequestException', 'WorkGroup is not found.');
    await press('Refresh');
    await says('Could not load prepared statements.');
    expect(rows()).toEqual([]);
    await view.go(DETAIL);
    await says('Details');
    athena.handlers[GET] = missing;
    await press('Refresh');
    await says('Prepared statement not found.');
    expect(pageText()).not.toContain('By  day');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Go to prepared statements' }).getAttribute('href')).toBe(LIST_A);
  });
});

describe('one prepared statement', () => {
  it('reads the exact pair, and shows the SQL only while asked', async () => {
    open(DETAIL);
    await says('Details');
    expect(athena.asks(GET)).toEqual([{ WorkGroup: 'a', StatementName: NAME }]);
    const values = present(createWrapper().findKeyValuePairs(), 'the details')
      .findItems()
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]);
    expect(values).toEqual([
      ['Name', expect.stringContaining(NAME)],
      ['Work group', 'a'],
      ['Last modified', creationDateText(new Date(MODIFIED * 1000))],
      ['Description', 'By  day'],
    ]);
    expect(pageText()).not.toContain('FROM sales');
    await press('Show SQL');
    expect(pageText()).toContain(SQL);
    await press('Hide SQL');
    expect(pageText()).not.toContain('FROM sales');
  });

  it('says which details were not returned', async () => {
    athena.handlers[GET] = () =>
      answered({ Description: undefined, LastModifiedTime: undefined, QueryStatement: undefined });
    open(DETAIL);
    await says('Details');
    await press('Show SQL');
    expect(screen.getAllByText('No value returned')).toHaveLength(3);
  });

  it('hides the SQL again when only the group changes, and shows the statement of that group', async () => {
    const view = open(DETAIL);
    await says('Details');
    await press('Show SQL');
    const answer = athena.hold(GET);
    await view.go(itemPath(PATH, NAME, 'b'));
    await says('Loading prepared statement…');
    expect(pageText()).not.toContain('By  day');
    await answer(0, answered({ WorkGroupName: 'b', QueryStatement: 'SELECT 2', Description: 'Of b' }));
    await says('Of b');
    expect(pageText()).not.toContain('SELECT 2');
    expect(button('Show SQL')).toBeTruthy();
    expect(athena.asks(GET).at(-1)).toEqual({ WorkGroup: 'b', StatementName: NAME });
  });

  it.each([
    ['another name', { StatementName: 'daily:sales' }],
    ['another group', { WorkGroupName: 'b' }],
  ])('does not show an answer for %s', async (_what, more) => {
    athena.handlers[GET] = () => answered(more);
    open(DETAIL);
    await says('Could not load prepared statement.');
    expect(screen.queryByText('Details')).toBeNull();
  });

  it.each([
    ['no group on the detail', itemPath(PATH, NAME), /names no work group/, listPath(PATH)],
    ['no group on the edit form', editPath(PATH, NAME), /names no work group/, listPath(PATH)],
    ['an empty group', itemPath(PATH, NAME, ''), /names no work group/, listPath(PATH)],
    ['a malformed identity', `${PATH}/item/${NAME}?workGroup=a`, /names no prepared statement/, LIST_A],
  ])('reads and guesses nothing for %s', async (_what, path, words, back) => {
    open(path);
    await says(words);
    expect(screen.getByRole('link', { name: 'Go to prepared statements' }).getAttribute('href')).toBe(back);
    expect(athena.sent).toEqual([]);
  });

  it.each(['select', 'a@b:c', 'st_0', 'ST_0'])(
    'opens %s in the editor as its quoted command with the saved SQL beside it, unsent',
    async (name) => {
      const view = open(itemPath(PATH, name, 'b'));
      await says('Details');
      await press('Open in query editor');
      const draft = { kind: 'statement', workGroup: 'b', sql: `EXECUTE "${name}"`, definition: SQL };
      await waitFor(() => expect(handed()).toEqual(draft));
      expect(view.address()).toBe(newPath(QUERY_EXECUTIONS_PATH, 'b'));
      expect(flashText()).toBe('Query loaded into editor.');
      expect(athena.sent.map(({ operation }) => operation)).toEqual([GET]);
    },
  );

  it('hands the editor the SQL of the latest read, and none that was not returned', async () => {
    const view = open(DETAIL);
    await says('Details');
    athena.handlers[GET] = () => answered({ QueryStatement: 'SELECT 2', Description: 'Changed' });
    await press('Refresh');
    await says('Changed');
    await press('Open in query editor');
    await waitFor(() => expect(handed()).toMatchObject({ sql: `EXECUTE "${NAME}"`, definition: 'SELECT 2' }));

    athena.handlers[GET] = () => answered({ QueryStatement: undefined, Description: 'Without SQL' });
    await view.go(DETAIL);
    await says('Without SQL');
    await press('Open in query editor');
    await waitFor(() => expect(handed()).toEqual({ kind: 'statement', workGroup: 'a', sql: `EXECUTE "${NAME}"` }));
  });

  it('gives each action a place of its own in the row, so that none touches the next', async () => {
    open(DETAIL);
    await says('Details');
    const places = ['Refresh', 'Delete', 'Edit', 'Open in query editor'].map((name) => {
      const action = screen.queryByRole('button', { name }) ?? screen.getByRole('link', { name });
      return present(action.parentElement, `the place of ${name}`);
    });
    expect(new Set(places).size).toBe(places.length);
    expect(new Set(places.map((place) => place.parentElement)).size).toBe(1);
  });

  it('says that saving does not run the SQL, and claims no check of it', async () => {
    open(DETAIL);
    await says('Saved as entered. It is not run when saved.');
    expect(pageText()).not.toMatch(/does not check/);
  });
});

describe('creating a prepared statement', () => {
  const create = () => press('Create prepared statement');

  it('sends the name, the SQL and the group alone, and opens the statement whatever its read answers', async () => {
    athena.handlers[CREATE] = accepted;
    const view = open(NEW_A);
    await waitFor(() => expect(groupShown()).toMatch(/^a/));
    await enter('Statement name', NAME);
    await enter('SQL', SQL);
    athena.handlers[GET] = () => refused('InternalServerException', 'Try later.', 500);
    await create();
    await says('Could not load prepared statement.');
    expect(view.address()).toBe(DETAIL);
    expect(flashText()).toBe(`Prepared statement ${NAME} created.`);
    expect(athena.asks(CREATE)).toEqual([{ StatementName: NAME, WorkGroup: 'a', QueryStatement: SQL }]);
    expect(athena.sent.map(({ operation }) => operation)).not.toContain('StartQueryExecution');
  });

  it('sends every field as entered, in the group chosen', async () => {
    athena.handlers[CREATE] = accepted;
    const view = open(NEW_A);
    await waitFor(() => expect(groupShown()).toMatch(/^a/));
    await enter('Statement name', 'Select');
    await enter('SQL', SQL);
    await enter('Description - optional', '  two  spaces ');
    await choiceField('Work group').choose('b');
    expect(control('SQL').value).toBe(SQL);
    await create();
    await says('Details');
    expect(view.address()).toBe(itemPath(PATH, 'Select', 'b'));
    expect(athena.asks(CREATE)).toEqual([
      { StatementName: 'Select', WorkGroup: 'b', QueryStatement: SQL, Description: '  two  spaces ' },
    ]);
  });

  it('shows its rules at once, and sends nothing while a required field fails', async () => {
    athena.handlers[GROUPS] = paged('WorkGroups', [[{ Name: 'a' }]]);
    open(newPath(PATH));
    await waitFor(() => expect(errorOf('Work group')).toBe('Choose a work group.'));
    expect(field('Statement name').findConstraint()?.getElement().textContent).toMatch(/2 to 256.*Start with/);
    expect(errorOf('Statement name')).toBeUndefined();
    await choiceField('Work group').choose('a');
    await create();
    expect(errorOf('Work group')).toBeUndefined();
    expect(errorOf('Statement name')).toBe('Enter a statement name.');
    expect(errorOf('SQL')).toBe('Enter the SQL.');
    expect(document.activeElement).toBe(control('Statement name'));
    for (const name of ['a', '1a', 'a-b', 'a b', 'x'.repeat(257)]) {
      await enter('Statement name', name);
      expect(errorOf('Statement name')).toMatch(/2 to 256/);
    }
    await enter('Statement name', 'x'.repeat(256));
    expect(errorOf('Statement name')).toBeUndefined();
    await create();
    expect(document.activeElement).toBe(control('SQL'));
    expect(athena.asks(CREATE)).toEqual([]);
  });

  it('puts no other group in the place of one that is not listed', async () => {
    open(newPath(PATH, 'gone'));
    await waitFor(() => expect(errorOf('Work group')).toBe('Work group gone not found. Choose a work group.'));
    await enter('Statement name', NAME);
    await enter('SQL', SQL);
    await create();
    expect(athena.asks(CREATE)).toEqual([]);
  });
});

describe('Retry of a failed read around a form', () => {
  const nameInput = () =>
    present(field('Statement name').findControl()?.findInput() ?? null, 'the input of Statement name');
  const textarea = (label: string) =>
    present(field(label).findControl()?.findTextarea() ?? null, `the textarea of ${label}`);
  const nativeName = () => nameInput().findNativeInput().getElement();
  const nativeText = (label: string) => textarea(label).findNativeTextarea().getElement();
  const fillName = (value: string) => act(async () => nameInput().setInputValue(value));
  const fillSql = (value: string) => act(async () => textarea('SQL').setTextareaValue(value));
  const enterInName = () => userEvent.type(nativeName(), '{Enter}');
  /** Presses Retry as a user does, focus included. */
  const retry = () => userEvent.click(button('Retry'));
  /** No field shows an error, and none of the controls is marked or has the focus. */
  const untouched = (...controls: HTMLElement[]) => {
    const errors = createWrapper()
      .findAllFormFields()
      .map((each) => each.findError()?.getElement().textContent);
    expect(errors.filter(Boolean)).toEqual([]);
    expect(controls.filter((each) => each.getAttribute('aria-invalid') === 'true')).toEqual([]);
    expect(controls).not.toContain(document.activeElement);
  };
  /** Opens the page with a read that fails, each time with a reason of its own. */
  const openFailing = async (path: string, operation: string) => {
    const held = present(athena.handlers[operation], operation);
    let times = 0;
    athena.handlers[operation] = () => refused('InternalServerException', `Failure ${String((times += 1))}.`, 500);
    open(path);
    await says(/Failure 1\./);
    return held;
  };
  const createdDetail = () =>
    waitFor(() => expect(createWrapper().findKeyValuePairs()?.getElement().textContent).toContain('By  day'));

  it.each([
    ['untouched', '', ''],
    ['filled', NAME, SQL],
  ])('reads the work groups again beside %s fields, and neither checks nor sends', async (_what, name, sql) => {
    const held = await openFailing(NEW_A, GROUPS);
    const unchecked = () => {
      untouched(choiceField('Work group').select.findTrigger().getElement(), nativeName(), nativeText('SQL'));
      expect([nativeName().value, nativeText('SQL').value]).toEqual([name, sql]);
      expect(athena.asks(CREATE)).toEqual([]);
    };
    if (name !== '') await fillName(name);
    if (sql !== '') await fillSql(sql);
    await retry();
    await says(/Failure 2\./);
    expect(athena.asks(GROUPS)).toHaveLength(2);
    unchecked();
    athena.handlers[GROUPS] = held;
    await retry();
    await waitFor(() => expect(groupShown()).toMatch(/^a/));
    expect(athena.asks(GROUPS)).toHaveLength(3);
    expect(screen.queryByText(/Failure/)).toBeNull();
    unchecked();
    // The form's own button still checks and sends.
    athena.handlers[CREATE] = accepted;
    await press('Create prepared statement');
    if (name === '') {
      expect(document.activeElement).toBe(nativeName());
      expect(athena.asks(CREATE)).toEqual([]);
    } else {
      await createdDetail();
      expect(athena.asks(CREATE)).toEqual([{ StatementName: NAME, WorkGroup: 'a', QueryStatement: SQL }]);
    }
  });

  it('leaves Enter in a field to the form, and presses no Retry', async () => {
    const held = await openFailing(NEW_A, GROUPS);
    await enterInName();
    expect(errorOf('Statement name')).toBe('Enter a statement name.');
    expect(errorOf('SQL')).toBe('Enter the SQL.');
    expect(athena.asks(GROUPS)).toHaveLength(1);
    expect(athena.asks(CREATE)).toEqual([]);

    athena.handlers[GROUPS] = held;
    athena.handlers[CREATE] = accepted;
    await retry();
    await waitFor(() => expect(groupShown()).toMatch(/^a/));
    await fillSql(SQL);
    await fillName(NAME);
    await enterInName();
    await createdDetail();
    expect(athena.asks(CREATE)).toEqual([{ StatementName: NAME, WorkGroup: 'a', QueryStatement: SQL }]);
  });

  it('opens the edit form with nothing marked, focused or sent', async () => {
    const held = await openFailing(EDIT, GET);
    athena.handlers[GET] = held;
    await retry();
    await screen.findByRole('button', { name: 'Save changes' });
    expect(nativeText('SQL').value).toBe(SQL);
    expect(athena.asks(GET)).toHaveLength(2);
    untouched(nativeText('SQL'), nativeText('Description'));
    expect(isOff('Save changes')).toBe(true);
    expect(athena.asks(UPDATE)).toEqual([]);
  });
});

describe('editing a prepared statement', () => {
  const save = () => press('Save changes');
  const canSave = () => !button('Save changes').hasAttribute('disabled');
  const opened = async () => {
    const view = open(EDIT);
    await screen.findByRole('button', { name: 'Save changes' });
    return view;
  };

  it('starts from the saved statement, its name and group fixed, with nothing to save', async () => {
    await opened();
    expect(control('SQL').value).toBe(SQL);
    expect(control('Description').value).toBe('By  day');
    expect(createWrapper().findAllFormFields()).toHaveLength(2);
    expect(createWrapper().findSelect()).toBeNull();
    expect(canSave()).toBe(false);
    await enter('SQL', 'SELECT 1');
    expect(canSave()).toBe(true);
    await enter('SQL', SQL);
    expect(canSave()).toBe(false);
  });

  it.each([
    ['the SQL alone', { SQL: 'SELECT 2' }, { QueryStatement: 'SELECT 2' }],
    ['the description alone', { Description: ' new ' }, { QueryStatement: SQL, Description: ' new ' }],
    ['both', { SQL: 'SELECT 2', Description: 'new' }, { QueryStatement: 'SELECT 2', Description: 'new' }],
  ])('sends %s with what the update requires', async (_what, entered, sent) => {
    athena.handlers[UPDATE] = accepted;
    const view = await opened();
    for (const [label, value] of Object.entries(entered)) await enter(label, value);
    await save();
    await says('Details');
    expect(view.address()).toBe(DETAIL);
    expect(flashText()).toBe(`Prepared statement ${NAME} updated.`);
    expect(athena.asks(UPDATE)).toEqual([{ StatementName: NAME, WorkGroup: 'a', ...sent }]);
  });

  it('keeps the saved line breaks when only the description changes', async () => {
    const QueryStatement = 'SELECT 1,\r\n2';
    athena.handlers[GET] = () => answered({ QueryStatement });
    athena.handlers[UPDATE] = accepted;
    await opened();
    await enter('SQL', 'SELECT 1,\n23');
    await enter('SQL', 'SELECT 1,\n2');
    expect(canSave()).toBe(false);
    await enter('Description', 'new');
    await save();
    await says('Details');
    expect(athena.asks(UPDATE)[0]).toMatchObject({ QueryStatement, Description: 'new' });
  });

  it('says how to go on instead of clearing a description or the SQL', async () => {
    await opened();
    expect(pageText()).toContain('Keep the current description or enter a replacement.');
    await enter('Description', '');
    expect(errorOf('Description')).toBe('A saved description cannot be cleared.');
    await save();
    expect(document.activeElement).toBe(control('Description'));
    await enter('Description', 'By  day');
    expect(errorOf('Description')).toBeUndefined();
    await enter('SQL', '');
    expect(errorOf('SQL')).toBe('Enter the SQL.');
    await save();
    expect(athena.asks(UPDATE)).toEqual([]);
  });
});

describe('deleting a prepared statement', () => {
  const confirm = async () => {
    await press('Delete');
    await typeInDialog(NAME);
    await pressInDialog('Delete');
  };

  it('asks for the exact name in its group, and deletes that pair alone', async () => {
    athena.handlers[DELETE] = accepted;
    const view = open(DETAIL);
    await says('Details');
    await press('Delete');
    expect(dialogText()).toContain(`Delete prepared statement ${NAME} from the local emulator?`);
    expect(dialogText()).toContain('from work group a');
    expect(dialogText()).toContain(`Type ${NAME} to confirm.`);
    for (const typed of ['', NAME.toLowerCase()]) {
      await typeInDialog(typed);
      await pressInDialog('Delete');
    }
    expect(athena.asks(DELETE)).toEqual([]);
    athena.handlers[LIST] = () => listed('other');
    await typeInDialog(NAME);
    await pressInDialog('Delete');
    await shows('other');
    expect(view.address()).toBe(LIST_A);
    expect(flashText()).toBe(`Prepared statement ${NAME} deleted.`);
    expect(athena.asks(DELETE)).toEqual([{ WorkGroup: 'a', StatementName: NAME }]);
  });

  it('says that it was deleted when its detail answers first and the list is refused', async () => {
    athena.handlers[DELETE] = accepted;
    open(DETAIL);
    await says('Details');
    athena.handlers[GET] = missing;
    const answer = athena.hold(LIST);
    await confirm();
    await says('Loading prepared statements…');
    expect(flashText()).toBe(`Prepared statement ${NAME} deleted.`);
    await answer(0, refused('InternalServerException', 'Try later.', 500));
    await says('Could not load prepared statements.');
    expect(flashText()).toBe(`Prepared statement ${NAME} deleted.`);
  });

  it('shows why one deleted outside was refused, and reads on its own after that', async () => {
    open(DETAIL);
    await says('Details');
    athena.handlers[DELETE] = () => refused('ResourceNotFoundException', 'It was not found in a.');
    athena.handlers[GET] = missing;
    await confirm();
    await waitFor(() =>
      expect(dialogText()).toMatch(
        /Delete prepared statement failed\..*ResourceNotFoundException: It was not found in a\./,
      ),
    );
    expect(present(dialog(), 'the dialog').getElement().querySelector('input')?.value).toBe(NAME);
    expect(flashText()).toBe('');
    await pressInDialog('Cancel');
    expect(dialog()).toBeUndefined();
    expect(screen.getByText('Details')).toBeTruthy();
    await press('Refresh');
    await says('Prepared statement not found.');
    expect(flashText()).toBe('');
  });
});

/** Every write, from its open form or dialog with something to send, up to pressing its button. */
const WRITES: [write: string, operation: string, path: string, submit: () => Promise<unknown>, kept: () => unknown][] =
  [
    [
      'Create',
      CREATE,
      NEW_A,
      async () => {
        await waitFor(() => expect(groupShown()).toMatch(/^a/));
        await enter('Statement name', NAME);
        await enter('SQL', SQL);
        await press('Create prepared statement');
      },
      () => [control('Statement name').value, control('SQL').value],
    ],
    [
      'Update',
      UPDATE,
      EDIT,
      async () => {
        await screen.findByRole('button', { name: 'Save changes' });
        await enter('SQL', SQL);
        await enter('Description', NAME);
        await press('Save changes');
      },
      () => [control('Description').value, control('SQL').value],
    ],
    [
      'Delete',
      DELETE,
      DETAIL,
      async () => {
        await says('Details');
        await press('Delete');
        await typeInDialog(NAME);
        await pressInDialog('Delete');
      },
      () => [dialog()?.getElement().querySelector('input')?.value, SQL],
    ],
  ];

describe('every write', () => {
  const submitButton = (write: string) => {
    const label = { Create: 'Create prepared statement', Update: 'Save changes', Delete: 'Delete' }[write];
    const scope = write === 'Delete' ? present(dialog(), 'the dialog').getElement() : document.body;
    return present(
      [...scope.querySelectorAll('button')].find(({ textContent }) => /…$/.test(textContent) || textContent === label),
      `the button of ${write}`,
    );
  };

  it.each(WRITES)('%s is sent once while it is pending', async (write, operation, path, submit) => {
    const answer = athena.hold(operation);
    open(path);
    await submit();
    await act(async () => {
      fireEvent.click(submitButton(write));
      const form = document.querySelector('form');
      if (form !== null) fireEvent.submit(form);
    });
    expect(athena.asks(operation)).toHaveLength(1);
    expect(flashText()).toBe('');
    await answer(0, accepted());
    await waitFor(() => expect(flashText()).toMatch(/^Prepared statement .* (created|updated|deleted)\.$/));
    expect(athena.asks(operation)).toHaveLength(1);
  });

  it.each(WRITES)('%s shows each refusal beside what was entered, and can be sent again', async (...row) => {
    const [write, operation, path, submit, kept] = row;
    const view = open(path);
    const again = () => act(async () => fireEvent.click(submitButton(write)));
    athena.handlers[operation] = () => refused('InvalidRequestException', 'Not like this.');
    await submit();
    await says(`${write} prepared statement failed.`);
    expect(pageText()).toContain('InvalidRequestException: Not like this.');
    expect(kept()).toEqual([NAME, SQL]);

    athena.handlers[operation] = () => refused('AccessDeniedException', 'No permission.');
    await again();
    await says(`Access denied. ${operation} was refused: No permission.`);
    athena.handlers[operation] = () => refused('EmulatorUnavailable', 'Connection refused.', 502);
    await again();
    await waitFor(() => expect(pageText()).toMatch(/The emulator did not answer\..*Start the emulator\./));
    athena.handlers[operation] = () => Promise.reject(new TypeError('Failed to fetch'));
    await again();
    await waitFor(() => expect(pageText()).toMatch(/engine at .* did not answer\..*Start the EmuForge engine\./));
    expect(kept()).toEqual([NAME, SQL]);
    expect(flashText()).toBe('');
    expect(view.address()).toBe(path);

    athena.handlers[operation] = accepted;
    await again();
    await waitFor(() => expect(flashText()).toMatch(/^Prepared statement .* (created|updated|deleted)\.$/));
    expect(athena.asks(operation)).toHaveLength(5);
    expect(new Set(athena.asks(operation).map((input) => JSON.stringify(input))).size).toBe(1);
  });

  it.each(WRITES)('%s is unavailable once the emulator says it lacks it', async (write, operation, path, submit) => {
    athena.handlers[operation] = notImplemented;
    open(path);
    await submit();
    await says('Not implemented by the emulator');
    const action = write.toLowerCase();
    expect(pageText()).toContain(
      `501 Not Implemented for ${operation}, so Studio cannot ${action} prepared statements.`,
    );
    expect(submitButton(write).disabled).toBe(true);
    if (write === 'Delete') {
      await pressInDialog('Cancel');
      await press('Delete');
      expect(dialogText()).toContain('Not implemented by the emulator');
    }
  });

  it.each(WRITES)(
    '%s says nothing on another page when it is answered late',
    async (_write, operation, path, submit) => {
      const answer = athena.hold(operation);
      const view = open(path);
      await submit();
      await view.go(listPath(PATH, 'b'));
      await shows(NAME);
      await answer(0, accepted());
      expect(view.address()).toBe(listPath(PATH, 'b'));
      expect(flashText()).toBe('');
      await view.go(path);
      expect(flashText()).toBe('');
    },
  );
});

it.each([
  ['create', NEW_A, ['Work group', 'Statement name', 'SQL', 'Description - optional']],
  ['edit', EDIT, ['SQL', 'Description']],
])(
  'the %s form gives each of its parts a place of its own, so that none touches the next',
  async (_what, path, labels) => {
    open(path);
    await waitFor(() => expect(createWrapper().findAllFormFields()).toHaveLength(labels.length));
    const identity = createWrapper().findKeyValuePairs();
    const parts = [...(identity === null ? [] : [identity]), ...labels.map(field)];
    expect(parts).toHaveLength(path === EDIT ? 3 : 4);
    const places = parts.map((part) => present(part.getElement().parentElement, 'the place of a part'));
    expect(new Set(places).size).toBe(places.length);
  },
);

describe('cancelling a form', () => {
  it.each([
    ['the create form', NEW_A, LIST_A, 'SQL', ''],
    ['the edit form', EDIT, DETAIL, 'SQL', SQL],
  ])('leaves %s at once while nothing differs, and asks before it drops what was entered', async (...row) => {
    const [, path, origin, label, start] = row;
    const view = open(path);
    await waitFor(() => control(label));
    await enter(label, 'SELECT 3');
    await press('Cancel');
    expect(dialogText()).toContain('Discard what you entered?');
    await pressInDialog('Keep editing');
    expect(control(label).value).toBe('SELECT 3');
    await enter(label, start);
    await press('Cancel');
    expect(view.address()).toBe(origin);
    await view.go(path);
    await waitFor(() => expect(control(label).value).toBe(start));
    await enter(label, 'SELECT 3');
    await press('Cancel');
    await pressInDialog('Discard');
    expect(view.address()).toBe(origin);
  });

  it('counts another group as entered, and returns to the group it came from', async () => {
    const view = open(NEW_A);
    await waitFor(() => expect(groupShown()).toMatch(/^a/));
    await choiceField('Work group').choose('b');
    await press('Cancel');
    await pressInDialog('Discard');
    expect(view.address()).toBe(LIST_A);
  });
});
