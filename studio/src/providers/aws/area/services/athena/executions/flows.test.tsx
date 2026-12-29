import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { creationDateText } from '../../../components/format-date';
import { itemPath, listPath, newPath, QUERY_EXECUTIONS_PATH, WORK_GROUPS_PATH } from '../paths';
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
import { AthenaVisit } from '../shared/athena-visit';
import { useAthenaPage, type QueryDraft } from '../shared/visit';
import { QueryExecutionPage } from './detail';
import { QueryExecutionsPage } from './list';
import { queryExecutionDraft, type ResultMode } from './requests';
import type * as Reread from './reread';

interface Wait {
  round: number;
  reread: () => void;
  running: boolean;
}

/** The waits between two reads of an execution. A case ends each by hand, so none rests on the time it takes. */
const { waits } = vi.hoisted(() => ({ waits: [] as Wait[] }));

vi.mock('./reread', async (original) => ({
  ...(await original<typeof Reread>()),
  afterRereadWait: (round: number, reread: () => void) => {
    const wait: Wait = { round, reread, running: true };
    waits.push(wait);
    return () => {
      wait.running = false;
    };
  },
}));

const running = () => waits.filter((wait) => wait.running);
/** Ends the one wait that is running, and gives its round. */
async function endWait(): Promise<number> {
  const wait = await waitFor(() => {
    expect(running()).toHaveLength(1);
    return present(running()[0], 'a wait');
  });
  wait.running = false;
  await act(async () => wait.reread());
  return wait.round;
}

const GROUPS = 'ListWorkGroups';
const LIST = 'ListQueryExecutions';
const BATCH = 'BatchGetQueryExecution';
const GET = 'GetQueryExecution';
const STOP = 'StopQueryExecution';
const RUNTIME = 'GetQueryRuntimeStatistics';
const RESULTS = 'GetQueryResults';

const HISTORY = listPath(QUERY_EXECUTIONS_PATH, 'a');
const DETAIL = itemPath(QUERY_EXECUTIONS_PATH, 'e1', 'a');
const OTHER_DETAIL = itemPath(QUERY_EXECUTIONS_PATH, 'e2', 'a');
const SUBMITTED = 1_798_419_221;

let handed: QueryDraft | undefined;

/** Stands for the query editor: it takes the draft of its visit and sends nothing. */
function Editor() {
  const { draft } = useAthenaPage().visit;
  useEffect(() => {
    handed = draft;
  }, [draft]);
  return <p>Editor</p>;
}

const pages: Pages = ({ pathname, connection }) => {
  if (pathname === QUERY_EXECUTIONS_PATH) return <QueryExecutionsPage connection={connection} />;
  if (pathname === newPath(QUERY_EXECUTIONS_PATH)) {
    return (
      <AthenaVisit connection={connection}>
        <Editor />
      </AthenaVisit>
    );
  }
  const segment = new RegExp(`^${QUERY_EXECUTIONS_PATH}/item/([^/]+)$`).exec(pathname)?.[1];
  if (segment === undefined) return <p>Elsewhere</p>;
  return <QueryExecutionPage connection={connection} params={{ id: decodeURIComponent(segment) }} />;
};

let athena: FakeAthena;

const summary = (QueryExecutionId: string, State = 'SUCCEEDED') => ({ QueryExecutionId, Status: { State } });
const batch = ({ QueryExecutionIds: ids }: Input) =>
  Response.json({ QueryExecutions: (ids as string[]).map((id) => summary(id)) });
const execution = (State: string, more: Input = {}, id = 'e1') =>
  Response.json({ QueryExecution: { ...summary(id, State), ...more } });
const listed = (...QueryExecutionIds: string[]) => Response.json({ QueryExecutionIds });

beforeEach(() => {
  waits.length = 0;
  handed = undefined;
  athena = new FakeAthena().install();
  athena.handlers[GROUPS] = paged('WorkGroups', [[{ Name: 'a' }, { Name: 'b' }]]);
  athena.handlers[BATCH] = batch;
  athena.handlers[GET] = ({ QueryExecutionId }) => execution('SUCCEEDED', {}, String(QueryExecutionId));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const press = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
/** Presses all that a pagination offers, and expects each to be disabled. */
async function pressEveryPage() {
  for (const name of ['Previous page', 'Page 1', 'Page 2', 'Next page']) {
    const button = screen.getByRole('button', { name });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await act(async () => fireEvent.click(button));
  }
}
/** Chooses 50 executions a page in the preferences of the history. */
async function chooseFiftyAPage() {
  const preferences = present(createWrapper().findCollectionPreferences(), 'the preferences');
  await act(async () => preferences.findTriggerButton().click());
  const modal = present(preferences.findModal(), 'the dialog');
  const sizes = present(modal.findPageSizePreference(), 'the page sizes').findOptions();
  const fifty = sizes.map((size) => size.findNativeInput()).find((input) => input.getElement().value === '50');
  await act(async () => present(fifty, 'the page size 50').click());
  await act(async () => present(modal.findConfirmButton(), 'Confirm').click());
}
const says = (text: string | RegExp) => screen.findByText(text);
const page = () => document.body.textContent;
const tables = () => createWrapper().findAllTables();
const table = (label: string) =>
  present(
    tables().find((each) => each.find('table')?.getElement().getAttribute('aria-label') === label),
    `the table ${label}`,
  );
const cells = (label: string) =>
  table(label)
    .findRows()
    .map((row) => [...row.getElement().children].map(({ textContent }) => textContent));
const headers = (label: string) =>
  table(label)
    .findColumnHeaders()
    .map((header) => header.getElement().textContent);
const shows = (...ids: string[]) => waitFor(() => expect(cells('Query executions').map(([, id]) => id)).toEqual(ids));
const pairs = () =>
  Object.fromEntries(
    createWrapper()
      .findAllKeyValuePairs()
      .flatMap((list) => list.findItems())
      .map((item) => [
        present(item.findLabel(), 'a label').getElement().textContent,
        present(item.findValue(), 'a value').getElement().textContent,
      ]),
  );
/** What the page says by itself: every live region and alert. */
const announced = () =>
  [...document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')]
    .map(({ textContent }) => textContent)
    .join('|');

describe('the history of a work group', () => {
  it('shows each summary beside its ID, in the order of the list, with no SQL and no diagnostics', async () => {
    athena.handlers[LIST] = () => listed('e1', 'e2', 'e3');
    athena.handlers[BATCH] = () =>
      Response.json({
        QueryExecutions: [
          {
            ...summary('e3', 'FAILED'),
            Query: 'SELECT secret',
            Status: {
              State: 'FAILED',
              StateChangeReason: 'secret_table is missing',
              AthenaError: { ErrorMessage: 'secret_table' },
            },
          },
          {
            QueryExecutionId: 'e1',
            WorkGroup: 'a',
            Query: 'SELECT secret',
            Status: { State: 'SUCCEEDED', SubmissionDateTime: SUBMITTED },
            Statistics: { TotalExecutionTimeInMillis: 1500, DataScannedInBytes: 0 },
          },
        ],
        UnprocessedQueryExecutionIds: [
          { QueryExecutionId: 'e2', ErrorCode: 'INVALID_INPUT', ErrorMessage: 'It is gone.' },
        ],
      });
    renderAthena(athena, HISTORY, pages);
    await says(/It is gone\./);
    expect(headers('Query executions')).toEqual([
      'State',
      'Query execution ID',
      'Submitted',
      'Duration',
      'Data scanned',
      'Work group',
    ]);
    expect(cells('Query executions')).toEqual([
      ['SUCCEEDED', 'e1', creationDateText(new Date(SUBMITTED * 1000)), '1,500 ms', '0 bytes', 'a'],
      ['Details unavailableINVALID_INPUT: It is gone.', 'e2', '', '', '', ''],
      ['FAILED', 'e3', '-', '-', '-', '-'],
    ]);
    expect(page()).not.toMatch(/secret/);
    expect(screen.getByRole('link', { name: 'e2' })).toHaveAttribute(
      'href',
      itemPath(QUERY_EXECUTIONS_PATH, 'e2', 'a'),
    );
    expect(athena.asks(BATCH)).toEqual([{ QueryExecutionIds: ['e1', 'e2', 'e3'] }]);
  });

  it('goes through the pages by their tokens, with one batch for each page read', async () => {
    athena.handlers[LIST] = paged('QueryExecutionIds', [['e1', 'e2'], ['e3']] as unknown as Input[][]);
    renderAthena(athena, HISTORY, pages);
    await shows('e1', 'e2');
    await press('Next page');
    await shows('e3');
    await press('Previous page');
    await shows('e1', 'e2');
    await press('Refresh');
    await waitFor(() => expect(athena.asks(BATCH)).toHaveLength(4));
    const first = { WorkGroup: 'a', MaxResults: 25 };
    expect(athena.asks(LIST)).toEqual([first, { ...first, NextToken: 't1' }, first, first]);
    const both = { QueryExecutionIds: ['e1', 'e2'] };
    expect(athena.asks(BATCH)).toEqual([both, { QueryExecutionIds: ['e3'] }, both, both]);
  });

  it('starts again from the first page, with the chosen size and with another group', async () => {
    athena.handlers[LIST] = paged('QueryExecutionIds', [['e1'], ['e2']] as unknown as Input[][]);
    const view = renderAthena(athena, HISTORY, pages);
    await shows('e1');
    await press('Next page');
    await shows('e2');
    await chooseFiftyAPage();
    await shows('e1');
    expect(athena.asks(LIST).at(-1)).toEqual({ WorkGroup: 'a', MaxResults: 50 });
    await press('Next page');
    await shows('e2');
    await choiceField('Work group').choose('b');
    await shows('e1');
    expect(view.address()).toBe(listPath(QUERY_EXECUTIONS_PATH, 'b'));
    expect(athena.asks(LIST).at(-1)).toEqual({ WorkGroup: 'b', MaxResults: 50 });
  });

  it('keeps the links when the summaries fail, and reads those alone again', async () => {
    athena.handlers[LIST] = () => listed('e1', 'e2');
    athena.handlers[BATCH] = () => refused('InternalServerException', 'Try later.', 500);
    renderAthena(athena, HISTORY, pages);
    await says('Could not load query execution details.');
    expect(cells('Query executions').map(([state, id]) => [id, state])).toEqual([
      ['e1', 'Details unavailable'],
      ['e2', 'Details unavailable'],
    ]);
    athena.handlers[BATCH] = batch;
    await press('Retry');
    await waitFor(() => expect(cells('Query executions')[1]?.[0]).toBe('SUCCEEDED'));
    expect(athena.asks(LIST)).toHaveLength(1);
    expect(athena.asks(BATCH)).toHaveLength(2);
  });

  it('asks for no summaries of an empty list, and leads to a new query in the group', async () => {
    const answer = athena.hold(LIST);
    const view = renderAthena(athena, HISTORY, pages);
    await says('Loading query executions…');
    await answer(0, listed());
    await says('No query executions found.');
    expect(athena.asks(BATCH)).toEqual([]);
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Run query' })));
    expect(view.address()).toBe(newPath(QUERY_EXECUTIONS_PATH, 'a'));
  });

  it.each([
    ['is not listed', () => Response.json({ WorkGroups: [{ Name: 'primary' }] }), /Work group .*gone.* not found/],
    ['cannot be looked up', () => refused('InternalServerException', 'Try later.', 500), 'Could not load work groups.'],
  ])('leads to a new query in the group asked for when that %s', async (_what, groups, said) => {
    athena.handlers[GROUPS] = groups;
    const view = renderAthena(athena, listPath(QUERY_EXECUTIONS_PATH, 'gone & B'), pages);
    await says(said);
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Run query' })));
    expect(view.address()).toBe(newPath(QUERY_EXECUTIONS_PATH, 'gone & B'));
    expect(athena.asks(LIST)).toEqual([]);
  });

  it('asks for no page again once one is not implemented, and still leads to a new query', async () => {
    athena.handlers[LIST] = ({ NextToken }) =>
      NextToken === undefined
        ? Response.json({ QueryExecutionIds: ['e1'], NextToken: 'more' })
        : refused('NotImplemented', 'Not implemented.', 501);
    const view = renderAthena(athena, HISTORY, pages);
    await shows('e1');
    await press('Next page');
    await says('Not implemented by the emulator');
    await pressEveryPage();
    await press('Refresh');
    expect(athena.asks(LIST)).toHaveLength(2);
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Run query' })));
    expect(view.address()).toBe(newPath(QUERY_EXECUTIONS_PATH, 'a'));
  });

  it('is still paged and refreshed when only the summaries are not implemented', async () => {
    athena.handlers[LIST] = paged('QueryExecutionIds', [['e1'], ['e2']] as unknown as Input[][]);
    athena.handlers[BATCH] = () => refused('NotImplemented', 'Not implemented.', 501);
    renderAthena(athena, HISTORY, pages);
    await says('Not implemented by the emulator');
    await press('Next page');
    await shows('e2');
    await press('Refresh');
    await waitFor(() => expect(athena.asks(LIST)).toHaveLength(3));
    await shows('e2');
  });

  it('asks for no summaries again on a visit once they are not implemented, and keeps the reason', async () => {
    athena.handlers[LIST] = paged('QueryExecutionIds', [['e1'], ['e2']] as unknown as Input[][]);
    athena.handlers[BATCH] = () => refused('NotImplemented', 'Not implemented.', 501);
    renderAthena(athena, HISTORY, pages);
    const holds = async (id: string, lists: number) => {
      await waitFor(() => expect(athena.asks(LIST)).toHaveLength(lists));
      await shows(id);
      expect(page()).toContain(`501 Not Implemented for ${BATCH}, so Studio cannot show the query execution details.`);
      expect(cells('Query executions')).toEqual([['Details unavailable', id, '', '', '', '']]);
      expect(screen.getByRole('link', { name: id })).toHaveAttribute('href', itemPath(QUERY_EXECUTIONS_PATH, id, 'a'));
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(athena.asks(BATCH)).toEqual([{ QueryExecutionIds: ['e1'] }]);
    };
    await says('Not implemented by the emulator');
    await holds('e1', 1);
    await press('Refresh');
    await holds('e1', 2);
    await press('Next page');
    await holds('e2', 3);
    await press('Previous page');
    await holds('e1', 4);
    await chooseFiftyAPage();
    await holds('e1', 5);
    expect(athena.asks(LIST).at(-1)).toEqual({ WorkGroup: 'a', MaxResults: 50 });
  });

  it.each<[string, (view: ReturnType<typeof renderAthena>) => Promise<void>]>([
    ['another group', (view) => view.go(listPath(QUERY_EXECUTIONS_PATH, 'b'))],
    ['another target', (view) => view.switchTarget('second')],
    [
      'a return to the same address',
      async (view) => {
        await view.go('/elsewhere');
        await view.go(HISTORY);
      },
    ],
  ])('asks for the summaries anew on the next visit: %s', async (_what, leave) => {
    athena.handlers[LIST] = () => listed('e1');
    athena.handlers[BATCH] = () => refused('NotImplemented', 'Not implemented.', 501);
    const view = renderAthena(athena, HISTORY, pages);
    await says('Not implemented by the emulator');
    athena.handlers[BATCH] = batch;
    await leave(view);
    await waitFor(() => expect(cells('Query executions').map(([state]) => state)).toEqual(['SUCCEEDED']));
    expect(screen.queryByText('Not implemented by the emulator')).toBeNull();
    expect(athena.asks(BATCH)).toHaveLength(2);
  });

  it('asks for the summaries of the next page after an ordinary failure', async () => {
    athena.handlers[LIST] = paged('QueryExecutionIds', [['e1'], ['e2']] as unknown as Input[][]);
    athena.handlers[BATCH] = () => refused('InternalServerException', 'Try later.', 500);
    renderAthena(athena, HISTORY, pages);
    await says('Could not load query execution details.');
    athena.handlers[BATCH] = batch;
    await press('Next page');
    await waitFor(() =>
      expect(cells('Query executions').map(([state, id]) => [id, state])).toEqual([['e2', 'SUCCEEDED']]),
    );
    expect(screen.queryByText('Could not load query execution details.')).toBeNull();
    expect(athena.asks(BATCH)).toEqual([{ QueryExecutionIds: ['e1'] }, { QueryExecutionIds: ['e2'] }]);
  });

  it('offers the way back from a further page that came back empty', async () => {
    athena.handlers[LIST] = paged('QueryExecutionIds', [['e1'], []] as unknown as Input[][]);
    renderAthena(athena, HISTORY, pages);
    await shows('e1');
    await press('Next page');
    await says('No query executions found on this page.');
    await press('Previous');
    await shows('e1');
  });

  it('shows nothing of the group or target before, not even a late answer', async () => {
    athena.handlers[LIST] = () => listed('old');
    const view = renderAthena(athena, HISTORY, pages);
    await shows('old');
    const answer = athena.hold(LIST);
    await press('Refresh');
    await view.go(listPath(QUERY_EXECUTIONS_PATH, 'b'));
    await waitFor(() => expect(athena.asks(LIST)).toHaveLength(3));
    await answer(0, listed('late'));
    expect(cells('Query executions')).toEqual([]);
    await answer(1, listed('of b'));
    await shows('of b');
    await view.switchTarget('second');
    expect(page()).not.toContain('of b');
    await waitFor(() => expect(athena.asks(LIST)).toHaveLength(4));
    await answer(2, listed('second'));
    await shows('second');
  });
});

/** Each read of the unit, the page that makes it, what opens it, what it is called and an answer that says "e1". */
const READS: [string, string, string | undefined, string, () => Response, RegExp][] = [
  [LIST, HISTORY, undefined, 'query executions', () => listed('e1'), /e1/],
  [GET, DETAIL, undefined, 'query execution', () => execution('RUNNING'), /RUNNING/],
  [
    RUNTIME,
    DETAIL,
    'Show runtime statistics',
    'runtime statistics',
    () => Response.json({ QueryRuntimeStatistics: { Rows: { InputRows: 4321 } } }),
    /4,321/,
  ],
  [
    RESULTS,
    DETAIL,
    'Show results',
    'query results',
    () => Response.json({ ResultSet: { Rows: [{ Data: [{ VarCharValue: 'returned' }] }] } }),
    /returned/,
  ],
];

describe.each(READS)('a failed %s', (operation, address, opener, things, answer, shown) => {
  const open = async (response: () => Response | Promise<Response>) => {
    athena.handlers[operation] = response;
    renderAthena(athena, address, pages);
    if (opener !== undefined) {
      await screen.findByRole('button', { name: opener });
      await press(opener);
    }
  };

  it.each([
    [
      'refusal',
      () => refused('InvalidRequestException', 'Not now.'),
      [`Could not load ${things}.`, 'InvalidRequestException: Not now.'],
    ],
    [
      'denial',
      () => refused('AccessDeniedException', 'No permission.'),
      ['Access denied', `${operation} was refused: No permission.`],
    ],
    [
      'silent emulator',
      () => refused('EmulatorUnavailable', 'Connection refused.', 502),
      ['The emulator did not answer', 'Connection refused.'],
    ],
    [
      'silent engine',
      () => Promise.reject(new TypeError('Failed to fetch')),
      [/The EmuForge engine at .* did not answer/],
    ],
  ])('says why after a %s, and recovers', async (_what, fail, reasons) => {
    await open(fail);
    await screen.findByRole('button', { name: 'Retry' });
    for (const reason of reasons) expect(page()).toMatch(reason);
    expect(page()).not.toMatch(/not found|No query executions found|No rows returned/);
    athena.handlers[operation] = answer;
    await press('Retry');
    await waitFor(() => expect(page()).toMatch(shown));
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('names an operation the emulator does not implement, with nothing to retry or refresh', async () => {
    await open(() => refused('NotImplemented', 'Not implemented.', 501));
    await says('Not implemented by the emulator');
    expect(page()).toContain(`501 Not Implemented for ${operation}, so Studio cannot show the ${things}.`);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    const refresh = screen.getByRole('button', { name: opener?.replace('Show', 'Refresh') ?? 'Refresh' });
    expect(refresh).toHaveAttribute('aria-disabled', 'true');
    expect(refresh).toHaveAccessibleDescription(`${operation}: Not implemented by the emulator`);
    await act(async () => fireEvent.click(refresh));
    expect(athena.asks(operation)).toHaveLength(1);
  });
});

describe('one execution', () => {
  const FULL = {
    WorkGroup: 'a',
    Query: 'SELECT  secret\nFROM t',
    StatementType: 'DML',
    SubstatementType: 'SELECT',
    ResultConfiguration: {
      OutputLocation: 's3://results/e1.csv',
      EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: 'alias/results' },
      ExpectedBucketOwner: '000000000000',
      AclConfiguration: { S3AclOption: 'BUCKET_OWNER_FULL_CONTROL' },
    },
    ManagedQueryResultsConfiguration: { Enabled: false },
    ResultReuseConfiguration: { ResultReuseByAgeConfiguration: { Enabled: true, MaxAgeInMinutes: 0 } },
    QueryExecutionContext: { Catalog: 'AwsDataCatalog', Database: 'sales' },
    EngineVersion: { SelectedEngineVersion: 'AUTO', EffectiveEngineVersion: 'Athena engine version 3' },
    Status: { State: 'SUCCEEDED', SubmissionDateTime: SUBMITTED, CompletionDateTime: SUBMITTED + 2 },
    Statistics: {
      QueryQueueTimeInMillis: 250,
      ServicePreProcessingTimeInMillis: 0,
      QueryPlanningTimeInMillis: 3,
      EngineExecutionTimeInMillis: 1200,
      ServiceProcessingTimeInMillis: 47,
      TotalExecutionTimeInMillis: 1500,
      DataScannedInBytes: 1,
      DataManifestLocation: 's3://results/e1-manifest.csv',
      ResultReuseInformation: { ReusedPreviousResult: false },
    },
  };

  it('shows what one read says of it, zero, false and absent values told apart', async () => {
    athena.handlers[GET] = () => execution('SUCCEEDED', FULL);
    renderAthena(athena, DETAIL, pages);
    await screen.findByRole('heading', { name: 'e1', level: 1 });
    await says('SUCCEEDED');
    expect(pairs()).toMatchObject({
      State: 'SUCCEEDED',
      Submitted: creationDateText(new Date(SUBMITTED * 1000)),
      Completed: creationDateText(new Date((SUBMITTED + 2) * 1000)),
      'Output location': 's3://results/e1.csv',
      'Work group': 'a',
      'Data catalog': 'AwsDataCatalog',
      Database: 'sales',
      'Statement type': 'DML',
      'Statement subtype': 'SELECT',
      'Selected engine version': 'AUTO',
      'Effective engine version': 'Athena engine version 3',
      'Encryption mode': 'SSE_KMS',
      'Encryption KMS key': 'alias/results',
      'Expected bucket owner': '000000000000',
      'Object ACL': 'BUCKET_OWNER_FULL_CONTROL',
      'Managed results': 'No',
      'Managed results KMS key': 'No value returned',
      'Result reuse requested': 'Yes',
      'Maximum result age': '0 minutes',
      'Previous result reused': 'No',
      'Queue time': '250 ms',
      'Preprocessing time': '0 ms',
      'Planning time': '3 ms',
      'Engine execution time': '1,200 ms',
      'Service processing time': '47 ms',
      'Total time': '1,500 ms',
      'Data scanned': '1 byte',
      'DPU count': 'No value returned',
      'Data manifest location': 's3://results/e1-manifest.csv',
    });
    expect(screen.getByRole('link', { name: 'a' })).toHaveAttribute('href', itemPath(WORK_GROUPS_PATH, 'a'));
    expect(screen.queryByRole('link', { name: /s3:/ })).toBeNull();
    expect(athena.sent).toEqual([{ operation: GET, input: { QueryExecutionId: 'e1' } }]);
  });

  it('reads that execution alone again on Refresh', async () => {
    athena.handlers[GET] = () => execution('RUNNING');
    renderAthena(athena, DETAIL, pages);
    await says('RUNNING');
    athena.handlers[GET] = () => execution('SUCCEEDED');
    await press('Refresh');
    await says('SUCCEEDED');
    const asked = { operation: GET, input: { QueryExecutionId: 'e1' } };
    expect(athena.sent).toEqual([asked, asked]);
  });

  it('shows the SQL only when asked, as it came, and hides it from the next execution', async () => {
    athena.handlers[GET] = ({ QueryExecutionId }) => execution('SUCCEEDED', FULL, String(QueryExecutionId));
    const view = renderAthena(athena, DETAIL, pages);
    await says('SUCCEEDED');
    expect(page()).not.toContain('secret');
    await press('Show SQL');
    expect(page()).toContain('SELECT  secret\nFROM t');
    await press('Hide SQL');
    expect(page()).not.toContain('secret');
    await press('Show SQL');
    await view.go(OTHER_DETAIL);
    await screen.findByRole('button', { name: 'Show SQL' });
    expect(page()).not.toContain('secret');
    await press('Show SQL');
    await view.switchTarget('second');
    await screen.findByRole('button', { name: 'Show SQL' });
    expect(page()).not.toContain('secret');
  });

  it('tells a failed execution from a failed read, its diagnostics shown only when asked', async () => {
    athena.handlers[GET] = ({ QueryExecutionId }) =>
      execution(
        'FAILED',
        {
          Query: 'SELECT 1',
          Status: {
            State: 'FAILED',
            StateChangeReason: 'TABLE_NOT_FOUND: secret_table',
            AthenaError: { ErrorCategory: 2, ErrorType: 1301, Retryable: false, ErrorMessage: 'No secret_table' },
          },
        },
        String(QueryExecutionId),
      );
    const view = renderAthena(athena, DETAIL, pages);
    await says('FAILED');
    expect(pairs()).toMatchObject({
      'Emulator error category code': '2',
      'Emulator error type code': '1301',
      Retryable: 'No',
    });
    expect(page()).not.toMatch(/Could not load|secret_table/);
    await press('Show SQL');
    expect(page()).not.toContain('secret_table');
    await press('Show diagnostics');
    await says('TABLE_NOT_FOUND: secret_table');
    await says('No secret_table');
    expect(announced()).not.toContain('secret_table');
    // The messages come before the codes.
    expect(page()).toMatch(/State change reason.*Error message.*Emulator error category code/s);
    await view.go(OTHER_DETAIL);
    await screen.findByRole('button', { name: 'Show diagnostics' });
    expect(page()).not.toContain('secret_table');
  });

  it('shows a reason that the error message repeats once, under both names', async () => {
    athena.handlers[GET] = () =>
      execution('FAILED', {
        Status: { State: 'FAILED', StateChangeReason: 'No t', AthenaError: { ErrorType: 1301, ErrorMessage: 'No t' } },
      });
    renderAthena(athena, DETAIL, pages);
    await says('FAILED');
    expect(page()).not.toContain('No t');
    await press('Show diagnostics');
    expect(screen.getAllByText('No t')).toHaveLength(1);
    screen.getByText('State change reason and error message');
    expect(pairs()['Emulator error type code']).toBe('1301');
  });

  it('leads with the state, what went wrong and the results, the settings closed after them', async () => {
    athena.handlers[GET] = () =>
      execution('FAILED', { ...FULL, Status: { State: 'FAILED', StateChangeReason: 'Reason' } });
    renderAthena(athena, DETAIL, pages);
    await says('FAILED');
    expect(screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent)).toEqual([
      'Overview',
      'Diagnostics',
      'Results',
      'SQL',
      'Result settings',
      'Execution statistics',
      'Runtime statistics',
    ]);
    for (const name of [/^Result settings/, /^Execution statistics/]) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false');
    }
  });

  it('leads back to the history of the group when it cannot be read, beside the reason and Retry', async () => {
    athena.handlers[GET] = () => refused('InvalidRequestException', 'QueryExecution e1 was not found');
    renderAthena(athena, DETAIL, pages);
    await says(/QueryExecution e1 was not found/);
    expect(page()).toContain('InvalidRequestException');
    expect(screen.getByRole('link', { name: 'Query executions' })).toHaveAttribute('href', HISTORY);
    expect(screen.queryByRole('button', { name: 'Open in query editor' })).toBeNull();
    athena.handlers[GET] = () => execution('SUCCEEDED');
    await press('Retry');
    await says('SUCCEEDED');
    expect(screen.queryByRole('link', { name: 'Query executions' })).toBeNull();
  });

  it('shows nothing of the execution before, not even its late answer', async () => {
    const answer = athena.hold(GET);
    const view = renderAthena(athena, DETAIL, pages);
    await says('Loading query execution…');
    await view.go(OTHER_DETAIL);
    await answer(0, execution('FAILED'));
    await says('Loading query execution…');
    await answer(1, execution('SUCCEEDED', {}, 'e2'));
    await says('SUCCEEDED');
    expect(page()).not.toContain('FAILED');
  });

  it.each([
    ['no group', undefined],
    ['its group', 'a'],
    ['its group, the name kept exactly', '.. B&c'],
  ])('reads nothing at an address that names no execution, and leads back to the list of %s', async (_, group) => {
    const list = listPath(QUERY_EXECUTIONS_PATH, group);
    const view = renderAthena(athena, list.replace(QUERY_EXECUTIONS_PATH, `${QUERY_EXECUTIONS_PATH}/item/e1`), pages);
    await says('This address names no query execution.');
    expect(athena.sent).toEqual([]);
    const back = screen.getByRole('link', { name: 'Query executions' });
    expect(back).toHaveAttribute('href', list);
    await act(async () => fireEvent.click(back));
    expect(view.address()).toBe(list);
  });
});

describe('an execution that has not ended', () => {
  const ended = () => screen.queryAllByText(/^Query execution ended\./).map(({ textContent }) => textContent);

  it('is read again after longer and longer waits until it ends, and its end is announced once', async () => {
    const answer = athena.hold(GET);
    renderAthena(athena, DETAIL, pages);
    await answer(0, execution('QUEUED'));
    await says('QUEUED');
    expect(await endWait()).toBe(0);
    await waitFor(() => expect(athena.asks(GET)).toHaveLength(2));
    // The answer before stays, and nothing says that a read goes on.
    expect(pairs().State).toBe('QUEUED');
    expect(page()).not.toContain('Refreshing query execution');
    await answer(1, execution('RUNNING'));
    await says('RUNNING');
    expect(await endWait()).toBe(1);
    await answer(2, execution('RUNNING'));
    expect(await endWait()).toBe(2);
    expect(ended()).toEqual([]);
    await answer(3, execution('SUCCEEDED'));
    await says('SUCCEEDED');
    expect(ended()).toEqual(['Query execution ended. State: SUCCEEDED.']);
    expect(running()).toEqual([]);
    await press('Refresh');
    await answer(4, execution('SUCCEEDED'));
    expect(ended()).toEqual(['Query execution ended. State: SUCCEEDED.']);
    expect(running()).toEqual([]);
    const asked = { operation: GET, input: { QueryExecutionId: 'e1' } };
    expect(athena.sent).toEqual([asked, asked, asked, asked, asked]);
  });

  it.each(['SUCCEEDED', 'FAILED', 'CANCELLED'])('is not what %s is: read once, no end announced', async (state) => {
    athena.handlers[GET] = () => execution(state);
    renderAthena(athena, DETAIL, pages);
    await says(state);
    expect(waits).toEqual([]);
    expect(ended()).toEqual([]);
  });

  it('starts from the shortest wait again after Refresh', async () => {
    athena.handlers[GET] = () => execution('RUNNING');
    renderAthena(athena, DETAIL, pages);
    expect(await endWait()).toBe(0);
    await waitFor(() => expect(running().map(({ round }) => round)).toEqual([1]));
    await press('Refresh');
    await waitFor(() => expect(running().map(({ round }) => round)).toEqual([0]));
  });

  it('is left alone after a failed read, until Retry', async () => {
    athena.handlers[GET] = () => execution('RUNNING');
    renderAthena(athena, DETAIL, pages);
    await says('RUNNING');
    athena.handlers[GET] = () => refused('InternalServerException', 'Try later.', 500);
    await endWait();
    await says('Could not load query execution.');
    expect(running()).toEqual([]);
    expect(ended()).toEqual([]);
    athena.handlers[GET] = () => execution('RUNNING');
    await press('Retry');
    await says('RUNNING');
    await waitFor(() => expect(running()).toHaveLength(1));
  });

  it('is no longer waited for once its page is left', async () => {
    athena.handlers[GET] = ({ QueryExecutionId: id }) =>
      execution(id === 'e1' ? 'RUNNING' : 'SUCCEEDED', {}, String(id));
    const view = renderAthena(athena, DETAIL, pages);
    await waitFor(() => expect(running()).toHaveLength(1));
    await view.go(OTHER_DETAIL);
    await says('SUCCEEDED');
    expect(running()).toEqual([]);
    expect(ended()).toEqual([]);
  });

  it('has its open results and runtime statistics read anew once it ends', async () => {
    athena.handlers[GET] = () => execution('RUNNING');
    athena.handlers[RESULTS] = () => refused('InvalidRequestException', 'Query has not yet finished.');
    athena.handlers[RUNTIME] = () => Response.json({ QueryRuntimeStatistics: { Rows: { OutputRows: 1 } } });
    renderAthena(athena, DETAIL, pages);
    await screen.findByRole('button', { name: 'Show results' });
    await press('Show results');
    await says(/Query has not yet finished\./);
    await press('Show runtime statistics');
    await waitFor(() => expect(pairs()['Output rows']).toBe('1'));
    athena.handlers[GET] = () => execution('SUCCEEDED');
    athena.handlers[RESULTS] = () => Response.json({ ResultSet: { Rows: [{ Data: [{ VarCharValue: 'done' }] }] } });
    athena.handlers[RUNTIME] = () => Response.json({ QueryRuntimeStatistics: { Rows: { OutputRows: 2 } } });
    await endWait();
    await says('done');
    await waitFor(() => expect(pairs()['Output rows']).toBe('2'));
    expect(page()).not.toContain('Query has not yet finished.');
    expect(athena.asks(RESULTS)).toHaveLength(2);
    expect(athena.asks(RUNTIME)).toHaveLength(2);
  });
});

describe('the wait before an execution is read again', () => {
  it('doubles from one second to fifteen, and can be called off', async () => {
    const { afterRereadWait, rereadWait } = await vi.importActual<typeof Reread>('./reread');
    expect([0, 1, 2, 3, 4, 40].map(rereadWait)).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const reread = vi.fn();
      afterRereadWait(1, reread);
      const calledOff = vi.fn();
      afterRereadWait(1, calledOff)();
      vi.advanceTimersByTime(1999);
      expect(reread).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(reread).toHaveBeenCalledTimes(1);
      vi.runAllTimers();
      expect(reread).toHaveBeenCalledTimes(1);
      expect(calledOff).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a copy for the query editor', () => {
  const SQL = '  SELECT secret\r\nFROM t -- é ';
  const parameters = ["'b'", '1', "'b'"];

  it.each([
    ['the whole context', { Catalog: 'c', Database: 'd' }, { catalog: 'c', database: 'd' }],
    ['a database alone', { Database: 'd' }, { database: 'd' }],
    ['a catalog alone', { Catalog: 'c' }, { catalog: 'c' }],
    ['no context', undefined, {}],
  ])('holds %s as returned, and nothing else of the execution', (_what, QueryExecutionContext, context) => {
    const returned = {
      Query: SQL,
      WorkGroup: 'b',
      ...(QueryExecutionContext && { QueryExecutionContext }),
      ResultConfiguration: { OutputLocation: 's3://results/' },
      Status: { State: 'FAILED' as const, StateChangeReason: 'secret' },
    };
    const copy = { kind: 'execution', workGroup: 'b', sql: SQL, ...context };
    expect(queryExecutionDraft(returned)).toStrictEqual(copy);
    expect(queryExecutionDraft({ ...returned, ExecutionParameters: parameters })).toStrictEqual({
      ...copy,
      parameters,
    });
  });

  it.each(['SUCCEEDED', 'FAILED', 'RUNNING'])('opens unsent in the group of the execution: %s', async (state) => {
    athena.handlers[GET] = () =>
      execution(state, {
        Query: SQL,
        WorkGroup: 'b',
        QueryExecutionContext: { Database: 'd' },
        ExecutionParameters: parameters,
        ResultConfiguration: { OutputLocation: 's3://results/' },
      });
    const view = renderAthena(athena, DETAIL, pages);
    await screen.findByRole('button', { name: 'Open in query editor' });
    expect(page()).not.toContain('secret');
    await press('Open in query editor');
    await says('Editor');
    expect(view.address()).toBe(newPath(QUERY_EXECUTIONS_PATH, 'b'));
    expect(handed).toStrictEqual({ kind: 'execution', workGroup: 'b', sql: SQL, database: 'd', parameters });
    expect(JSON.stringify(view.router.state.location)).not.toContain('secret');
    expect(announced()).not.toContain('secret');
    expect(athena.sent.map(({ operation }) => operation)).toEqual([GET]);
  });

  it.each([
    ['SQL', { WorkGroup: 'b' }],
    ['SQL text', { Query: '', WorkGroup: 'b' }],
    ['work group', { Query: SQL }],
    ['work group name', { Query: SQL, WorkGroup: '' }],
  ])('is not offered without the %s', async (_what, returned) => {
    expect(queryExecutionDraft(returned)).toBeUndefined();
    athena.handlers[GET] = () => execution('SUCCEEDED', returned);
    renderAthena(athena, DETAIL, pages);
    await says('SUCCEEDED');
    expect(screen.queryByRole('button', { name: 'Open in query editor' })).toBeNull();
  });
});

describe('a stop', () => {
  const dialog = () => screen.getByRole('dialog');
  const confirm = () => within(dialog()).getByRole('button', { name: 'Stop query execution' });
  const openStop = async () => {
    await screen.findByRole('button', { name: 'Stop' });
    await press('Stop');
    await screen.findByRole('dialog');
  };
  const stopIt = async () => {
    await openStop();
    await act(async () => fireEvent.click(confirm()));
  };

  beforeEach(() => {
    athena.handlers[GET] = ({ QueryExecutionId }) => execution('RUNNING', {}, String(QueryExecutionId));
  });

  it.each([
    ['QUEUED', true],
    ['RUNNING', true],
    ['SUCCEEDED', false],
    ['FAILED', false],
    ['CANCELLED', false],
  ])('is offered by the state: %s, %s', async (state, offered) => {
    athena.handlers[GET] = () => execution(state);
    renderAthena(athena, DETAIL, pages);
    await says(state);
    expect(screen.queryByRole('button', { name: 'Stop' }) !== null).toBe(offered);
  });

  it('asks with the ID shown and nothing to type, and sends nothing when cancelled', async () => {
    renderAthena(athena, DETAIL, pages);
    await openStop();
    expect(dialog().textContent).toContain('Stop query execution e1 in the local emulator?');
    expect(within(dialog()).queryByRole('textbox')).toBeNull();
    const stale = confirm();
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' })));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => fireEvent.click(stale));
    expect(athena.asks(STOP)).toEqual([]);
  });

  it('is not confirmed for another execution by a dialog of the one before', async () => {
    const view = renderAthena(athena, DETAIL, pages);
    await openStop();
    const stale = confirm();
    await view.go(OTHER_DETAIL);
    await screen.findByRole('button', { name: 'Stop' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => fireEvent.click(stale));
    expect(athena.asks(STOP)).toEqual([]);
  });

  it.each([
    ['has ended', () => execution('SUCCEEDED'), /can no longer be stopped\..*Its state is now SUCCEEDED\./],
    [
      'cannot be read',
      () => refused('InternalServerException', 'Try later.', 500),
      /The current state is not known\..*refresh/,
    ],
  ])('is not confirmed once a read says that the execution %s', async (_what, after, reason) => {
    renderAthena(athena, DETAIL, pages);
    await openStop();
    const stale = confirm();
    athena.handlers[GET] = after;
    await endWait();
    await waitFor(() => expect(dialog().textContent).toMatch(reason));
    expect(confirm()).toBeDisabled();
    await act(async () => fireEvent.click(stale));
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' })));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus());
    expect(athena.asks(STOP)).toEqual([]);
    expect(flashText()).toBe('');
  });

  it('gives the focus of its button to Refresh when the execution ends', async () => {
    renderAthena(athena, DETAIL, pages);
    const button = await screen.findByRole('button', { name: 'Stop' });
    act(() => button.focus());
    athena.handlers[GET] = () => execution('SUCCEEDED');
    await endWait();
    await says('SUCCEEDED');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
  });

  it('keeps the reason of a refusal when the execution ends after it', async () => {
    athena.handlers[STOP] = () => refused('InvalidRequestException', 'Not now.');
    renderAthena(athena, DETAIL, pages);
    await stopIt();
    await within(dialog()).findByText('Stop query execution failed.');
    athena.handlers[GET] = () => execution('FAILED');
    await endWait();
    await waitFor(() => expect(dialog().textContent).toContain('Its state is now FAILED.'));
    expect(dialog().textContent).toContain('InvalidRequestException: Not now.');
    expect(confirm()).toBeDisabled();
    expect(athena.asks(STOP)).toHaveLength(1);
  });

  it.each([
    ['completed first', () => execution('SUCCEEDED'), 'SUCCEEDED'],
    ['cannot be read', () => refused('InternalServerException', 'Try later.', 500), 'Could not load query execution.'],
  ])('is sent once, and its result stays when the execution %s', async (_what, after, shown) => {
    const answer = athena.hold(STOP);
    renderAthena(athena, DETAIL, pages);
    await stopIt();
    const pending = within(dialog()).getByRole('button', { name: /Requesting stop/ });
    fireEvent.click(pending);
    athena.handlers[GET] = after;
    await answer(0, Response.json({}));
    await says(shown);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(flashText()).toBe('Stop requested for e1.');
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
    expect(page()).not.toMatch(/cancelled/i);
    expect(athena.asks(STOP)).toEqual([{ QueryExecutionId: 'e1' }]);
  });

  it('keeps its dialog and the reason when refused, and leaves the state as it is', async () => {
    athena.handlers[STOP] = () => refused('InvalidRequestException', 'QueryExecution e1 was not found');
    renderAthena(athena, DETAIL, pages);
    await stopIt();
    const refusal = await within(dialog()).findByText('Stop query execution failed.');
    expect(refusal).toBeVisible();
    expect(dialog().textContent).toContain('InvalidRequestException: QueryExecution e1 was not found');
    expect(flashText()).toBe('');
    expect(pairs().State).toBe('RUNNING');
    expect(athena.asks(GET)).toHaveLength(1);
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' })));
    await press('Refresh');
    await waitFor(() => expect(athena.asks(GET)).toHaveLength(2));
    await openStop();
    expect(dialog().textContent).not.toContain('failed');
  });

  it.each([
    ['denial', () => refused('AccessDeniedException', 'No.'), /Access denied\. StopQueryExecution was refused: No\./],
    [
      'silent emulator',
      () => refused('EmulatorUnavailable', 'Refused.', 502),
      /The emulator did not answer\. Refused\./,
    ],
    ['silent engine', () => Promise.reject(new TypeError('Failed to fetch')), /The EmuForge engine did not answer\./],
  ])('says so after a %s', async (_what, answer, reason) => {
    athena.handlers[STOP] = answer;
    renderAthena(athena, DETAIL, pages);
    await stopIt();
    await waitFor(() => expect(dialog().textContent).toMatch(reason));
    expect(athena.asks(STOP)).toHaveLength(1);
  });

  it('is unavailable once the emulator says that it does not implement it', async () => {
    athena.handlers[STOP] = () => refused('NotImplemented', 'Not implemented.', 501);
    renderAthena(athena, DETAIL, pages);
    await stopIt();
    await within(dialog()).findByText('Not implemented by the emulator');
    expect(confirm()).toBeDisabled();
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' })));
    expect(screen.getByRole('button', { name: 'Stop' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('says nothing of a late answer on another execution', async () => {
    const answer = athena.hold(STOP);
    const view = renderAthena(athena, DETAIL, pages);
    await stopIt();
    await waitFor(() => expect(athena.asks(STOP)).toHaveLength(1));
    await view.go(OTHER_DETAIL);
    await screen.findByRole('heading', { name: 'e2', level: 1 });
    await answer(0, Response.json({}));
    expect(flashText()).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the runtime statistics', () => {
  it('are read when shown, a partial answer as partial', async () => {
    athena.handlers[RUNTIME] = () =>
      Response.json({ QueryRuntimeStatistics: { Timeline: { QueryQueueTimeInMillis: 93 } } });
    renderAthena(athena, DETAIL, pages);
    await screen.findByRole('button', { name: 'Show runtime statistics' });
    expect(athena.asks(RUNTIME)).toEqual([]);
    await press('Show runtime statistics');
    await waitFor(() => expect(pairs()['Total time']).toBe('No value returned'));
    expect(athena.asks(RUNTIME)).toEqual([{ QueryExecutionId: 'e1' }]);
    expect(pairs()).toMatchObject({ 'Queue time': '93 ms', 'Total time': 'No value returned' });
    expect(tables()).toEqual([]);
  });

  it('show every nested stage with its plan', async () => {
    athena.handlers[RUNTIME] = () =>
      Response.json({
        QueryRuntimeStatistics: {
          Rows: { InputRows: 0, InputBytes: 10, OutputRows: 2, OutputBytes: 21 },
          OutputStage: {
            StageId: 0,
            State: 'FINISHED',
            OutputRows: 2,
            OutputBytes: 21,
            InputRows: 0,
            InputBytes: 10,
            ExecutionTime: 5,
            QueryStagePlan: {
              Name: 'Output',
              Identifier: '{"columnNames":"[id]"}',
              Children: [{ Name: 'RemoteSource', RemoteSources: ['1'], Children: [{ Name: 'Values' }] }],
            },
            SubStages: [
              {
                StageId: 1,
                State: 'RUNNING',
                QueryStagePlan: { Name: 'TableScan' },
                SubStages: [{ StageId: 2 }],
              },
            ],
          },
        },
      });
    renderAthena(athena, DETAIL, pages);
    await screen.findByRole('button', { name: 'Show runtime statistics' });
    await press('Show runtime statistics');
    await says('Stages');
    const none = 'No value returned';
    expect(cells('Stages')).toEqual([
      ['Stage 0', 'FINISHED', '5 ms', '0', '10 bytes', '2', '21 bytes'],
      ['Stage 1', 'RUNNING', none, none, none, none, none],
      ['Stage 2', none, none, none, none, none, none],
    ]);
    const plan = screen.getByRole('tree', { name: 'Plan of stage 0' });
    expect(plan.textContent).toMatch(/Output.*\{"columnNames":"\[id\]"\}.*RemoteSource.*Remote sources: 1.*Values/);
    expect(screen.getByRole('tree', { name: 'Plan of stage 1' }).textContent).toContain('TableScan');
    expect(screen.queryByRole('tree', { name: 'Plan of stage 2' })).toBeNull();
  });

  it('are refused for an execution that is gone, with the rest of the page left as it is', async () => {
    athena.handlers[RUNTIME] = () => refused('InvalidRequestException', 'QueryExecution e1 was not found');
    athena.handlers[RESULTS] = () => Response.json({ ResultSet: { Rows: [{ Data: [{ VarCharValue: 'kept' }] }] } });
    renderAthena(athena, DETAIL, pages);
    await screen.findByRole('button', { name: 'Show runtime statistics' });
    await press('Show runtime statistics');
    await says(/QueryExecution e1 was not found/);
    screen.getByRole('button', { name: 'Retry' });
    expect(pairs().State).toBe('SUCCEEDED');
    await press('Show results');
    await says('kept');
    expect(athena.asks(GET)).toHaveLength(1);
  });
});

describe('the results', () => {
  const rowsOf = (...rows: Input[][]) => rows.map((Data) => ({ Data }));
  const text = (VarCharValue: string) => ({ VarCharValue });
  const choose = (mode: ResultMode) =>
    act(async () =>
      present(createWrapper().findRadioGroup()?.findInputByValue(mode), `the result type ${mode}`).click(),
    );
  const openResults = async () => {
    await screen.findByRole('button', { name: 'Show results' });
    await press('Show results');
  };

  it('keep every row, value and column as returned', async () => {
    athena.handlers[RESULTS] = () =>
      Response.json({
        UpdateCount: 0,
        ResultSet: {
          Rows: rowsOf([text('id'), text('id')], [{}, text('')], [text('NULL'), text('a  b')], [text('1')]),
          ResultSetMetadata: {
            ColumnInfo: [
              { Name: 'id', Label: 'id', Type: 'integer', Precision: 10, Scale: 0, CaseSensitive: false },
              { Name: 'id', Label: 'id', Type: 'varchar', SchemaName: '', Nullable: 'UNKNOWN', CaseSensitive: true },
            ],
          },
        },
      });
    renderAthena(athena, DETAIL, pages);
    await screen.findByRole('button', { name: 'Show results' });
    expect(athena.asks(RESULTS)).toEqual([]);
    await press('Show results');
    await waitFor(() => table('Query results'));
    expect(athena.asks(RESULTS)).toEqual([{ QueryExecutionId: 'e1', MaxResults: 50 }]);
    screen.getByText('Rows appear as returned, including any headings.');
    expect(headers('Query results')).toEqual(['idinteger', 'idvarchar']);
    expect(cells('Query results')).toEqual([
      ['id', 'id'],
      ['NULL value', 'Empty text'],
      ['NULL', 'a  b'],
      ['1', 'No value returned'],
    ]);
    expect(pairs()['Update count']).toBe('0');
    const none = 'No value returned';
    expect(cells('Column details')).toEqual([
      ['1', 'id', 'id', 'integer', none, none, none, '10', '0', none, 'No'],
      ['2', 'id', 'id', 'varchar', none, 'Empty text', none, none, none, 'UNKNOWN', 'Yes'],
    ]);
  });

  it('keep the first row of each page, by the tokens', async () => {
    athena.handlers[RESULTS] = ({ NextToken }) =>
      Response.json(
        NextToken === undefined
          ? { ResultSet: { Rows: rowsOf([text('heading')], [text('1')]) }, NextToken: 'more' }
          : { ResultSet: { Rows: rowsOf([text('2')], [text('3')]) } },
      );
    renderAthena(athena, DETAIL, pages);
    await openResults();
    await waitFor(() => expect(cells('Query results')).toEqual([['heading'], ['1']]));
    await press('Next page');
    await waitFor(() => expect(cells('Query results')).toEqual([['2'], ['3']]));
    await press('Refresh results');
    await waitFor(() => expect(athena.asks(RESULTS)).toHaveLength(3));
    await press('Previous page');
    await waitFor(() => expect(cells('Query results')).toEqual([['heading'], ['1']]));
    const first = { QueryExecutionId: 'e1', MaxResults: 50 };
    const second = { ...first, NextToken: 'more' };
    expect(athena.asks(RESULTS)).toEqual([first, second, second, first]);
  });

  it('ask for no page again once one is not implemented', async () => {
    athena.handlers[RESULTS] = ({ NextToken }) =>
      NextToken === undefined
        ? Response.json({ ResultSet: { Rows: rowsOf([text('1')]) }, NextToken: 'more' })
        : refused('NotImplemented', 'Not implemented.', 501);
    renderAthena(athena, DETAIL, pages);
    await openResults();
    await waitFor(() => expect(cells('Query results')).toEqual([['1']]));
    await press('Next page');
    await says('Not implemented by the emulator');
    await pressEveryPage();
    expect(athena.asks(RESULTS)).toHaveLength(2);
  });

  it('say that no rows came only when none did, an absent count told from a zero', async () => {
    athena.handlers[RESULTS] = () => Response.json({ ResultSet: { Rows: [], ResultSetMetadata: { ColumnInfo: [] } } });
    renderAthena(athena, DETAIL, pages);
    await openResults();
    await says('No rows returned.');
    expect(pairs()['Update count']).toBe('No value returned');
    screen.getByText('No column details returned.');
  });

  it('ask for the manifest only in its own mode, from its first page', async () => {
    athena.handlers[RESULTS] = ({ QueryResultType, NextToken }) =>
      Response.json({
        ResultSet: { Rows: rowsOf([text(QueryResultType === undefined ? 'row' : 's3://b/part 1.parquet')]) },
        ...(NextToken === undefined && { NextToken: QueryResultType === undefined ? 'row-2' : 'path-2' }),
      });
    renderAthena(athena, DETAIL, pages);
    await openResults();
    await waitFor(() => expect(cells('Query results')).toEqual([['row']]));
    await press('Next page');
    await waitFor(() => expect(athena.asks(RESULTS)).toHaveLength(2));
    await choose('manifest');
    await waitFor(() => expect(cells('Query results')).toEqual([['s3://b/part 1.parquet']]));
    expect(headers('Query results')).toEqual(['Column 1']);
    expect(screen.queryByRole('link', { name: /s3:/ })).toBeNull();
    await press('Next page');
    await waitFor(() => expect(athena.asks(RESULTS)).toHaveLength(4));
    await choose('rows');
    await waitFor(() => expect(cells('Query results')).toEqual([['row']]));
    const rows = { QueryExecutionId: 'e1', MaxResults: 50 };
    const paths = { ...rows, QueryResultType: 'DATA_MANIFEST' };
    expect(athena.asks(RESULTS)).toEqual([
      rows,
      { ...rows, NextToken: 'row-2' },
      paths,
      { ...paths, NextToken: 'path-2' },
      rows,
    ]);
  });

  it('show nothing of the mode or execution before, not even a late answer', async () => {
    const answer = athena.hold(RESULTS);
    const page1 = (value: string) => Response.json({ ResultSet: { Rows: rowsOf([text(value)]) } });
    const view = renderAthena(athena, DETAIL, pages);
    await openResults();
    await waitFor(() => expect(athena.asks(RESULTS)).toHaveLength(1));
    await choose('manifest');
    await waitFor(() => expect(athena.asks(RESULTS)).toHaveLength(2));
    await answer(0, page1('late row'));
    await says('Loading query results…');
    expect(page()).not.toContain('late row');
    await answer(1, page1('a path'));
    await says('a path');
    await press('Refresh results');
    await waitFor(() => expect(athena.asks(RESULTS)).toHaveLength(3));
    await view.go(OTHER_DETAIL);
    await screen.findByRole('button', { name: 'Show results' });
    await answer(2, page1('late path'));
    expect(page()).not.toMatch(/late path|a path/);
    expect(athena.asks(RESULTS)).toHaveLength(3);
  });

  it('stay open while the execution itself cannot be read', async () => {
    athena.handlers[RESULTS] = () => Response.json({ ResultSet: { Rows: rowsOf([text('kept')]) } });
    renderAthena(athena, DETAIL, pages);
    await openResults();
    await says('kept');
    athena.handlers[GET] = () => refused('InternalServerException', 'Try later.', 500);
    await press('Refresh');
    await says('Could not load query execution.');
    screen.getByText('kept');
    expect(athena.asks(RESULTS)).toHaveLength(1);
  });

  it.each([
    ['with a reason', { StateChangeReason: 'secret_table is missing' }, / Diagnostics shows what went wrong\.$/],
    ['with no reason', {}, /no results\.$/],
  ])('of an execution that failed %s can be asked for, and the refusal is shown', async (_, status, ending) => {
    athena.handlers[GET] = () => execution('FAILED', { Status: { State: 'FAILED', ...status } });
    athena.handlers[RESULTS] = () => refused('InvalidRequestException', 'The query did not finish successfully.');
    renderAthena(athena, DETAIL, pages);
    const expected = await says(/^This query execution failed, so it may have no results\./);
    expect(expected).toHaveTextContent(ending);
    expect(athena.asks(RESULTS)).toEqual([]);
    await openResults();
    await says(/The query did not finish successfully\./);
    screen.getByText(/^This query execution failed, so it may have no results\./);
    screen.getByRole('button', { name: 'Retry' });
    expect(page()).not.toContain('secret_table');
  });

  it.each(['SUCCEEDED', 'CANCELLED', 'RUNNING'])(
    'are not called missing for an execution that is %s',
    async (state) => {
      athena.handlers[GET] = () => execution(state);
      renderAthena(athena, DETAIL, pages);
      await says('The results are read when you show them.');
      expect(page()).not.toContain('may have no results');
    },
  );

  it('show the refusal of one mode and keep the other usable', async () => {
    athena.handlers[RESULTS] = ({ QueryResultType }) =>
      QueryResultType === undefined
        ? Response.json({ ResultSet: { Rows: rowsOf([text('row')]) } })
        : refused('InvalidRequestException', 'No manifest for this query.');
    renderAthena(athena, DETAIL, pages);
    await openResults();
    await says('row');
    await choose('manifest');
    await says(/No manifest for this query\./);
    expect(tables()).toEqual([]);
    await press('Retry');
    await waitFor(() => expect(athena.asks(RESULTS)).toHaveLength(3));
    await choose('rows');
    await says('row');
  });
});
