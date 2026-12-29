import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { itemPath, listPath, NAMED_QUERIES_PATH, newPath, QUERY_EXECUTIONS_PATH } from '../paths';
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
import { useAthenaPage, type QueryDraft } from '../shared/visit';
import { RunQueryPage } from './page';
import { findReturnedCatalogs } from './returned-catalog';

const GROUPS = 'ListWorkGroups';
const GROUP = 'GetWorkGroup';
const CATALOGS = 'ListDataCatalogs';
const DATABASES = 'ListDatabases';
const START = 'StartQueryExecution';

const NEW = newPath(QUERY_EXECUTIONS_PATH);
const NEW_A = newPath(QUERY_EXECUTIONS_PATH, 'a');
const NEW_B = newPath(QUERY_EXECUTIONS_PATH, 'b');
const HISTORY_A = listPath(QUERY_EXECUTIONS_PATH, 'a');
const SAVED = itemPath(NAMED_QUERIES_PATH, '1', 'a');
const SQL = ' SELECT  1\n\tFROM t ';
const GUIDANCE = 'Choose a database for this query.';

const NAMED: QueryDraft = { kind: 'named', workGroup: 'a', sql: SQL, database: 'sales' };

function Saved({ draft }: { draft: QueryDraft }) {
  const { visit } = useAthenaPage();
  return <button onClick={() => visit.openInEditor(draft)}>Open</button>;
}

const pagesWith =
  (draft: QueryDraft): Pages =>
  ({ pathname, connection }) =>
    pathname === NEW ? (
      <RunQueryPage connection={connection} />
    ) : (
      <AthenaVisit connection={connection}>
        <Saved draft={draft} />
      </AthenaVisit>
    );
const pages = pagesWith(NAMED);

let athena: FakeAthena;

/** The databases of each catalog, in pages. */
function holding(held: Record<string, string[][]>) {
  athena.handlers[CATALOGS] = paged('DataCatalogsSummary', [
    Object.keys(held).map((CatalogName) => ({ CatalogName, Type: 'GLUE' })),
  ]);
  athena.handlers[DATABASES] = (input, signal) =>
    paged(
      'DatabaseList',
      (held[String(input.CatalogName)] ?? [[]]).map((page) => page.map((Name) => ({ Name }))),
    )(input, signal);
}

const settings = (Name: string, Configuration = {}) => Response.json({ WorkGroup: { Name, Configuration } });

beforeEach(() => {
  athena = new FakeAthena().install();
  athena.handlers[GROUPS] = paged('WorkGroups', [[{ Name: 'primary' }, { Name: 'a' }, { Name: 'b' }]]);
  athena.handlers[GROUP] = ({ WorkGroup }) => settings(String(WorkGroup));
  athena.handlers[START] = () => Response.json({ QueryExecutionId: 'run-1' });
  athena.handlers.ListBuckets = () =>
    new Response(
      '<ListAllMyBucketsResult><Buckets><Bucket><Name>out</Name></Bucket></Buckets></ListAllMyBucketsResult>',
    );
  holding({ AwsDataCatalog: [['x'], ['sales']], away: [['other']] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const says = (text: string | RegExp) => screen.findByText(text);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => act(async () => fireEvent.click(button(name)));
const formField = (label: string) =>
  present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    `field ${label}`,
  );
const fieldError = (label: string) => formField(label).findError()?.getElement().textContent;
const sqlField = () => present(formField('SQL').findControl()?.findTextarea() ?? null, 'the SQL');
const sql = () => sqlField().getTextareaValue();
const writeSql = (text: string) => act(async () => sqlField().setTextareaValue(text));
const input = (label: string) => present(formField(label).findControl()?.findInput() ?? null, `input of ${label}`);
const type = (label: string, text: string) => act(async () => input(label).setInputValue(text));

const AGE = 'Maximum age in minutes - optional';
const REUSE = 'Reuse results';

const isBlocked = () => {
  const review = button('Review query');
  return review.hasAttribute('disabled') || review.getAttribute('aria-disabled') === 'true';
};
/** The text that describes a button, such as why Review query is disabled. */
const describes = (name: string) =>
  document.getElementById(button(name).getAttribute('aria-describedby') ?? '')?.textContent;
const reason = () => describes('Review query');
const ready = () => waitFor(() => expect(isBlocked()).toBe(false));
/** The open dialog. A closed one is not rendered. */
const dialog = () => createWrapper().findModal();
const openDialog = () => waitFor(() => present(dialog(), 'the dialog'));
const dialogText = async () => (await openDialog()).getElement().textContent;
const dialogInput = () => present(dialog()?.findContent().findInput() ?? null, 'the input of the dialog');
const dialogButton = (name: string) =>
  present(
    dialog()
      ?.findFooter()
      ?.findAllButtons()
      .find((each) => each.getElement().textContent === name),
    `${name} in the dialog`,
  );

async function review() {
  await press('Review query');
  return dialogText();
}

const closeReview = () => act(async () => dialogButton('Cancel').click());

async function confirm(word = 'run') {
  await review();
  await act(async () => dialogInput().setInputValue(word));
  await act(async () => dialogButton('Run query').click());
}

/** The requests that ran something, without the token of each. */
const started = () =>
  athena
    .asks(START)
    .map((ask) => Object.fromEntries(Object.entries(ask).filter(([key]) => key !== 'ClientRequestToken')));

async function open(path = NEW_A, given = pages) {
  const view = renderAthena(athena, path, given);
  await screen.findByRole('button', { name: 'Review query' });
  return view;
}

async function openSaved(draft: QueryDraft) {
  const view = renderAthena(athena, SAVED, pagesWith(draft));
  await press('Open');
  await screen.findByRole('button', { name: 'Review query' });
  return view;
}

describe('the work group of a run', () => {
  it('shows what the group says of output, on entry and on refresh', async () => {
    athena.handlers[GROUP] = () =>
      settings('primary', {
        ResultConfiguration: { OutputLocation: 's3://group/results/' },
        ManagedQueryResultsConfiguration: { Enabled: false },
        EnforceWorkGroupConfiguration: true,
      });
    await open(NEW);
    await waitFor(() => expect(document.body.textContent).toContain('s3://group/results/'));
    const facts = () => createWrapper().findKeyValuePairs()?.getElement().textContent;
    expect(facts()).toBe('Output locations3://group/results/Managed resultsDisabledEnforce work group settingsYes');
    expect(document.body.textContent).toContain(
      'Choose an output location or use a work group with result storage configured. Work group settings can override your output settings.',
    );
    athena.handlers[GROUP] = () => settings('primary');
    await press('Refresh work group settings');
    await waitFor(() =>
      expect(facts()).toBe(
        'Output locationNo value returnedManaged resultsNo value returnedEnforce work group settingsNo value returned',
      ),
    );
    expect(athena.asks(GROUP)).toEqual([{ WorkGroup: 'primary' }, { WorkGroup: 'primary' }]);
  });

  it('keeps what was entered when the form changes the group, and shows the new group alone', async () => {
    const answers = athena.hold(GROUP);
    const view = await open();
    await ready();
    await writeSql(SQL);
    await answers(0, settings('a', { ResultConfiguration: { OutputLocation: 's3://of-a/' } }));
    await waitFor(() => expect(document.body.textContent).toContain('s3://of-a/'));
    await choiceField('Work group').choose('b');
    expect(view.address()).toBe(NEW_B);
    await says('Loading work group settings…');
    expect(document.body.textContent).not.toContain('s3://of-a/');
    expect(sql()).toBe(SQL);
    await ready();
    await confirm();
    expect(started()).toEqual([{ QueryString: SQL, WorkGroup: 'b' }]);
  });

  it('starts an empty form for a group reached another way', async () => {
    const view = await open();
    await writeSql(SQL);
    await view.go(NEW_B);
    expect(sql()).toBe('');
    await view.go(-1);
    expect(sql()).toBe('');
  });

  it.each([
    ['refused', () => refused('InvalidRequestException', 'Not now.'), /Not now\./, true],
    [
      'denied',
      () => refused('AccessDeniedException', 'No permission.'),
      /GetWorkGroup was refused: No permission\./,
      true,
    ],
    ['unanswered', () => refused('EmulatorUnavailable', 'Gone.', 502), 'The emulator did not answer', true],
    ['not implemented', () => refused('NotImplemented', 'No.', 501), /501 Not Implemented for GetWorkGroup/, false],
  ])('runs without an output while the settings are %s', async (_what, answer, reason, retries) => {
    athena.handlers[GROUP] = answer;
    await open();
    await says(reason);
    expect(screen.queryByRole('button', { name: 'Retry' }) !== null).toBe(retries);
    if (retries) {
      athena.handlers[GROUP] = () => settings('a', { ResultConfiguration: { OutputLocation: 's3://back/' } });
      await press('Retry');
      await waitFor(() => expect(document.body.textContent).toContain('s3://back/'));
      expect(screen.queryByText(reason)).toBeNull();
      athena.handlers[GROUP] = answer;
      await press('Refresh work group settings');
      await says(reason);
      expect(document.body.textContent).not.toContain('s3://back/');
    }
    await writeSql('SELECT 1');
    await confirm();
    expect(started()).toEqual([{ QueryString: 'SELECT 1', WorkGroup: 'a' }]);
    expect(flashText()).toBe('Query execution run-1 submitted.');
  });

  it.each([
    ['gone', newPath(QUERY_EXECUTIONS_PATH, 'gone'), 'Work group gone not found. Choose a work group.'],
    ['no longer listed as primary', NEW, 'Choose a work group.'],
  ])('runs nothing for a group that is %s', async (_what, path, error) => {
    athena.handlers[GROUPS] = paged('WorkGroups', [[{ Name: 'a' }]]);
    await open(path);
    await says(error);
    await writeSql('SELECT 1');
    expect(isBlocked()).toBe(true);
    await press('Review query');
    expect(dialog()).toBeNull();
    expect(athena.asks(GROUP)).toEqual([]);
  });

  it('says why the groups could not be read, and goes on after Retry', async () => {
    athena.handlers[GROUPS] = () => Promise.reject(new TypeError('Failed to fetch'));
    await open();
    await says(/did not answer/);
    expect(isBlocked()).toBe(true);
    athena.handlers[GROUPS] = paged('WorkGroups', [[{ Name: 'a' }]]);
    await press('Retry');
    await ready();
  });

  it('keeps nothing of the target before', async () => {
    athena.handlers[GROUP] = () => settings('a', { ResultConfiguration: { OutputLocation: 's3://first/' } });
    const view = await open();
    await waitFor(() => expect(document.body.textContent).toContain('s3://first/'));
    await writeSql(SQL);
    const answers = athena.hold(GROUP);
    await view.switchTarget('second');
    await answers(0, settings('a'));
    expect(document.body.textContent).not.toContain('s3://first/');
    expect(sql()).toBe('');
  });
});

describe('the review of a run', () => {
  it('runs nothing without SQL, and says so at the field', async () => {
    await open();
    await ready();
    for (const text of ['', ' \n']) {
      await writeSql(text);
      await press('Review query');
      expect(fieldError('SQL')).toBe('Enter the SQL to run.');
    }
    expect(document.activeElement).toBe(sqlField().findNativeTextarea().getElement());
    expect(dialog()).toBeNull();
  });

  it('runs nothing on typing, on a closed review, on another word or on an edit', async () => {
    await open();
    await ready();
    await writeSql(SQL);
    await review();
    await closeReview();
    expect(dialog()).toBeNull();
    await confirm('Run');
    expect(dialogButton('Run query').isDisabled()).toBe(true);
    await closeReview();
    await writeSql('SELECT 2');
    expect(dialog()).toBeNull();
    expect(athena.asks(START)).toEqual([]);
    await confirm();
    expect(started()).toEqual([{ QueryString: 'SELECT 2', WorkGroup: 'a' }]);
  });

  it('shows exactly what it sends', async () => {
    athena.handlers[GROUP] = () => settings('a', { ResultConfiguration: { OutputLocation: 's3://group/' } });
    await open();
    await ready();
    await waitFor(() => expect(document.body.textContent).toContain('s3://group/'));
    await writeSql(SQL);
    await press('Add parameter');
    await type('Parameter 1', " 'one' ");
    const text = await review();
    for (const part of [
      'This SQL can change or remove data in the local emulator.',
      SQL,
      " 'one' ",
      'Work groupa',
      'Data catalogNot set',
      'DatabaseNot set',
      'Output locationNot set',
      'Work group output locations3://group/',
      'Work group settings can override your output settings.',
    ]) {
      expect(text).toContain(part);
    }
  });

  it.each([
    ['enforces its settings', true, true, 'Yes'],
    ['enforces its settings over no output settings', true, false, 'Yes'],
    ['does not enforce its settings', false, true, 'No'],
    ['returned no enforcement', undefined, true, 'No value returned'],
  ])('says when the group %s', async (_what, enforced, withOutput, value) => {
    athena.handlers[GROUP] = () =>
      settings('a', enforced === undefined ? {} : { EnforceWorkGroupConfiguration: enforced });
    await open();
    await ready();
    await writeSql(SQL);
    if (withOutput) await type('Expected bucket owner', '123456789012');
    const text = await review();
    expect(text).toContain(`Enforce work group settings${value}`);
    expect(text.includes('This work group enforces its settings over your output settings.')).toBe(
      enforced === true && withOutput,
    );
    expect(text).toContain('Work group settings can override your output settings.');
    await closeReview();
    await confirm();
    expect(started()).toEqual([
      {
        QueryString: SQL,
        WorkGroup: 'a',
        ...(withOutput && { ResultConfiguration: { ExpectedBucketOwner: '123456789012' } }),
      },
    ]);
  });

  it.each([
    ['refused', () => refused('MetadataException', 'Not now.'), /Not now\./],
    ['not implemented', () => refused('NotImplemented', 'No.', 501), /501 Not Implemented for GetWorkGroup/],
    ['unanswered', () => refused('EmulatorUnavailable', 'Gone.', 502), 'The emulator did not answer'],
  ])('says that the settings of the group are unknown when their read was %s, and runs', async (_what, answer, why) => {
    athena.handlers[GROUP] = answer;
    await open();
    await says(why);
    await writeSql(SQL);
    const text = await review();
    expect(text).toContain(
      'Work group settingsCould not be loaded. The output location and enforcement of this work group are unknown.',
    );
    expect(text).toContain('Work group settings can override your output settings.');
    for (const known of ['Work group output location', 'Enforce work group settings', 'No value returned']) {
      expect(text).not.toContain(known);
    }
    await closeReview();
    await confirm();
    expect(started()).toEqual([{ QueryString: SQL, WorkGroup: 'a' }]);
  });

  it('says that the settings of the group are still loading, and shows them once they are read', async () => {
    const answers = athena.hold(GROUP);
    await open();
    await ready();
    await writeSql(SQL);
    await review();
    const shown = () => dialog()?.getElement().textContent;
    expect(shown()).toContain(
      'Work group settingsStill loading. The output location and enforcement of this work group are not known yet.',
    );
    expect(shown()).not.toContain('Enforce work group settings');
    await answers(0, settings('a', { EnforceWorkGroupConfiguration: true }));
    await waitFor(() => expect(shown()).toContain('Enforce work group settingsYes'));
    expect(shown()).toContain('Work group output locationNo value returned');
    expect(shown()).not.toContain('Still loading');
    expect(athena.asks(START)).toEqual([]);
  });

  it('leads to the execution in its group, whether or not the settings were read', async () => {
    athena.hold(GROUP);
    const view = await open();
    await ready();
    await writeSql(SQL);
    await confirm();
    expect(view.address()).toBe(itemPath(QUERY_EXECUTIONS_PATH, 'run-1', 'a'));
    expect(flashText()).toBe('Query execution run-1 submitted.');
  });

  it('sends one request while it is pending, and another token for the next', async () => {
    const answers = athena.hold(START);
    const view = await open();
    await ready();
    await writeSql('SELECT 1');
    await confirm();
    await act(async () => {
      fireEvent.keyDown(dialogInput().findNativeInput().getElement(), { key: 'Enter', keyCode: 13 });
      dialogButton('Cancel').click();
    });
    expect(dialog()).not.toBeNull();
    expect(athena.asks(START)).toHaveLength(1);
    await answers(0, refused('TooManyRequestsException', 'Slow down.'));
    await waitFor(() => expect(dialog()).toBeNull());
    await confirm();
    await answers(1, Response.json({ QueryExecutionId: 'run-2' }));
    await waitFor(() => expect(view.address()).toBe(itemPath(QUERY_EXECUTIONS_PATH, 'run-2', 'a')));
    const [first, second] = athena.asks(START).map(({ ClientRequestToken }) => ClientRequestToken);
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
  });

  it.each([
    ['another group', (view: Awaited<ReturnType<typeof open>>) => view.go(NEW_B)],
    ['another target', (view: Awaited<ReturnType<typeof open>>) => view.switchTarget('second')],
  ])('reports no success after a move to %s', async (_what, move) => {
    const answers = athena.hold(START);
    const view = await open();
    await ready();
    await writeSql('SELECT 1');
    await confirm();
    await waitFor(() => expect(athena.asks(START)).toHaveLength(1));
    await move(view);
    const before = view.address();
    await answers(0, Response.json({ QueryExecutionId: 'late' }));
    expect(view.address()).toBe(before);
    expect(flashText()).not.toContain('late');
    expect(dialog()).toBeNull();
    expect(sql()).toBe('');
  });
});

describe('what a run sends', () => {
  const base = { QueryString: 'SELECT ?', WorkGroup: 'a' };
  const cases: [string, () => Promise<void>, object][] = [
    ['the SQL and its group alone', async () => undefined, {}],
    [
      'a catalog alone',
      () => choiceField('Data catalog').choose('away'),
      { QueryExecutionContext: { Catalog: 'away' } },
    ],
    [
      'a catalog with its database',
      async () => {
        await choiceField('Data catalog').choose('away');
        await choiceField('Database').choose('other');
      },
      { QueryExecutionContext: { Catalog: 'away', Database: 'other' } },
    ],
    [
      'an output location with its options',
      async () => {
        await choiceField('Output bucket').choose('out');
        await type('Output prefix', 'my runs/');
        await type('Expected bucket owner', '000000000000');
        await choiceField('Object ownership').choose('BUCKET_OWNER_FULL_CONTROL');
        await choiceField('Encryption mode').choose('SSE_S3');
      },
      {
        ResultConfiguration: {
          OutputLocation: 's3://out/my runs/',
          ExpectedBucketOwner: '000000000000',
          AclConfiguration: { S3AclOption: 'BUCKET_OWNER_FULL_CONTROL' },
          EncryptionConfiguration: { EncryptionOption: 'SSE_S3' },
        },
      },
    ],
    [
      'parameters in their order, less one removed',
      async () => {
        for (const [at, text] of ["'b'", 'gone', ' 1 '].entries()) {
          await press('Add parameter');
          await type(`Parameter ${String(at + 1)}`, text);
        }
        await press('Remove parameter 2');
      },
      { ExecutionParameters: ["'b'", ' 1 '] },
    ],
    [
      'reuse on without an age',
      () => choiceField(REUSE).choose('Yes'),
      { ResultReuseConfiguration: { ResultReuseByAgeConfiguration: { Enabled: true } } },
    ],
    [
      'reuse off without an age',
      () => choiceField(REUSE).choose('No'),
      { ResultReuseConfiguration: { ResultReuseByAgeConfiguration: { Enabled: false } } },
    ],
    [
      'reuse on with an age of zero',
      async () => {
        await choiceField(REUSE).choose('Yes');
        await type(AGE, '0');
      },
      { ResultReuseConfiguration: { ResultReuseByAgeConfiguration: { Enabled: true, MaxAgeInMinutes: 0 } } },
    ],
    [
      'reuse off with an age',
      async () => {
        await choiceField(REUSE).choose('No');
        await type(AGE, '60');
      },
      { ResultReuseConfiguration: { ResultReuseByAgeConfiguration: { Enabled: false, MaxAgeInMinutes: 60 } } },
    ],
  ];

  it.each(cases)('is %s', async (_what, fill, members) => {
    await open();
    await ready();
    await writeSql(base.QueryString);
    await fill();
    await ready();
    await confirm();
    expect(started()).toStrictEqual([{ ...base, ...members }]);
  });

  it('shows its rules first, and refuses what breaks them', async () => {
    await open();
    await ready();
    expect(formField(AGE).findConstraint()?.getElement().textContent).toBe('Whole minutes from 0 to 10080.');
    expect(formField('Expected bucket owner').findConstraint()?.getElement().textContent).toBe('12 digits.');
    await says('Enter one SQL expression per parameter, in order.');
    await writeSql('SELECT ?');
    await press('Add parameter');
    await type(AGE, '5');
    await type('Expected bucket owner', '12');
    await press('Review query');
    expect(fieldError('Parameter 1')).toBe('Enter an SQL expression, or remove this parameter.');
    expect(fieldError(REUSE)).toBe('Choose Yes or No, or clear the maximum age.');
    expect(fieldError('Expected bucket owner')).toBe('Enter an account number of 12 digits.');
    for (const age of ['1.5', '-1', '10081']) {
      await type(AGE, age);
      expect(fieldError(AGE)).toBe('Enter whole minutes from 0 to 10080.');
    }
    await press('Review query');
    expect(dialog()).toBeNull();
    expect(athena.asks(START)).toEqual([]);
  });
});

describe('Retry among the fields', () => {
  /** A failed read of each kind, with a loaded query whose whole context is read. */
  const reads: [string, string, boolean][] = [
    ['work groups', GROUPS, true],
    ['work group settings', GROUP, false],
    ['data catalogs', CATALOGS, true],
    ['databases', DATABASES, true],
  ];
  const LOCATION = 's3://returned/';
  /** The settings of the group, as returned, are in the form. Nothing that a Retry started is still under way. */
  const settled = async () => {
    await waitFor(() => expect(createWrapper().findKeyValuePairs()?.getElement().textContent).toContain(LOCATION));
    await ready();
  };
  /** Opens the form with a read that fails, each time with a reason of its own. */
  const openFailing = async (operation: string) => {
    athena.handlers[GROUP] = () => settings('a', { ResultConfiguration: { OutputLocation: LOCATION } });
    const held = present(athena.handlers[operation], operation);
    let times = 0;
    athena.handlers[operation] = () => refused('MetadataException', `Failure ${String((times += 1))}.`);
    await openSaved(NAMED);
    await says(/Failure 1\./);
    return held;
  };
  const enterIn = (label: string) => userEvent.type(input(label).findNativeInput().getElement(), '{Enter}');
  const nativeSql = () => sqlField().findNativeTextarea().getElement();
  const untouched = () => {
    expect(dialog()).toBeNull();
    const fields = createWrapper().findAllFormFields();
    expect(fields.map((field) => field.findError()?.getElement().textContent).filter(Boolean)).toEqual([]);
    expect(nativeSql().getAttribute('aria-invalid')).not.toBe('true');
    expect(document.activeElement).not.toBe(nativeSql());
    expect(athena.asks(START)).toEqual([]);
  };

  it.each(reads)('reads the %s again, and neither reviews nor checks nor runs', async (_what, operation, blocks) => {
    const held = await openFailing(operation);
    if (!blocks) await ready();
    expect(isBlocked()).toBe(blocks);
    for (const [at, text] of [SQL, ''].entries()) {
      await writeSql(text);
      await press('Retry');
      await says(new RegExp(`Failure ${String(at + 2)}\\.`));
      expect(athena.asks(operation)).toHaveLength(at + 2);
      untouched();
    }
    await writeSql(SQL);
    athena.handlers[operation] = held;
    await press('Retry');
    await settled();
    expect(screen.queryByText(/Failure/)).toBeNull();
    untouched();
    await confirm();
    expect(started()).toEqual([
      {
        QueryString: SQL,
        WorkGroup: 'a',
        QueryExecutionContext: { Catalog: 'AwsDataCatalog', Database: 'sales' },
      },
    ]);
  });

  it('leaves Enter in a field to the review, and presses no Retry', async () => {
    await openFailing(GROUP);
    await ready();
    await press('Add parameter');
    await type('Parameter 1', '1');
    await writeSql('');
    await enterIn('Parameter 1');
    expect(fieldError('SQL')).toBe('Enter the SQL to run.');
    expect(document.activeElement).toBe(nativeSql());
    expect(dialog()).toBeNull();
    await writeSql(SQL);
    await enterIn('Parameter 1');
    expect((await openDialog()).findHeader().getElement().textContent).toBe('Run this query?');
    expect(athena.asks(GROUP)).toHaveLength(1);
    expect(athena.asks(START)).toEqual([]);
  });

  it('does nothing on Enter while the query is blocked', async () => {
    await openFailing(CATALOGS);
    await press('Add parameter');
    await enterIn('Parameter 1');
    untouched();
    expect(athena.asks(CATALOGS)).toHaveLength(1);
  });
});

describe('the context of a new query', () => {
  it('says what it still needs after another catalog is chosen', async () => {
    await open();
    await choiceField('Data catalog').choose('away');
    await choiceField('Database').choose('other');
    await ready();
    const answers = athena.hold(DATABASES);
    await choiceField('Data catalog').choose('AwsDataCatalog');
    await waitFor(() => expect(isBlocked()).toBe(true));
    expect(reason()).toBe('Wait for the check of the database.');
    await answers(0, refused('MetadataException', 'No metastore.'));
    await says(/No metastore\./);
    expect(reason()).toBe('Could not load databases, so the database could not be checked.');
    holding({ AwsDataCatalog: [['x']], away: [['other']] });
    await press('Retry');
    await says('Choose a database for AwsDataCatalog.');
    expect(reason()).toBe('Choose a database for AwsDataCatalog or Not set.');
    await choiceField('Database').choose('');
    await ready();
  });
});

describe('a refused run', () => {
  it('stays in the form alone when it repeats the SQL', async () => {
    const reason = "line 1:1: mismatched input 'SELEC'.  Expecting: 'ALTER'";
    athena.handlers[START] = () => refused('InvalidRequestException', reason);
    const view = await open();
    await ready();
    await writeSql('SELEC 1');
    await press('Add parameter');
    await type('Parameter 1', '7');
    await choiceField(REUSE).choose('No');
    await confirm();
    await waitFor(() => expect(dialog()).toBeNull());

    const shown = createWrapper()
      .findAllAlerts()
      .map((alert) => alert.getElement());
    expect(shown.map(({ textContent }) => textContent)).toEqual([
      `Run query failed.InvalidRequestException: ${reason}`,
    ]);
    expect(present(shown[0], 'the reason').closest('[aria-live], [role="alert"], [role="status"]')).toBeNull();
    const announced = [...document.querySelectorAll('[aria-live], [role="alert"], [role="status"]')];
    expect(announced.map(({ textContent }) => textContent).join()).toContain('Run query failed.');
    expect(announced.filter(({ textContent }) => textContent.includes('SELEC'))).toEqual([]);
    expect(flashText()).toBe('');

    expect(sql()).toBe('SELEC 1');
    expect(input('Parameter 1').getInputValue()).toBe('7');
    expect(choiceField(REUSE).shown()).toContain('No');
    await view.go(HISTORY_A);
    await view.go(-1);
    expect(document.body.textContent).not.toContain('SELEC');
  });

  const MISTYPED = 'SELEC 42';
  const unsure = 'The query may have been accepted. Check the query executions before you run it again.';

  it.each([
    [
      'denied',
      () => refused('AccessDeniedException', 'No permission.'),
      'StartQueryExecution was refused: No permission.',
      undefined,
    ],
    [
      'unanswered by the emulator',
      () => refused('EmulatorUnavailable', 'Gone.', 502),
      'The emulator did not answer. Gone.',
      'Start the emulator.',
    ],
    [
      'unanswered by the engine',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'The EmuForge engine at',
      'Start the EmuForge engine.',
    ],
  ])('can be tried again when it was %s', async (_what, answer, reason, start) => {
    athena.handlers[START] = answer;
    await open();
    await ready();
    await writeSql(SQL);
    await confirm();
    await waitFor(() => expect(createWrapper().findAlert()?.getElement().textContent).toContain(reason));
    const shown = createWrapper().findAlert()?.getElement().textContent;
    if (start === undefined) {
      expect(shown).not.toContain('Start the');
      expect(shown).not.toContain(unsure);
    } else {
      expect(shown).toContain(`${start}${unsure}Connection status`);
      expect(shown?.split('Start the')).toHaveLength(2);
      expect(shown).not.toContain(SQL);
      expect(screen.getByRole('link', { name: 'Connection status' }).getAttribute('href')).toBe('/');
      expect(screen.getByRole('link', { name: 'query executions' }).getAttribute('href')).toBe(HISTORY_A);
    }
    expect(sql()).toBe(SQL);
    // Nothing is sent again until it is reviewed and confirmed again.
    expect(athena.asks(START)).toHaveLength(1);
    athena.handlers[START] = () => Response.json({ QueryExecutionId: 'run-1' });
    await confirm();
    expect(flashText()).toBe('Query execution run-1 submitted.');
  });

  it('is unavailable once the emulator does not implement it', async () => {
    athena.handlers[START] = () => refused('NotImplemented', 'No.', 501);
    await open();
    await ready();
    await writeSql(SQL);
    await confirm();
    await says(/501 Not Implemented for StartQueryExecution, so Studio cannot run queries\./);
    expect(isBlocked()).toBe(true);
    expect(sql()).toBe(SQL);
  });

  it.each([
    ['names no execution', () => Response.json({}), 'The response did not identify the query execution.'],
    [
      'breaks off, with the SQL in it',
      () =>
        new Response(`{"QueryExecutionId": ${MISTYPED}`, { headers: { 'content-type': 'application/x-amz-json-1.1' } }),
      '',
    ],
  ])('may have been accepted when the answer %s', async (_what, answer, reason) => {
    athena.handlers[START] = answer;
    const view = await open();
    await ready();
    await writeSql(MISTYPED);
    await press('Add parameter');
    await type('Parameter 1', '7');
    await confirm();
    await waitFor(() => expect(dialog()).toBeNull());
    const alert = present(createWrapper().findAlert()?.getElement(), 'the reason');
    expect(alert.textContent).toContain(`Run query failed.The emulator's answer could not be read: ${reason}`);
    expect(alert.textContent.endsWith(unsure)).toBe(true);
    expect(alert.textContent).not.toContain('Start the');
    expect(within(alert).getByRole('link', { name: 'query executions' }).getAttribute('href')).toBe(HISTORY_A);
    expect(screen.queryByRole('link', { name: 'Connection status' })).toBeNull();

    expect(alert.closest('[aria-live], [role="alert"], [role="status"]')).toBeNull();
    const announced = [...document.querySelectorAll('[aria-live], [role="alert"], [role="status"]')];
    expect(announced.map(({ textContent }) => textContent).join()).toContain('Run query failed.');
    expect(announced.filter(({ textContent }) => /SELEC|accepted|could not be read/.test(textContent))).toEqual([]);
    expect(flashText()).toBe('');

    expect(view.address()).toBe(NEW_A);
    expect(sql()).toBe(MISTYPED);
    expect(input('Parameter 1').getInputValue()).toBe('7');
    expect(athena.asks(START)).toHaveLength(1);
    athena.handlers[START] = () => Response.json({ QueryExecutionId: 'run-1' });
    await confirm();
    expect(started()).toHaveLength(2);
    expect(flashText()).toBe('Query execution run-1 submitted.');
  });

  it('is not said to be accepted when it was refused with a reason', async () => {
    athena.handlers[START] = () => refused('InvalidRequestException', 'Not now.');
    await open();
    await ready();
    await writeSql(SQL);
    await confirm();
    await says(/Not now\./);
    expect(createWrapper().findAlert()?.getElement().textContent).toBe(
      'Run query failed.InvalidRequestException: Not now.',
    );
    expect(screen.queryByRole('link', { name: 'query executions' })).toBeNull();
  });
});

describe('a saved query in the editor', () => {
  const PAIR = { Catalog: 'AwsDataCatalog', Database: 'sales' };
  const saved = () => screen.getByText('Saved database').parentElement?.textContent;
  const guides = () => {
    expect(saved()).toBe(`Saved databasesales${GUIDANCE}`);
    expect(isBlocked()).toBe(true);
  };

  it('waits for its pair, found on later pages, and runs in it', async () => {
    const answers = athena.hold(DATABASES);
    await openSaved(NAMED);
    expect(sql()).toBe(SQL);
    expect(flashText()).toBe('Query loaded into editor.');
    guides();
    await answers(0, Response.json({ DatabaseList: [{ Name: 'x' }], NextToken: 't1' }));
    guides();
    await writeSql('SELECT 2');
    guides();
    await press('Review query');
    expect(dialog()).toBeNull();
    await answers(1, Response.json({ DatabaseList: [{ Name: 'sales' }] }));
    await ready();
    expect(saved()).toBe('Saved databasesales');
    expect(athena.asks(START)).toEqual([]);
    await confirm();
    expect(started()).toEqual([{ QueryString: 'SELECT 2', WorkGroup: 'a', QueryExecutionContext: PAIR }]);
  });

  it.each([
    ['its catalog', { away: [['other']] }, 'Data catalog AwsDataCatalog not found.', undefined],
    [
      'its database',
      { AwsDataCatalog: [['x'], ['y']], away: [['other']] },
      undefined,
      'Database sales not found in AwsDataCatalog.',
    ],
  ])('runs nothing while %s is missing, until a listed pair is chosen', async (_what, held, noCatalog, noDatabase) => {
    holding(held);
    await openSaved(NAMED);
    await waitFor(() => expect(document.body.textContent).not.toContain('Checking'));
    expect(choiceField('Data catalog').error()).toBe(noCatalog);
    expect(choiceField('Database').error()).toBe(noDatabase);
    expect(choiceField('Database').shown()).toContain('sales');
    guides();
    await writeSql('SELECT 2');
    guides();
    await choiceField('Data catalog').choose('away');
    await waitFor(() => expect(choiceField('Database').error()).toBe('Choose a database for away.'));
    guides();
    await choiceField('Database').choose('other');
    await ready();
    await confirm();
    expect(started()).toEqual([
      { QueryString: 'SELECT 2', WorkGroup: 'a', QueryExecutionContext: { Catalog: 'away', Database: 'other' } },
    ]);
  });

  it('asks again once its verified database was cleared by another catalog', async () => {
    await openSaved(NAMED);
    await ready();
    await choiceField('Data catalog').choose('away');
    await waitFor(() => expect(choiceField('Database').error()).toBe('Choose a database for away.'));
    guides();
    await choiceField('Data catalog').choose('AwsDataCatalog');
    await ready();
    await confirm();
    expect(started()).toEqual([{ QueryString: SQL, WorkGroup: 'a', QueryExecutionContext: PAIR }]);
  });

  it.each([
    ['whose catalog is missing', { away: [['sales', 'other']] }],
    ['whose database is missing', { AwsDataCatalog: [['x']], away: [['sales', 'other']] }],
    ['that was verified', { AwsDataCatalog: [['sales']], away: [['sales', 'other']] }],
  ])('takes no database of the same name in another catalog for one %s, until it is chosen', async (_what, held) => {
    holding(held);
    await openSaved(NAMED);
    await waitFor(() => expect(document.body.textContent).not.toContain('Checking'));
    await choiceField('Data catalog').choose('away');
    await waitFor(() => expect(athena.asks(DATABASES).at(-1)?.CatalogName).toBe('away'));
    await waitFor(() => expect(isBlocked()).toBe(true));
    expect(choiceField('Database').error()).toBe('Choose a database for away.');
    expect(choiceField('Database').shown()).toBe('Choose a database');
    guides();
    await writeSql('SELECT 2');
    guides();
    await press('Review query');
    expect(dialog()).toBeNull();
    await choiceField('Database').choose('sales');
    await ready();
    await confirm();
    expect(started()).toEqual([
      { QueryString: 'SELECT 2', WorkGroup: 'a', QueryExecutionContext: { Catalog: 'away', Database: 'sales' } },
    ]);
  });

  it('takes a replacement for the catalog it was chosen in alone', async () => {
    holding({ AwsDataCatalog: [['x']], away: [['other', 'sales']], third: [['other', 'sales']], bare: [[]] });
    await openSaved(NAMED);
    await choiceField('Data catalog').choose('away');
    await choiceField('Database').choose('other');
    await ready();
    for (const catalog of ['third', 'bare', 'third']) {
      await choiceField('Data catalog').choose(catalog);
      await waitFor(() => expect(isBlocked()).toBe(true));
      expect(choiceField('Database').error()).toBe(`Choose a database for ${catalog}.`);
      guides();
    }
    expect(athena.asks(START)).toEqual([]);
  });

  it.each([
    ['catalogs', CATALOGS],
    ['databases', DATABASES],
  ])('runs nothing while the %s cannot be read, and goes on after Retry', async (_what, operation) => {
    const held = present(athena.handlers[operation], operation);
    athena.handlers[operation] = () => refused('MetadataException', 'No metastore.');
    await openSaved(NAMED);
    await says(/No metastore\./);
    guides();
    athena.handlers[operation] = held;
    await press('Retry');
    await ready();
  });

  it('offers no way to leave the pair out', async () => {
    await openSaved(NAMED);
    await ready();
    for (const label of ['Data catalog', 'Database']) {
      const field = choiceField(label);
      await field.open();
      await waitFor(() => expect(field.options().length).toBeGreaterThan(0));
      expect(field.list()).not.toContain('Not set');
      await field.close();
    }
  });

  it('stays with its query when the form changes the group, and goes with the document', async () => {
    const view = await openSaved(NAMED);
    await ready();
    await choiceField('Work group').choose('b');
    expect(view.address()).toBe(NEW_B);
    await ready();
    expect(sql()).toBe(SQL);
    expect(choiceField('Database').shown()).toContain('sales');
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    expect(sql()).toBe('');
    expect(screen.queryByText('Saved database')).toBeNull();
  });

  it('opens a prepared statement as its exact command in its group, and does not try another spelling', async () => {
    const command = 'EXECUTE "Of:Mine"';
    athena.handlers[START] = () => refused('InvalidRequestException', 'No such statement.');
    await openSaved({ kind: 'statement', workGroup: 'b', sql: command });
    expect(sql()).toBe(command);
    await ready();
    expect(choiceField('Work group').shown()).toContain('b');
    expect(screen.queryByText('Saved database')).toBeNull();
    for (const [at, text] of ["'z'", "'a'"].entries()) {
      await press('Add parameter');
      await type(`Parameter ${String(at + 1)}`, text);
    }
    expect(athena.asks(START)).toEqual([]);
    await confirm();
    await says(/No such statement\./);
    const sent = { QueryString: command, WorkGroup: 'b', ExecutionParameters: ["'z'", "'a'"] };
    expect(started()).toEqual([sent]);
    await writeSql(`${command} `);
    await confirm();
    await waitFor(() => expect(started()).toEqual([sent, { ...sent, QueryString: `${command} ` }]));
  });
});

describe('a copy of an execution in the editor', () => {
  const COPY = { kind: 'execution', workGroup: 'b', sql: SQL } as const;
  const RESOLVE = 'Choose a catalog to resolve this database or clear it.';
  const REPLACE = 'Choose another database or catalog, or clear this database.';
  const WAIT_CATALOG = 'Wait for the check of the data catalog.';
  const WAIT_DATABASE = 'Wait for the check of the database.';
  const UNREAD_CATALOGS = 'Could not load data catalogs, so this database could not be checked.';
  const UNREAD_DATABASES = 'Could not load databases, so the database could not be checked.';
  const original = () => screen.queryByText('Original database')?.parentElement?.textContent;
  const blockedWith = (guidance: string) => {
    expect(original()).toBe(`Original databasesales${guidance}`);
    expect(isBlocked()).toBe(true);
  };
  const run = async (context?: object) => {
    await ready();
    expect(athena.asks(START)).toEqual([]);
    await confirm();
    expect(started()).toStrictEqual([
      { QueryString: SQL, WorkGroup: 'b', ...(context && { QueryExecutionContext: context }) },
    ]);
  };

  it('opens with exactly what the execution returned, and runs only what was reviewed', async () => {
    const parameters = [" 'x y'", '1', " 'x y'"];
    await openSaved({ ...COPY, catalog: 'AwsDataCatalog', database: 'sales', parameters });
    expect(sql()).toBe(SQL);
    expect(flashText()).toBe('Query loaded into editor.');
    await ready();
    expect(choiceField('Work group').shown()).toContain('b');
    expect(parameters.map((_, at) => input(`Parameter ${String(at + 1)}`).getInputValue())).toEqual(parameters);
    expect(original()).toBe('Original databasesales');
    await review();
    await closeReview();
    expect(athena.asks(START)).toEqual([]);
    await type('Parameter 2', '2');
    await confirm();
    expect(started()).toStrictEqual([
      {
        QueryString: SQL,
        WorkGroup: 'b',
        QueryExecutionContext: { Catalog: 'AwsDataCatalog', Database: 'sales' },
        ExecutionParameters: [" 'x y'", '2', " 'x y'"],
      },
    ]);
    expect(athena.asks(START)[0]?.ClientRequestToken).toBeTruthy();
  });

  it('leaves out a context and parameters that were not returned', async () => {
    await openSaved(COPY);
    expect(original()).toBeUndefined();
    expect(screen.queryByText('Parameter 1')).toBeNull();
    await run();
  });

  it('checks a catalog that came alone, and sends it alone', async () => {
    const answers = athena.hold(CATALOGS);
    await openSaved({ ...COPY, catalog: 'away' });
    expect(choiceField('Data catalog').shown()).toContain('away');
    expect(isBlocked()).toBe(true);
    await answers(0, Response.json({ DataCatalogsSummary: [{ CatalogName: 'x' }], NextToken: 't1' }));
    expect(isBlocked()).toBe(true);
    await answers(1, Response.json({ DataCatalogsSummary: [{ CatalogName: 'away' }] }));
    await run({ Catalog: 'away' });
    expect(athena.asks(DATABASES)).toEqual([]);
  });

  it('runs nothing in a lone catalog that is gone, until it is left out', async () => {
    await openSaved({ ...COPY, catalog: 'gone' });
    await waitFor(() => expect(choiceField('Data catalog').error()).toBe('Data catalog gone not found.'));
    expect(isBlocked()).toBe(true);
    await choiceField('Data catalog').choose('');
    await run();
  });

  it.each([
    ['with its database', { database: 'sales' }, { Database: 'sales' }],
    ['alone', {}, {}],
  ])('finds a catalog that is returned in lower case %s, under its listed name', async (_what, given, sent) => {
    const view = await openSaved({ ...COPY, catalog: 'awsdatacatalog', ...given });
    await ready();
    expect(choiceField('Data catalog').shown()).toContain('AwsDataCatalog');
    await press('Cancel');
    expect(view.address()).toBe(listPath(QUERY_EXECUTIONS_PATH, 'b'));
    await view.go(SAVED);
    await press('Open');
    await run({ Catalog: 'AwsDataCatalog', ...sent });
  });

  const catalogsOn = (...on: string[][]) => {
    athena.handlers[CATALOGS] = paged(
      'DataCatalogsSummary',
      on.map((page) => page.map((CatalogName) => ({ CatalogName, Type: 'GLUE' }))),
    );
  };
  const AMBIGUOUS = 'More than one listed catalog can be this one. Choose the catalog for this query.';
  const originalCatalog = () => screen.queryByText('Original data catalog')?.parentElement?.textContent;

  it.each([
    ['neither spelled so', ['Mixed', 'MIXED'], 'MIXED'],
    ['the first spelled so, for the other', ['mixed', 'Mixed'], 'Mixed'],
    ['the last spelled so, for the other', ['Mixed', 'mixed'], 'Mixed'],
    ['one spelled so, for that one', ['Mixed', 'mixed'], 'mixed'],
  ])('chooses none of two catalogs that a returned name can stand for, %s', async (_what, names, chosen) => {
    holding(Object.fromEntries(names.map((each) => [each, [['sales']]])));
    catalogsOn(...names.map((each) => [each]));
    await openSaved({ ...COPY, catalog: 'mixed', database: 'sales' });
    await waitFor(() => expect(originalCatalog()).toBe(`Original data catalogmixed${AMBIGUOUS}`));
    blockedWith(RESOLVE);
    expect(choiceField('Data catalog').shown()).toBe('Choose a data catalog');
    expect(choiceField('Data catalog').error()).toBeUndefined();
    expect(choiceField('Database').isLocked()).toBe(true);
    await press('Review query');
    expect(dialog()).toBeNull();
    expect(athena.asks(DATABASES)).toEqual([]);
    const field = choiceField('Data catalog');
    await field.open();
    await waitFor(() => expect(field.options()).toHaveLength(1));
    await field.loadMore();
    await waitFor(() => expect(field.options()).toHaveLength(2));
    await act(async () => field.select.selectOptionByValue(chosen));
    await run({ Catalog: chosen, Database: 'sales' });
    expect(originalCatalog()).toBeUndefined();
  });

  it('knows a returned catalog only once every page was read, also when one is spelled so', async () => {
    const answers = athena.hold(CATALOGS);
    await openSaved({ ...COPY, catalog: 'mixed', database: 'sales' });
    await answers(0, Response.json({ DataCatalogsSummary: [{ CatalogName: 'mixed' }], NextToken: 't1' }));
    blockedWith(WAIT_CATALOG);
    expect(athena.asks(DATABASES)).toEqual([]);
    await answers(1, refused('MetadataException', 'No second page.'));
    await says(/No second page\./);
    blockedWith(UNREAD_CATALOGS);
    expect(choiceField('Database').error()).toBeUndefined();
    holding({ mixed: [['sales']], away: [[]] });
    catalogsOn(['mixed'], ['away']);
    await press('Retry');
    await run({ Catalog: 'mixed', Database: 'sales' });
  });

  it('names the operation whose list led round', async () => {
    athena.handlers[CATALOGS] = () => Response.json({ DataCatalogsSummary: [], NextToken: 't1' });
    const search = findReturnedCatalogs(athena.endpoint, 'mixed', new AbortController().signal);
    await expect(search).rejects.toMatchObject({ failure: { kind: 'other', operation: CATALOGS } });
  });

  it('runs nothing in the one catalog that was found before the list led round', async () => {
    holding({ mixed: [['sales']] });
    athena.handlers[CATALOGS] = ({ NextToken: token }) =>
      Response.json({ DataCatalogsSummary: token === undefined ? [{ CatalogName: 'mixed' }] : [], NextToken: 't1' });
    await openSaved({ ...COPY, catalog: 'mixed', database: 'sales' });
    await says(/The emulator repeated a page token/);
    blockedWith(UNREAD_CATALOGS);
    expect(athena.asks(CATALOGS).map((ask) => ask.NextToken)).toEqual([undefined, 't1']);
    await press('Review query');
    expect(dialog()).toBeNull();
    expect(isBlocked()).toBe(true);
    expect(athena.asks(DATABASES)).toEqual([]);
    expect(athena.asks(START)).toEqual([]);
  });

  it('finds the other of two catalogs behind an empty page, and runs only in the one that is chosen', async () => {
    const answers = athena.hold(CATALOGS);
    await openSaved({ ...COPY, catalog: 'mixed', database: 'sales' });
    await answers(0, Response.json({ DataCatalogsSummary: [{ CatalogName: 'mixed' }], NextToken: 't1' }));
    blockedWith(WAIT_CATALOG);
    await answers(1, Response.json({ DataCatalogsSummary: [], NextToken: 't2' }));
    await waitFor(() => expect(athena.asks(CATALOGS).map((ask) => ask.NextToken)).toEqual([undefined, 't1', 't2']));
    blockedWith(WAIT_CATALOG);
    await answers(2, Response.json({ DataCatalogsSummary: [{ CatalogName: 'Mixed' }] }));
    await waitFor(() => expect(originalCatalog()).toBe(`Original data catalogmixed${AMBIGUOUS}`));
    blockedWith(RESOLVE);
    expect(choiceField('Data catalog').shown()).toBe('Choose a data catalog');
    await writeSql('SELECT 2');
    await writeSql(SQL);
    expect(isBlocked()).toBe(true);
    await press('Review query');
    expect(dialog()).toBeNull();
    expect(athena.asks(DATABASES)).toEqual([]);
    holding({ mixed: [['sales']], Mixed: [['sales']] });
    catalogsOn(['mixed'], [], ['Mixed']);
    await choiceField('Data catalog').choose('mixed');
    await run({ Catalog: 'mixed', Database: 'sales' });
  });

  it('asks for the one of two catalogs that came alone, or whose database was cleared', async () => {
    holding({ mixed: [[]], Mixed: [[]] });
    await openSaved({ ...COPY, catalog: 'mixed', database: 'sales' });
    await waitFor(() => expect(originalCatalog()).toBe(`Original data catalogmixed${AMBIGUOUS}`));
    await press('Clear database');
    expect(originalCatalog()).toBe(`Original data catalogmixed${AMBIGUOUS}`);
    expect(isBlocked()).toBe(true);
    const field = choiceField('Data catalog');
    await field.open();
    await waitFor(() => expect(field.options().length).toBeGreaterThan(0));
    expect(field.list()).not.toContain('Not set');
    await field.close();
    await field.choose('mixed');
    await run({ Catalog: 'mixed' });
  });

  it('asks before it discards the choice of one of two catalogs, and not before that choice', async () => {
    holding({ mixed: [[]], Mixed: [[]] });
    const view = await openSaved({ ...COPY, catalog: 'mixed' });
    await waitFor(() => expect(originalCatalog()).toBeDefined());
    await choiceField('Data catalog').choose('mixed');
    await press('Cancel');
    await says('Discard what you entered?');
    await press('Discard');
    await view.go(SAVED);
    await press('Open');
    await waitFor(() => expect(originalCatalog()).toBeDefined());
    await press('Cancel');
    expect(view.address()).toBe(listPath(QUERY_EXECUTIONS_PATH, 'b'));
  });

  it('takes no catalog for granted for a database that came alone, and finds it on a later page', async () => {
    await openSaved({ ...COPY, database: 'sales' });
    await waitFor(() => expect(choiceField('Work group').shown()).toContain('b'));
    blockedWith(RESOLVE);
    expect(choiceField('Data catalog').shown()).toBe('Choose a data catalog');
    expect(choiceField('Database').isLocked()).toBe(true);
    await writeSql('SELECT 2');
    await writeSql(SQL);
    blockedWith(RESOLVE);
    await press('Review query');
    expect(dialog()).toBeNull();
    expect(athena.asks(DATABASES)).toEqual([]);

    const answers = athena.hold(DATABASES);
    await choiceField('Data catalog').choose('AwsDataCatalog');
    blockedWith(WAIT_DATABASE);
    await answers(0, Response.json({ DatabaseList: [{ Name: 'Sales' }], NextToken: 't1' }));
    blockedWith(WAIT_DATABASE);
    await answers(1, Response.json({ DatabaseList: [{ Name: 'sales' }] }));
    await waitFor(() => expect(original()).toBe('Original databasesales'));
    expect(choiceField('Database').shown()).toContain('sales');
    await run({ Catalog: 'AwsDataCatalog', Database: 'sales' });
  });

  it.each([
    ['refused', () => refused('MetadataException', 'No metastore.'), /No metastore\./],
    ['not implemented', () => refused('NotImplemented', 'No.', 501), /501 Not Implemented for ListDataCatalogs/],
  ])('names the read of the catalogs that was %s, also once the database is cleared', async (_what, answer, reason) => {
    athena.handlers[CATALOGS] = answer;
    await openSaved({ ...COPY, catalog: 'away', database: 'sales' });
    await says(reason);
    blockedWith(UNREAD_CATALOGS);
    await press('Clear database');
    expect(original()).toBeUndefined();
    expect(isBlocked()).toBe(true);
    expect(document.body.textContent).toContain('Could not load data catalogs, so the catalog could not be checked.');
    expect(document.body.textContent).not.toContain('Wait for the check');
    expect(athena.asks(DATABASES)).toEqual([]);
  });

  it('says what is known of its catalog at every step, also once the database is cleared', async () => {
    const answers = athena.hold(CATALOGS);
    await openSaved({ ...COPY, catalog: 'gone', database: 'sales' });
    blockedWith(WAIT_CATALOG);
    expect(reason()).toBe(WAIT_CATALOG);
    await answers(0, refused('MetadataException', 'No metastore.'));
    await says(/No metastore\./);
    blockedWith(UNREAD_CATALOGS);
    await press('Retry');
    await waitFor(() => expect(athena.asks(CATALOGS)).toHaveLength(2));
    blockedWith(WAIT_CATALOG);
    await answers(1, Response.json({ DataCatalogsSummary: [{ CatalogName: 'away' }] }));
    await says('Data catalog gone not found.');
    blockedWith('Data catalog gone not found. Choose another catalog.');
    expect(choiceField('Data catalog').error()).toBe('Data catalog gone not found.');
    expect(choiceField('Database').error()).toBeUndefined();
    await press('Clear database');
    expect(original()).toBeUndefined();
    expect(isBlocked()).toBe(true);
    expect(reason()).toBe('Data catalog gone not found. Choose another catalog or Not set.');
    holding({ away: [[]] });
    await choiceField('Data catalog').choose('');
    await run();
  });

  it('waits for its catalog alone once the database is cleared', async () => {
    const answers = athena.hold(CATALOGS);
    await openSaved({ ...COPY, catalog: 'away', database: 'sales' });
    await press('Clear database');
    expect(isBlocked()).toBe(true);
    expect(reason()).toBe(WAIT_CATALOG);
    await answers(0, Response.json({ DataCatalogsSummary: [{ CatalogName: 'away' }] }));
    await run({ Catalog: 'away' });
  });

  it('says that the database chosen in place of its own is cleared with it', async () => {
    await openSaved({ ...COPY, catalog: 'away', database: 'sales' });
    await says('Database sales not found in away.');
    expect(document.body.textContent).not.toContain('Also clears');
    await choiceField('Database').choose('other');
    await ready();
    expect(original()).toBe('Original databasesales');
    expect(describes('Clear database')).toBe('Also clears the chosen database other.');
    await press('Clear database');
    expect(document.body.textContent).not.toContain('Also clears');
    expect(choiceField('Database').shown()).not.toContain('other');
    await run({ Catalog: 'away' });
  });

  it('checks a replacement in the next catalog, and looks for its own database there when it lacks that one', async () => {
    holding({ away: [['other']], third: [['x']] });
    await openSaved({ ...COPY, catalog: 'away', database: 'sales' });
    await says('Database sales not found in away.');
    await choiceField('Database').choose('other');
    await ready();
    const answers = athena.hold(DATABASES);
    const before = athena.asks(DATABASES).length;
    await choiceField('Data catalog').choose('third');
    await waitFor(() => expect(athena.asks(DATABASES)).toHaveLength(before + 1));
    blockedWith(WAIT_DATABASE);
    await answers(0, refused('MetadataException', 'No metastore.'));
    await says(/No metastore\./);
    blockedWith(UNREAD_DATABASES);
    await says('Also clears the chosen database other.');
    holding({ away: [['other']], third: [['x']] });
    await press('Retry');
    await says('Database sales not found in third.');
    blockedWith(REPLACE);
    expect(document.body.textContent).not.toContain('Also clears');
  });

  it('keeps the name through a failed search, and goes on after Retry', async () => {
    const held = present(athena.handlers[DATABASES], DATABASES);
    athena.handlers[DATABASES] = () => refused('MetadataException', 'No metastore.');
    await openSaved({ ...COPY, database: 'sales' });
    await choiceField('Data catalog').choose('AwsDataCatalog');
    await says(/No metastore\./);
    blockedWith(UNREAD_DATABASES);
    expect(choiceField('Database').error()).toBeUndefined();
    athena.handlers[DATABASES] = held;
    await press('Retry');
    await run({ Catalog: 'AwsDataCatalog', Database: 'sales' });
  });

  it.each([
    ['came alone', undefined],
    ['came with a catalog', 'away'],
  ])('takes a listed replacement for a database that %s and is not there', async (_what, catalog) => {
    await openSaved({ ...COPY, catalog, database: 'sales' });
    if (catalog === undefined) await choiceField('Data catalog').choose('away');
    await waitFor(() => expect(athena.asks(DATABASES)).toHaveLength(1));
    await says('Database sales not found in away.');
    expect(choiceField('Database').error()).toBe('Database sales not found in away.');
    expect(choiceField('Database').shown()).toContain('sales');
    blockedWith(REPLACE);
    await press('Review query');
    expect(dialog()).toBeNull();
    await choiceField('Database').choose('other');
    expect(choiceField('Database').error()).toBeUndefined();
    await run({ Catalog: 'away', Database: 'other' });
  });

  it('looks for the name in every catalog that is chosen', async () => {
    await openSaved({ ...COPY, database: 'sales' });
    await choiceField('Data catalog').choose('away');
    await says('Database sales not found in away.');
    expect(choiceField('Database').error()).toBe('Database sales not found in away.');
    blockedWith(REPLACE);
    await choiceField('Data catalog').choose('AwsDataCatalog');
    await run({ Catalog: 'AwsDataCatalog', Database: 'sales' });
  });

  it.each<[string, { catalog?: string }, () => Promise<unknown>, object | undefined]>([
    ['before a catalog is chosen', {}, () => press('Clear database'), undefined],
    [
      'and a catalog chosen after it',
      {},
      async () => {
        await press('Clear database');
        await choiceField('Data catalog').choose('AwsDataCatalog');
      },
      { Catalog: 'AwsDataCatalog' },
    ],
    [
      'after a catalog is chosen',
      {},
      async () => {
        await choiceField('Data catalog').choose('away');
        await press('Clear database');
      },
      { Catalog: 'away' },
    ],
    ['with its catalog', { catalog: 'AwsDataCatalog' }, () => press('Clear database'), { Catalog: 'AwsDataCatalog' }],
  ])('goes on without the database once it is cleared %s', async (_what, given, clear, context) => {
    await openSaved({ ...COPY, ...given, database: 'sales' });
    await clear();
    expect(original()).toBeUndefined();
    await run(context);
  });

  it('moves the focus on when the database is cleared, and asks before that is discarded', async () => {
    await openSaved({ ...COPY, database: 'sales' });
    await press('Clear database');
    expect(document.activeElement).toBe(choiceField('Data catalog').select.findTrigger().getElement());
    await press('Cancel');
    await says('Discard what you entered?');
  });

  it('leaves at once while nothing of it was changed', async () => {
    const view = await openSaved({ ...COPY, database: 'sales', parameters: ['1'] });
    await waitFor(() => expect(choiceField('Work group').shown()).toContain('b'));
    await press('Cancel');
    expect(view.address()).toBe(listPath(QUERY_EXECUTIONS_PATH, 'b'));
  });
});

describe('the hint on parameters', () => {
  const STATEMENT = 'Add one parameter for each ? placeholder in the prepared statement SQL, in the order they appear.';
  const NONE_RETURNED =
    'The execution returned no parameters. If its SQL or prepared statement has ? placeholders, add one parameter for each, in the order they appear.';
  const COPY = { kind: 'execution', workGroup: 'a', sql: 'EXECUTE "of"' } as const;

  it.each<[string, QueryDraft, string | undefined]>([
    ['a statement', { kind: 'statement', workGroup: 'a', sql: 'EXECUTE "of"', definition: "SELECT '?', ?" }, STATEMENT],
    ['a copy without parameters', COPY, NONE_RETURNED],
    ['a copy with none in its list', { ...COPY, parameters: [] }, NONE_RETURNED],
    ['a copy with parameters', { ...COPY, parameters: ['1'] }, undefined],
    ['a named query', NAMED, undefined],
  ])('fits %s, and adds no row', async (_what, draft, hint) => {
    await openSaved(draft);
    await says('Enter one SQL expression per parameter, in order.');
    for (const each of [STATEMENT, NONE_RETURNED]) {
      expect(screen.queryByText(each) !== null).toBe(each === hint);
    }
    const given = draft.kind === 'execution' ? (draft.parameters ?? []) : [];
    expect(screen.queryAllByRole('button', { name: /^Remove parameter/ })).toHaveLength(given.length);
  });
});

describe('the SQL of a prepared statement', () => {
  const definition = ' DELETE FROM t\n\tWHERE id = ? ';
  const command = 'EXECUTE "Of:Mine"';
  const STATEMENT: QueryDraft = { kind: 'statement', workGroup: 'a', sql: command, definition };
  const shown = () => [...document.querySelectorAll('*')].some(({ textContent }) => textContent === definition);

  it('is read on request above the parameters, and is not what runs', async () => {
    await openSaved(STATEMENT);
    await ready();
    expect(document.body.textContent).not.toContain('DELETE');
    expect(document.body.textContent).toContain(
      'For reference: only the text in the SQL field is submitted as the query.',
    );
    await press('Show SQL');
    expect(shown()).toBe(true);
    const place = button('Hide SQL').compareDocumentPosition(screen.getByText('Parameters'));
    expect(place).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(sql()).toBe(command);
    await press('Add parameter');
    await type('Parameter 1', '7');
    expect(await review()).not.toContain('DELETE');
    await closeReview();
    await confirm();
    expect(started()).toStrictEqual([{ QueryString: command, WorkGroup: 'a', ExecutionParameters: ['7'] }]);
  });

  it('is hidden again on another visit, and names the group it is from', async () => {
    await openSaved(STATEMENT);
    await ready();
    await press('Show SQL');
    await press('Hide SQL');
    expect(shown()).toBe(false);
    await press('Show SQL');
    await choiceField('Work group').choose('b');
    await ready();
    expect(sql()).toBe(command);
    expect(shown()).toBe(false);
    expect(document.body.textContent).toContain('Saved in work group a.');
  });

  it('is not offered where none was handed over', async () => {
    await openSaved({ kind: 'statement', workGroup: 'a', sql: command });
    expect(screen.queryByRole('button', { name: 'Show SQL' })).toBeNull();
  });
});

describe('the optional settings', () => {
  const section = (title: string) =>
    present(
      createWrapper()
        .findAllExpandableSections()
        .find((each) => each.findHeaderText()?.getElement().textContent === title),
      title,
    );
  const OUTPUT = 'Output settings - optional';
  const RESULT_REUSE = 'Result reuse - optional';
  const isOpen = (title: string) => section(title).findExpandedContent() !== null;
  const summary = (title: string) => section(title).findHeaderDescription()?.getElement().textContent;
  const toggle = (title: string) => act(async () => section(title).findExpandButton().click());

  it('are closed, and say in a line what is set in them', async () => {
    await open();
    await ready();
    for (const title of [OUTPUT, RESULT_REUSE]) {
      expect(isOpen(title)).toBe(false);
      expect(summary(title)).toBe('Not set');
      await toggle(title);
      expect(isOpen(title)).toBe(true);
    }
    await choiceField('Output bucket').choose('out');
    await type('Output prefix', 'my runs/');
    await type('Expected bucket owner', '000000000000');
    await choiceField('Object ownership').choose('BUCKET_OWNER_FULL_CONTROL');
    await choiceField('Encryption mode').choose('SSE_S3');
    await choiceField(REUSE).choose('No');
    await type(AGE, '0');
    await toggle(OUTPUT);
    await toggle(RESULT_REUSE);
    expect([isOpen(OUTPUT), isOpen(RESULT_REUSE)]).toEqual([false, false]);
    expect(summary(OUTPUT)).toBe('s3://out/my runs/ · Bucket owner 000000000000 · BUCKET_OWNER_FULL_CONTROL · SSE_S3');
    expect(summary(RESULT_REUSE)).toBe('No · Maximum age 0 minutes');
  });

  it.each([
    [OUTPUT, 'Expected bucket owner', '12', '000000000000'],
    [RESULT_REUSE, AGE, '10081', ''],
  ])('open over an error in %s, and stay open once it is corrected', async (title, label, wrong, right) => {
    await open();
    await ready();
    await writeSql('SELECT 1');
    await toggle(title);
    await type(label, wrong);
    await toggle(title);
    expect(isOpen(title)).toBe(false);
    await press('Review query');
    expect(dialog()).toBeNull();
    expect(isOpen(title)).toBe(true);
    await toggle(title);
    expect(isOpen(title)).toBe(true);
    expect(section(title).getElement().contains(document.activeElement)).toBe(true);
    await type(label, right);
    expect(fieldError(label)).toBeUndefined();
    expect(isOpen(title)).toBe(true);
  });
});

describe('a disabled work group', () => {
  const WARNING = 'Work group a is disabled. The emulator can refuse this query.';
  const warning = () => createWrapper().findAlert()?.getElement().textContent;

  it('is pointed out without holding the query back', async () => {
    athena.handlers[GROUPS] = paged('WorkGroups', [
      [
        { Name: 'a', State: 'DISABLED' },
        { Name: 'b', State: 'ENABLED' },
      ],
    ]);
    athena.hold(GROUP);
    await open();
    await ready();
    expect(warning()).toBe(WARNING);
    await writeSql('SELECT 1');
    await confirm();
    expect(started()).toEqual([{ QueryString: 'SELECT 1', WorkGroup: 'a' }]);
  });

  it('is known from its latest read', async () => {
    let State = 'DISABLED';
    athena.handlers[GROUP] = () => Response.json({ WorkGroup: { Name: 'a', State } });
    await open();
    await waitFor(() => expect(warning()).toBe(WARNING));
    State = 'ENABLED';
    await press('Refresh work group settings');
    await waitFor(() => expect(warning()).toBeUndefined());
  });
});

describe('Cancel', () => {
  it('leaves at once for the history of the group while nothing was entered', async () => {
    const view = await open();
    await ready();
    await press('Cancel');
    expect(view.address()).toBe(HISTORY_A);
  });

  it('leaves at once with a loaded query that was not changed', async () => {
    const view = await openSaved(NAMED);
    await ready();
    await press('Cancel');
    expect(view.address()).toBe(HISTORY_A);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['SQL', () => writeSql(SQL)],
    ['a parameter', () => press('Add parameter')],
    ['a catalog', () => choiceField('Data catalog').choose('away')],
    ['a reuse choice', () => choiceField(REUSE).choose('No')],
  ])('asks before it discards %s', async (_what, enter) => {
    const view = await open();
    await ready();
    await enter();
    await press('Cancel');
    await screen.findByText('Discard what you entered?');
    await press('Keep editing');
    expect(view.address()).toBe(NEW_A);
    await press('Cancel');
    await screen.findByText('Discard what you entered?');
    await press('Discard');
    expect(view.address()).toBe(HISTORY_A);
    expect(athena.asks(START)).toEqual([]);
  });

  it('counts another group as an edit, and goes back to the group it opened in', async () => {
    const view = await open();
    await ready();
    await choiceField('Work group').choose('b');
    await ready();
    await press('Cancel');
    await says('Discard what you entered?');
    await press('Keep editing');
    expect(view.address()).toBe(NEW_B);
    await press('Cancel');
    await press('Discard');
    expect(view.address()).toBe(HISTORY_A);
    expect(athena.asks(START)).toEqual([]);
  });

  it('leaves at once when the group is the one it opened in again', async () => {
    const view = await open();
    await ready();
    await choiceField('Work group').choose('b');
    await ready();
    await choiceField('Work group').choose('a');
    await ready();
    await press('Cancel');
    expect(view.address()).toBe(HISTORY_A);
  });

  it('still asks for another edit when only the group was put back', async () => {
    const view = await openSaved(NAMED);
    await ready();
    await writeSql('SELECT 2');
    await choiceField('Work group').choose('b');
    await ready();
    await press('Cancel');
    await says('Discard what you entered?');
    await press('Keep editing');
    await choiceField('Work group').choose('a');
    await ready();
    expect(sql()).toBe('SELECT 2');
    await press('Cancel');
    await says('Discard what you entered?');
    await press('Discard');
    expect(view.address()).toBe(HISTORY_A);
  });

  it('counts from primary where the address names no group', async () => {
    const view = await open(NEW);
    await ready();
    await choiceField('Work group').choose('b');
    await ready();
    await press('Cancel');
    await says('Discard what you entered?');
    await press('Keep editing');
    await choiceField('Work group').choose('primary');
    await ready();
    await press('Cancel');
    expect(view.address()).toBe(listPath(QUERY_EXECUTIONS_PATH, 'primary'));
    await view.go(NEW);
    await ready();
    await choiceField('Work group').choose('b');
    await ready();
    await press('Cancel');
    await press('Discard');
    expect(view.address()).toBe(listPath(QUERY_EXECUTIONS_PATH));
  });

  it('counts from the group shown once a query handed over went with the document', async () => {
    const view = await openSaved(NAMED);
    await ready();
    await choiceField('Work group').choose('b');
    await ready();
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    await ready();
    await press('Cancel');
    expect(view.address()).toBe(listPath(QUERY_EXECUTIONS_PATH, 'b'));
  });
});
