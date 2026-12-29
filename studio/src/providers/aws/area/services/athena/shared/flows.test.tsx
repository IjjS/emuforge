import {
  GetQueryExecutionCommand,
  ListQueryExecutionsCommand,
  StartQueryExecutionCommand,
} from '@aws-sdk/client-athena';
import { ListInstancesCommand } from '@aws-sdk/client-sso-admin';
import { GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UNREADABLE_ANSWER } from '../../../../../../lib/aws/request';
import type { FlashResult } from '../../../components/page-flash';
import { itemPath, listPath, NAMED_QUERIES_PATH, newPath, QUERY_EXECUTIONS_PATH, WORK_GROUPS_PATH } from '../paths';
import { useAthenaListing, useAthenaRead, useAthenaWrite, useWorkGroup, WORK_GROUP_LISTS } from '../queries';
import { choiceField, FakeAthena, flashText, paged, refused, renderAthena, type Pages } from './athena-kit.test';
import { AthenaVisit } from './athena-visit';
import { joinBatch, refusalText } from './batch';
import { findDatabase, findDataCatalog } from './catalogs';
import { athenaRegion, sendAthena, sendAthenaOnce, sendSsoAdmin, sendSts } from './client';
import { findOnPages, tokenPage } from './pages';
import { useQueryContext, type ContextStart } from './query-context';
import { QueryContextFields } from './query-context-fields';
import { useWorkGroupScope } from './scope';
import { ScopeField } from './scope-field';
import { useAthenaPage, type QueryDraft, type Visit } from './visit';
import { findScopeGroup } from './work-groups';

const LIST = 'ListWorkGroups';
const GET = 'GetWorkGroup';
const CATALOGS = 'ListDataCatalogs';
const DATABASES = 'ListDatabases';
const HISTORY = 'ListQueryExecutions';
const EXECUTION = 'GetQueryExecution';
const START = 'StartQueryExecution';

const HISTORY_A = listPath(QUERY_EXECUTIONS_PATH, 'a');
const HISTORY_B = listPath(QUERY_EXECUTIONS_PATH, 'b');
const REPEATED = 'The emulator repeated a page token, so the list could not be read to its end.';
const success = (content: string): FlashResult => [{ type: 'success', content }];

const group = (Name: string, more = {}) => ({ Name, State: 'ENABLED', ...more });
const names = (...all: string[]) => all.map((Name) => ({ Name }));
const catalogs = (...all: string[]) =>
  all.map((CatalogName) => ({ CatalogName, Type: 'GLUE', Status: 'CREATE_COMPLETE' }));

type Move = (view: ReturnType<typeof renderAthena>) => Promise<unknown>;

let athena: FakeAthena;

beforeEach(() => {
  athena = new FakeAthena().install();
  athena.handlers[LIST] = paged('WorkGroups', [[group('primary')]]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const press = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
const says = (text: string | RegExp) => screen.findByText(text);

describe('the scope of a page', () => {
  function ScopedPage() {
    const scope = useWorkGroupScope();
    // What a list or a form sends with every request.
    const listing = useAthenaListing({
      key: [HISTORY, scope.group?.Name ?? null],
      enabled: scope.state === 'listed',
      read: async (endpoint, _token, signal) => {
        const command = new ListQueryExecutionsCommand({ WorkGroup: scope.group?.Name });
        const answer = await sendAthena(endpoint, HISTORY, (client, options) => client.send(command, options), signal);
        return { items: answer.QueryExecutionIds ?? [] };
      },
    });
    return (
      <>
        <ScopeField scope={scope} />
        <p>{`${scope.state} ${scope.group?.Name ?? 'none'} ${listing.items?.join() ?? '-'}`}</p>
      </>
    );
  }
  const pages: Pages = ({ connection }) => (
    <AthenaVisit connection={connection}>
      <ScopedPage />
    </AthenaVisit>
  );
  const GROUPS = [
    [group('Primary'), group('analytics', { State: 'DISABLED', Description: 'Reports' })],
    [group('primary', { EngineVersion: { SelectedEngineVersion: 'AUTO', EffectiveEngineVersion: 'v3' } })],
  ];

  beforeEach(() => {
    athena.handlers[HISTORY] = () => Response.json({ QueryExecutionIds: ['first'] });
  });

  it.each([
    ['primary on a later page without a scope', undefined, 'primary'],
    ['an explicit group', 'Primary', 'Primary'],
    ['a disabled group', 'analytics', 'analytics'],
  ])('takes %s, and sends it by name', async (_what, scope, name) => {
    athena.handlers[LIST] = paged('WorkGroups', GROUPS);
    renderAthena(athena, listPath(QUERY_EXECUTIONS_PATH, scope), pages);
    await says(`listed ${name} first`);
    expect(athena.asks(HISTORY)).toEqual([{ WorkGroup: name }]);
    expect(choiceField('Work group').error()).toBeUndefined();
  });

  it('shows what the emulator says of the group', async () => {
    athena.handlers[LIST] = paged('WorkGroups', GROUPS);
    renderAthena(athena, listPath(QUERY_EXECUTIONS_PATH), pages);
    await says('listed primary first');
    const field = choiceField('Work group');
    expect(field.shown()).toMatch(/primary.*ENABLED.*Engine AUTO.*Effective v3/);
    await field.open();
    await waitFor(() => expect(field.options()).toHaveLength(2));
    expect(field.options()[1]).toMatch(/analytics.*Reports.*DISABLED/);
  });

  it.each([
    ['a group that is not listed', 'gone', 'missing none -', 'Work group gone not found. Choose a work group.'],
    ['an empty group', '', 'missing none -', 'Choose a work group.'],
  ])('puts no other group in the place of %s', async (_what, scope, state, error) => {
    renderAthena(athena, listPath(QUERY_EXECUTIONS_PATH, scope), pages);
    await says(state);
    expect(choiceField('Work group').error()).toBe(error);
    expect(athena.asks(HISTORY)).toEqual([]);
  });

  it('asks for a group when primary is absent, and moves to the one chosen', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[group('a')], [group('b')]]);
    const view = renderAthena(athena, listPath(QUERY_EXECUTIONS_PATH), pages);
    await says('unchosen none -');
    const field = choiceField('Work group');
    expect(field.error()).toBe('Choose a work group.');
    await field.choose('a');
    await says('listed a first');
    expect(view.address()).toBe(HISTORY_A);
    expect(choiceField('Work group').error()).toBeUndefined();
  });

  it('keeps the reason of a failed read apart from an absent group, and reads again', async () => {
    athena.handlers[LIST] = () => refused('InternalServerException', 'Try later.', 500);
    renderAthena(athena, HISTORY_A, pages);
    await says(/Try later\./);
    expect(screen.queryByText(/not found/)).toBeNull();
    athena.handlers[LIST] = paged('WorkGroups', [[group('a')]]);
    await press('Retry');
    await says('listed a first');
  });

  const absent = paged('WorkGroups', [[group('other')]]);
  const failing = () => refused('InternalServerException', 'Try later.', 500);
  const unsupported = () => refused('NotImplementedException', 'Not implemented.', 501);

  it.each([
    ['was missing', HISTORY_A, 'a', absent, 'missing none -'],
    ['could not be read', HISTORY_A, 'a', failing, 'failed none -'],
    ['was missing as primary', QUERY_EXECUTIONS_PATH, 'primary', absent, 'unchosen none -'],
    ['could not be read as primary', QUERY_EXECUTIONS_PATH, 'primary', failing, 'failed none -'],
  ])('takes the group of its address that %s once a fresh list has it', async (_what, path, name, before, state) => {
    athena.handlers[LIST] = before;
    const view = renderAthena(athena, path, pages);
    await says(state);
    expect(athena.asks(HISTORY)).toEqual([]);
    const { key } = view.router.state.location;

    athena.handlers[LIST] = paged('WorkGroups', [[group('other')], [group(name)]]);
    const field = choiceField('Work group');
    await field.open();
    await waitFor(() => expect(field.options()).toHaveLength(1));
    await field.loadMore();
    await waitFor(() => expect(field.options()).toHaveLength(2));
    const answer = athena.hold(LIST);
    await act(async () => field.select.selectOptionByValue(name));

    // While it is read again, nothing is said of the group from the earlier read.
    await says('resolving none -');
    await says('Loading work groups…');
    expect(field.error()).toBeUndefined();
    await answer(0, Response.json({ WorkGroups: [group(name)] }));
    await says(`listed ${name} first`);
    expect(field.shown()).toContain(name);
    expect(field.error()).toBeUndefined();
    expect(athena.asks(HISTORY)).toEqual([{ WorkGroup: name }]);
    expect(view.address()).toBe(path);
    expect(view.router.state.location.key).toBe(key);
  });

  it.each([
    ['a group', HISTORY_A, 'a'],
    ['no group', QUERY_EXECUTIONS_PATH, 'primary'],
  ])('waits for the engine before it says anything of an address with %s', async (_what, path, name) => {
    athena.handlers[LIST] = paged('WorkGroups', [[group(name)]]);
    const view = renderAthena(athena, path, pages, { reached: false });
    await says('resolving none -');
    await says('Loading work groups…');
    expect(choiceField('Work group').error()).toBeUndefined();
    expect(athena.sent).toEqual([]);
    await view.name('local');
    await says(`listed ${name} first`);
    expect(view.address()).toBe(path);
  });

  it.each([
    ['a group', HISTORY_A, 'a'],
    ['no group', QUERY_EXECUTIONS_PATH, 'primary'],
  ])('does not call the group absent when the list leads round, at an address with %s', async (_what, path, name) => {
    athena.handlers[LIST] = () => Response.json({ WorkGroups: [group('other')], NextToken: 't1' });
    renderAthena(athena, path, pages);
    await says('failed none -');
    await says(new RegExp(REPEATED));
    expect(choiceField('Work group').error()).toBeUndefined();
    expect(screen.queryByText(/not found/)).toBeNull();
    expect(athena.asks(LIST)).toEqual([{ MaxResults: 50 }, { MaxResults: 50, NextToken: 't1' }]);
    expect(athena.asks(HISTORY)).toEqual([]);
    athena.handlers[LIST] = paged('WorkGroups', [[group('other')], [group(name)]]);
    await press('Retry');
    await says(`listed ${name} first`);
  });

  it('finds its group behind an empty page that is not the last', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[group('other')], [], [group('a')]]);
    renderAthena(athena, HISTORY_A, pages);
    await says('listed a first');
    expect(athena.asks(LIST)).toEqual([
      { MaxResults: 50 },
      { MaxResults: 50, NextToken: 't1' },
      { MaxResults: 50, NextToken: 't2' },
    ]);
  });

  it.each([
    ['is missing', absent, 'missing none -'],
    ['could not be read', failing, 'failed none -'],
  ])('moves to another group when its own %s', async (_what, before, state) => {
    athena.handlers[LIST] = before;
    const view = renderAthena(athena, HISTORY_A, pages);
    await says(state);
    athena.handlers[LIST] = paged('WorkGroups', [[group('a'), group('b')]]);
    await choiceField('Work group').choose('b');
    await says('listed b first');
    expect(view.address()).toBe(HISTORY_B);
    expect(athena.asks(HISTORY)).toEqual([{ WorkGroup: 'b' }]);
  });

  it('reads nothing again when the listed group is chosen again', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[group('a'), group('b')]]);
    const view = renderAthena(athena, HISTORY_A, pages);
    await says('listed a first');
    const { key } = view.router.state.location;
    await choiceField('Work group').choose('a');
    // The first read of the scope and the opened list.
    expect(athena.asks(LIST)).toHaveLength(2);
    expect(athena.asks(HISTORY)).toHaveLength(1);
    expect(view.router.state.location.key).toBe(key);
  });

  it('offers no Retry and no group when the emulator does not implement the list', async () => {
    athena.handlers[LIST] = unsupported;
    const view = renderAthena(athena, HISTORY_A, pages);
    await says('failed none -');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    const field = choiceField('Work group');
    await field.open();
    await waitFor(() => expect(field.list()).toMatch(/could not be loaded/));
    expect(field.options()).toEqual([]);
    // One for the scope and one for the list opened, neither sent again.
    expect(athena.asks(LIST)).toHaveLength(2);
    expect(athena.asks(HISTORY)).toEqual([]);
    expect(view.address()).toBe(HISTORY_A);
  });
});

describe('group, catalog and database choices', () => {
  function ContextPage({ start }: { start?: ContextStart | undefined }) {
    const context = useQueryContext(start);
    return (
      <>
        <ScopeField scope={useWorkGroupScope()} />
        <QueryContextFields context={context} />
        <p>{`${context.catalog.state} ${context.database.state} ${String(context.verified)} ${String(context.settled)}`}</p>
      </>
    );
  }
  const pagesFrom =
    (start?: ContextStart): Pages =>
    ({ connection }) => (
      <AthenaVisit connection={connection}>
        <ContextPage start={start} />
      </AthenaVisit>
    );

  it.each([
    ['Work group', LIST, 'WorkGroups', group('made', { Description: 'Outside' }), group('bare'), 'work groups'],
    [
      'Data catalog',
      CATALOGS,
      'DataCatalogsSummary',
      { CatalogName: 'made', Type: 'HIVE' },
      { CatalogName: 'bare' },
      'data catalogs',
    ],
  ])('reads %s again on every opening, a page at a time', async (label, operation, member, made, bare, things) => {
    renderAthena(athena, HISTORY_A, pagesFrom());
    await says(/^none none/);
    const field = choiceField(label);
    athena.handlers[operation] = paged(member, [[bare], [made]]);
    await field.open();
    await waitFor(() => expect(field.list()).toContain('bare'));
    expect(field.list()).not.toContain('made');
    await field.loadMore();
    await waitFor(() => expect(field.list()).toMatch(/made.*(Outside|HIVE)/));
    expect(athena.asks(operation).slice(-2)).toEqual([{ MaxResults: 50 }, { MaxResults: 50, NextToken: 't1' }]);

    await field.close();
    athena.handlers[operation] = () => refused('InternalServerException', 'Try later.', 500);
    await field.open();
    await waitFor(() =>
      expect(field.list()).toContain(`The ${things} could not be loaded: InternalServerException: Try later.`),
    );
    expect(field.list()).not.toContain('bare');
    athena.handlers[operation] = paged(member, [[]]);
    await field.retry();
    await waitFor(() => expect(field.list()).toContain(`No ${things} found.`));
  });

  it('locks the database until a catalog is chosen, then reads that catalog', async () => {
    athena.handlers[CATALOGS] = paged('DataCatalogsSummary', [catalogs('AwsDataCatalog', 'other')]);
    athena.handlers[DATABASES] = paged('DatabaseList', [[{ Name: 'one' }], [{ Name: 'two', Description: 'Second' }]]);
    renderAthena(athena, HISTORY_A, pagesFrom());
    await says('none none false true');
    expect(choiceField('Database').isLocked()).toBe(true);
    expect(choiceField('Database').shown()).toContain('Choose a data catalog first');

    await choiceField('Data catalog').choose('other');
    await says('listed none false true');
    const database = choiceField('Database');
    await database.open();
    await waitFor(() => expect(database.list()).toContain('one'));
    await database.loadMore();
    await waitFor(() => expect(database.list()).toMatch(/two.*Second/));
    expect(athena.asks(DATABASES)).toEqual([
      { CatalogName: 'other', MaxResults: 50 },
      { CatalogName: 'other', MaxResults: 50, NextToken: 't1' },
    ]);
    await act(async () => database.select.selectOptionByValue('two'));
    await says('listed listed true true');
  });

  /** The databases of each catalog, in pages. */
  function holding(held: Record<string, string[][]>) {
    athena.handlers[CATALOGS] = paged('DataCatalogsSummary', [catalogs(...Object.keys(held))]);
    athena.handlers[DATABASES] = (input, signal) =>
      paged(
        'DatabaseList',
        (held[String(input.CatalogName)] ?? []).map((page) => names(...page)),
      )(input, signal);
  }
  const START_PAIR = { catalog: 'home', database: 'sales' };

  it('keeps a database that another catalog lists on a later page', async () => {
    holding({ home: [['sales']], away: [['x'], ['sales']] });
    renderAthena(athena, HISTORY_A, pagesFrom(START_PAIR));
    await says('listed listed true true');
    await choiceField('Data catalog').choose('away');
    await says('listed listed true true');
    expect(choiceField('Database').shown()).toContain('sales');
    expect(athena.asks(DATABASES).at(-1)).toEqual({ CatalogName: 'away', MaxResults: 50, NextToken: 't1' });
  });

  it('clears a database that no page lists, and brings it back with its catalog', async () => {
    holding({ home: [['sales']], away: [['x'], ['y']], far: [['sales']] });
    renderAthena(athena, HISTORY_A, pagesFrom(START_PAIR));
    await says('listed listed true true');
    await choiceField('Data catalog').choose('away');
    await says('listed cleared false false');
    expect(choiceField('Database').error()).toBe('Choose a database for away.');
    expect(choiceField('Database').shown()).not.toContain('sales');

    // A database cleared once is not chosen again by a third catalog that happens to list it.
    await choiceField('Data catalog').choose('far');
    await waitFor(() => expect(choiceField('Database').error()).toBe('Choose a database for far.'));
    await choiceField('Data catalog').choose('home');
    await says('listed listed true true');
    expect(choiceField('Database').shown()).toContain('sales');
  });

  it('follows the last of two catalog changes, whatever answers later', async () => {
    holding({ home: [['sales']], away: [[]], far: [['sales']] });
    renderAthena(athena, HISTORY_A, pagesFrom(START_PAIR));
    await says('listed listed true true');
    const answer = athena.hold(DATABASES);
    await choiceField('Data catalog').choose('away');
    await waitFor(() => expect(athena.asks(DATABASES)).toHaveLength(2));
    await choiceField('Data catalog').choose('far');
    await waitFor(() => expect(athena.asks(DATABASES)).toHaveLength(3));
    await answer(1, Response.json({ DatabaseList: names('sales') }));
    await says('listed listed true true');
    await answer(0, Response.json({ DatabaseList: [] }));
    expect(choiceField('Data catalog').shown()).toContain('far');
    expect(choiceField('Database').shown()).toContain('sales');
    expect(choiceField('Database').error()).toBeUndefined();
  });

  it('keeps the selection when the databases cannot be read, and checks it again', async () => {
    holding({ home: [['sales']] });
    const listed = athena.handlers[DATABASES];
    athena.handlers[DATABASES] = () => refused('MetadataException', 'No metastore.');
    renderAthena(athena, HISTORY_A, pagesFrom(START_PAIR));
    await says('listed failed false false');
    await says(/No metastore\./);
    expect(choiceField('Database').shown()).toContain('sales');
    expect(choiceField('Database').error()).toBeUndefined();
    if (listed !== undefined) athena.handlers[DATABASES] = listed;
    await press('Retry');
    await says('listed listed true true');
  });

  it('keeps a starting pair that is not listed, and leaves it unverified', async () => {
    holding({ home: [['x']] });
    const view = renderAthena(athena, HISTORY_A, pagesFrom(START_PAIR));
    await says('listed missing false false');
    expect(choiceField('Database').shown()).toContain('sales');
    expect(choiceField('Database').error()).toBe('Database sales not found in home.');
    view.unmount();
    holding({ other: [['sales']] });
    renderAthena(athena, HISTORY_A, pagesFrom(START_PAIR));
    await says('missing missing false false');
    expect(choiceField('Data catalog').error()).toBe('Data catalog home not found.');
    // No database list was read, so nothing is said of the database.
    expect(choiceField('Database').shown()).toContain('sales');
    expect(choiceField('Database').error()).toBeUndefined();
    expect(athena.asks(DATABASES)).toHaveLength(1);
  });

  it('does not call a catalog or a database absent when its list leads round', async () => {
    holding({ home: [['sales']] });
    const { [CATALOGS]: listed } = athena.handlers;
    athena.handlers[CATALOGS] = () => Response.json({ DataCatalogsSummary: catalogs('other'), NextToken: 't1' });
    athena.handlers[DATABASES] = () => Response.json({ DatabaseList: names('other'), NextToken: 't1' });
    renderAthena(athena, HISTORY_A, pagesFrom(START_PAIR));
    await says('failed failed false false');
    await says(new RegExp(REPEATED));
    expect(choiceField('Data catalog').error()).toBeUndefined();
    if (listed !== undefined) athena.handlers[CATALOGS] = listed;
    await press('Retry');
    await says('listed failed false false');
    await says(new RegExp(REPEATED));
    expect(choiceField('Database').shown()).toContain('sales');
    expect(choiceField('Database').error()).toBeUndefined();
  });

  it('says that a database is not found only once every page lacks it, until another is chosen', async () => {
    holding({ home: [['x'], ['y']], away: [['x']] });
    const answer = athena.hold(DATABASES);
    renderAthena(athena, HISTORY_A, pagesFrom({ catalog: 'home', database: 'my  sales' }));
    await says('listed checking false false');
    await answer(0, Response.json({ DatabaseList: names('x'), NextToken: 't1' }));
    await waitFor(() => expect(athena.asks(DATABASES)).toHaveLength(2));
    await says('Checking my\\u0020\\u0020sales in home…');
    expect(choiceField('Database').error()).toBeUndefined();
    await answer(1, Response.json({ DatabaseList: names('y') }));
    await says('listed missing false false');
    expect(choiceField('Database').shown()).toContain('my\\u0020\\u0020sales');
    expect(choiceField('Database').error()).toBe('Database my\\u0020\\u0020sales not found in home.');

    holding({ home: [['x'], ['y']], away: [['x']] });
    await choiceField('Data catalog').choose('away');
    await says('listed cleared false false');
    expect(choiceField('Database').error()).toBe('Choose a database for away.');
    await choiceField('Data catalog').choose('home');
    await says('listed missing false false');
    expect(choiceField('Database').error()).toBe('Database my\\u0020\\u0020sales not found in home.');
    await choiceField('Database').choose('x');
    await says('listed listed true true');
    expect(choiceField('Database').error()).toBeUndefined();
  });
});

it('reads a group by its exact name and refuses an answer about another', async () => {
  function Group() {
    const { value, failure } = useWorkGroup('..');
    return <p>{value?.Description ?? failure?.kind ?? 'reading'}</p>;
  }
  const pages: Pages = ({ connection }) => (
    <AthenaVisit connection={connection}>
      <Group />
    </AthenaVisit>
  );
  athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: '..', Description: 'Dots' } });
  const view = renderAthena(athena, itemPath(WORK_GROUPS_PATH, '..'), pages);
  await says('Dots');
  expect(athena.asks(GET)).toEqual([{ WorkGroup: '..' }]);
  view.unmount();
  athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: 'primary' } });
  renderAthena(athena, itemPath(WORK_GROUPS_PATH, '..'), pages);
  await says('other');
});

it('reads the account, the region and the Identity Center instances through the engine', async () => {
  const { endpoint, handlers } = athena;
  const { signal } = new AbortController();
  handlers.GetCallerIdentity = () =>
    new Response(
      '<GetCallerIdentityResponse><GetCallerIdentityResult><Account>000000000000</Account></GetCallerIdentityResult></GetCallerIdentityResponse>',
      { headers: { 'content-type': 'text/xml' } },
    );
  handlers.ListInstances = () => Response.json({ Instances: [{ Name: 'center' }] });
  const identity = await sendSts(
    endpoint,
    'GetCallerIdentity',
    (client, options) => client.send(new GetCallerIdentityCommand({}), options),
    signal,
  );
  const instances = await sendSsoAdmin(
    endpoint,
    'ListInstances',
    (client, options) => client.send(new ListInstancesCommand({}), options),
    signal,
  );
  expect(identity.Account).toBe('000000000000');
  expect(instances.Instances?.map(({ Name }) => Name)).toEqual(['center']);
  await expect(athenaRegion(endpoint)).resolves.toBe('us-east-1');
});

describe('a search through the pages of a list', () => {
  type Find = (endpoint: string, signal: AbortSignal) => Promise<unknown>;

  /** Each page by the token that leads to it, `''` for the first, with the token it gives. */
  function search(pages: Record<string, [items: string[], next?: string]>) {
    const asked: (string | undefined)[] = [];
    const found = findOnPages(
      async (token) => {
        asked.push(token);
        const [items, next] = pages[token ?? ''] ?? [[]];
        return tokenPage(items, next);
      },
      (item) => item === 'wanted',
      DATABASES,
    );
    return { found, asked };
  }

  it.each([
    ['later pages', { '': [['x'], 'b'], b: [[], 'c'], c: [[], 'd'], d: [['wanted'], 'e'] }, 'wanted'],
    ['a first page', { '': [[], 'b'], b: [[], 'c'], c: [['x'], 'd'], d: [['wanted']] }, 'wanted'],
    ['pages up to the end', { '': [['x'], 'b'], b: [[], 'c'], c: [['y'], 'd'], d: [[]] }, undefined],
  ] satisfies [string, Record<string, [string[], string?]>, string | undefined][])(
    'follows the tokens through %s without items',
    async (_what, pages, found) => {
      const searched = search(pages);
      await expect(searched.found).resolves.toBe(found);
      expect(searched.asked).toEqual([undefined, 'b', 'c', 'd']);
    },
  );

  it.each([
    ['an earlier page', 'b'],
    ['the same page', 'c'],
  ])('fails when a token leads back to %s, for the list was not read to its end', async (_what, back) => {
    const { found, asked } = search({ '': [['x'], 'b'], b: [[], 'c'], c: [['y'], back] });
    await expect(found).rejects.toMatchObject({
      failure: { kind: 'other', operation: DATABASES, code: UNREADABLE_ANSWER, message: REPEATED },
    });
    expect(asked).toEqual([undefined, 'b', 'c']);
  });

  it('takes a match from the page whose token leads back', async () => {
    const { found, asked } = search({ '': [['x'], 'b'], b: [['wanted'], 'b'] });
    await expect(found).resolves.toBe('wanted');
    expect(asked).toEqual([undefined, 'b']);
  });

  it.each<[string, string, Find]>([
    [LIST, 'WorkGroups', (endpoint, signal) => findScopeGroup(endpoint, 'a', signal)],
    [CATALOGS, 'DataCatalogsSummary', (endpoint, signal) => findDataCatalog(endpoint, 'home', signal)],
    [DATABASES, 'DatabaseList', (endpoint, signal) => findDatabase(endpoint, 'home', 'sales', signal)],
  ])('names %s when that list leads round', async (operation, items, find) => {
    athena.handlers[operation] = () => Response.json({ [items]: [], NextToken: 't1' });
    await expect(find(athena.endpoint, new AbortController().signal)).rejects.toMatchObject({
      failure: { kind: 'other', operation, code: UNREADABLE_ANSWER, message: REPEATED },
    });
    expect(athena.asks(operation).map(({ NextToken }) => NextToken)).toEqual([undefined, 't1']);
  });
});

it('joins a batch to its IDs in their order, with a reason of its own for each one it lacks', () => {
  const rows = joinBatch(['1', '2', '3', '4'], [{ id: '4' }, { id: '1' }], ({ id }) => id, [
    { id: '3', code: 'INVALID_INPUT', message: 'Gone.' },
  ]);
  expect(rows.map(({ id }) => id)).toEqual(['1', '2', '3', '4']);
  expect(rows.map(({ value, refusal }) => value?.id ?? refusalText(refusal ?? {}))).toEqual([
    '1',
    'No details returned for this ID.',
    'INVALID_INPUT: Gone.',
    '4',
  ]);
});

describe('what a page hands to the next', () => {
  const NAMED: QueryDraft = { kind: 'named', workGroup: 'a', sql: ' SELECT  1\n', database: 'sales' };
  const STATEMENT: QueryDraft = { kind: 'statement', workGroup: 'a', sql: 'EXECUTE "Of:Mine"' };
  const PREPARED: QueryDraft = { ...STATEMENT, definition: ' SELECT ?\n-- "saved"' };
  const COPY: QueryDraft = {
    kind: 'execution',
    workGroup: 'a',
    sql: ' SELECT ?, ?, ?\n',
    catalog: 'other',
    database: 'sales',
    parameters: ["'x y'", '1', "'x y'"],
  };
  const BARE_COPY: QueryDraft = { kind: 'execution', workGroup: 'a', sql: 'SELECT 1' };
  const EDITOR_A = newPath(QUERY_EXECUTIONS_PATH, 'a');
  const EDITOR_B = newPath(QUERY_EXECUTIONS_PATH, 'b');
  const SAVED = itemPath(NAMED_QUERIES_PATH, '1', 'a');

  let taken: (QueryDraft | undefined)[];
  function Editor() {
    const { draft } = useAthenaPage().visit;
    const [initial] = useState(draft);
    taken.push(initial);
    return <p>{draft?.sql ?? 'blank'}</p>;
  }
  function Saved({ draft }: { draft: QueryDraft }) {
    const { visit } = useAthenaPage();
    return <button onClick={() => visit.openInEditor(draft)}>Open</button>;
  }
  const pagesWith =
    (draft: QueryDraft): Pages =>
    ({ pathname, connection }) => (
      <AthenaVisit connection={connection}>
        {pathname === `${QUERY_EXECUTIONS_PATH}/new` ? <Editor /> : <Saved draft={draft} />}
      </AthenaVisit>
    );

  beforeEach(() => {
    taken = [];
  });

  it.each<[string, QueryDraft]>([
    ['a named query', NAMED],
    ['a statement', STATEMENT],
    ['a statement with its definition', PREPARED],
    ['a copy of an execution', COPY],
    ['a copy without context or parameters', BARE_COPY],
    ['a copy with a database and no catalog', { ...BARE_COPY, database: 'sales' }],
  ])('gives the editor exactly %s and sends nothing', async (_what, draft) => {
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    const view = renderAthena(athena, SAVED, pagesWith(draft), { strict: true });
    await press('Open');
    expect(view.address()).toBe(EDITOR_A);
    expect(taken.at(-1)).toStrictEqual(draft);
    expect(flashText()).toBe('Query loaded into editor.');
    expect(athena.sent).toEqual([]);
    // The address is the whole of what the browser keeps, and no announcement repeats the query.
    expect(view.router.state.location).toMatchObject({ search: '?workGroup=a', hash: '', state: null });
    expect(stored).not.toHaveBeenCalled();
    for (const region of document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')) {
      expect(region.textContent).not.toMatch(/SELECT|EXECUTE/);
    }
  });

  describe.each([
    ['a named query', NAMED],
    ['a statement with its definition', PREPARED],
    ['a copy of an execution', COPY],
  ])('%s', (_kind, draft) => {
    it.each<[string, Move]>([
      ['another group and back', async (view) => (await view.go(EDITOR_B), await view.go(-1))],
      ['another group', (view) => view.go(EDITOR_B)],
      ['another target', (view) => view.switchTarget('second')],
      ['Back and Forward', async (view) => (await view.go(-1), await view.go(1))],
    ])('is not given again after %s', async (_what, move) => {
      const view = renderAthena(athena, SAVED, pagesWith(draft));
      await press('Open');
      expect(screen.queryByText('blank')).toBeNull();
      await move(view);
      await says('blank');
      expect(flashText()).toBe('');
    });

    it('is not given to another address', async () => {
      const view = renderAthena(athena, SAVED, pagesWith(draft));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Open' }));
        await view.router.navigate(EDITOR_B);
      });
      await says('blank');
      await view.go(EDITOR_A);
      await says('blank');
      expect(taken.every((each) => each === undefined)).toBe(true);
    });

    it('goes when the document is left, and a load starts blank', async () => {
      const view = renderAthena(athena, SAVED, pagesWith(draft));
      await press('Open');
      await act(async () => window.dispatchEvent(new Event('pagehide')));
      await says('blank');
      view.unmount();
      renderAthena(athena, EDITOR_A, pagesWith(draft));
      await says('blank');
    });
  });
});

describe('reads and writes across visits', () => {
  let visits: Visit[];
  function Work() {
    const { visit } = useAthenaPage();
    visits.push(visit);
    const read = useAthenaRead({
      key: [EXECUTION, 'g'],
      read: async (endpoint, signal) => {
        const command = new GetQueryExecutionCommand({ QueryExecutionId: 'g' });
        const answer = await sendAthena(
          endpoint,
          EXECUTION,
          (client, options) => client.send(command, options),
          signal,
        );
        return answer.QueryExecution?.WorkGroup;
      },
    });
    const write = useAthenaWrite({
      operation: START,
      send: (endpoint, sql: string, signal) => {
        const command = new StartQueryExecutionCommand({ QueryString: sql });
        return sendAthenaOnce(endpoint, START, (client, options) => client.send(command, options), signal);
      },
      affected: () => [[EXECUTION, 'g'], WORK_GROUP_LISTS],
    });
    const twice = (accepted: () => void) => {
      write.submit('SELECT 1', accepted);
      write.submit('SELECT 1', accepted);
    };
    const state = write.failure?.kind ?? (write.pending ? 'pending' : 'idle');
    return (
      <>
        <p>{`${read.value ?? read.failure?.kind ?? 'reading'} ${state}`}</p>
        <button onClick={() => twice(() => visit.leave(listPath(WORK_GROUPS_PATH), success('Submitted.')))}>
          Submit
        </button>
        <button onClick={() => twice(() => visit.show(success('Submitted.')))}>Submit and stay</button>
      </>
    );
  }
  const pages: Pages = ({ pathname, connection }) => (
    <AthenaVisit connection={connection}>{pathname === WORK_GROUPS_PATH ? <p>Groups</p> : <Work />}</AthenaVisit>
  );
  const execution = (WorkGroup: string) => Response.json({ QueryExecution: { QueryExecutionId: 'g', WorkGroup } });
  const accepted = () => Response.json({ QueryExecutionId: '1' });

  let answerRead: ReturnType<FakeAthena['hold']>;
  let answerWrite: ReturnType<FakeAthena['hold']>;
  beforeEach(() => {
    visits = [];
    answerRead = athena.hold(EXECUTION);
    answerWrite = athena.hold(START);
  });
  const readsReach = (count: number) =>
    waitFor(() => expect(athena.asks(EXECUTION).length).toBeGreaterThanOrEqual(count));

  const MOVES: [string, Move][] = [
    ['another group', (view) => view.go(HISTORY_B)],
    ['another group and back', async (view) => (await view.go(HISTORY_B), await view.go(-1))],
    ['another target', (view) => view.switchTarget('second')],
    ['a target there and back', async (view) => (await view.switchTarget('second'), await view.switchTarget('local'))],
  ];

  it.each(MOVES)('shows nothing of a late read after %s', async (_what, move) => {
    const view = renderAthena(athena, HISTORY_A, pages);
    await readsReach(1);
    await move(view);
    await readsReach(2);
    await answerRead(0, execution('old'));
    await says('reading idle');
    await answerRead(athena.asks(EXECUTION).length - 1, execution('new'));
    await says('new idle');
  });

  it.each(MOVES)('neither moves nor announces for a late write after %s', async (_what, move) => {
    const view = renderAthena(athena, HISTORY_A, pages);
    await press('Submit');
    await says('reading pending');
    await waitFor(() => expect(athena.asks(START)).toHaveLength(1));
    await move(view);
    const before = view.address();
    await says('reading idle');
    await answerWrite(0, accepted());
    expect(view.address()).toBe(before);
    expect(flashText()).not.toContain('Submitted.');
  });

  it('sends one write for two submissions and leads on with its result', async () => {
    const view = renderAthena(athena, HISTORY_A, pages);
    await press('Submit');
    await answerWrite(0, accepted());
    await waitFor(() => expect(view.address()).toBe(WORK_GROUPS_PATH));
    expect(flashText()).toContain('Submitted.');
    expect(athena.asks(START)).toHaveLength(1);
  });

  it('reads again what an accepted write changed', async () => {
    renderAthena(athena, HISTORY_A, pages);
    await answerRead(0, execution('before'));
    await says('before idle');
    await press('Submit and stay');
    await answerWrite(0, accepted());
    await answerRead(1, execution('after'));
    await says('after idle');
    expect(flashText()).toContain('Submitted.');
  });

  it('gives each submission a token of its own', async () => {
    renderAthena(athena, HISTORY_A, pages);
    await press('Submit');
    await answerWrite(0, refused('InvalidRequestException', 'No output location.'));
    await says('reading other');
    await press('Submit');
    await waitFor(() => expect(athena.asks(START)).toHaveLength(2));
    const tokens = athena.asks(START).map(({ ClientRequestToken }) => String(ClientRequestToken));
    expect(new Set(tokens).size).toBe(2);
    for (const token of tokens) expect(token.length).toBeGreaterThanOrEqual(32);
  });

  it('does not resend a write whose session was refused', async () => {
    renderAthena(athena, HISTORY_A, pages);
    await press('Submit');
    await answerWrite(
      0,
      Response.json(
        { __type: 'SessionInvalid', message: 'The session is not known.' },
        { status: 401, headers: { 'www-authenticate': 'emuforge-session' } },
      ),
    );
    await says('reading other');
    expect(athena.asks(START)).toHaveLength(1);
  });

  it('does not send a write that still waits for its session once the target changed', async () => {
    let open: (response: Response) => void = () => undefined;
    const played = athena.engine.fetch;
    const session = new Promise<Response>((resolve) => (open = resolve));
    vi.spyOn(athena.engine, 'fetch').mockImplementation((input, init) =>
      String(input).endsWith('/session') ? session : played(input, init),
    );
    const view = renderAthena(athena, HISTORY_A, pages);
    await press('Submit');
    await view.switchTarget('second');
    await act(async () => open(Response.json({ token: 'a'.repeat(64) })));
    await readsReach(1);
    await answerRead(athena.asks(EXECUTION).length - 1, execution('new'));
    await says('new idle');
    expect(athena.asks(START)).toEqual([]);
  });

  it('keeps the visit when the engine first names its target', async () => {
    const view = renderAthena(athena, HISTORY_A, pages);
    const { id: first } = visits.at(-1) ?? {};
    await view.name('local');
    expect(visits.at(-1)?.id).toBe(first);
    await view.name('second');
    expect(visits.at(-1)?.id).not.toBe(first);
  });
});

describe('a result', () => {
  function List() {
    const { visit } = useAthenaPage();
    const { value, failure, loading, refresh } = useWorkGroup('g');
    if (loading) return <p>Loading</p>;
    return (
      <>
        <p>{value === undefined ? `Failed ${failure?.kind ?? ''}` : 'Loaded'}</p>
        <button onClick={() => visit.show(success('Local result.'))}>Act</button>
        <button onClick={refresh}>Refresh</button>
      </>
    );
  }
  function Detail() {
    const { visit } = useAthenaPage();
    return <button onClick={() => visit.leave(HISTORY_A, success('Deleted.'))}>Delete</button>;
  }
  const pages: Pages = ({ pathname, connection }) => (
    <AthenaVisit connection={connection}>{pathname === QUERY_EXECUTIONS_PATH ? <List /> : <Detail />}</AthenaVisit>
  );
  const DETAIL = itemPath(QUERY_EXECUTIONS_PATH, '1', 'a');

  const RESULTS: [string, string, string, () => Promise<unknown>][] = [
    ['shown here', HISTORY_A, 'Local result.', () => press('Act')],
    ['handed over', DETAIL, 'Deleted.', () => press('Delete')],
  ];

  it.each(RESULTS)('%s stays while the page loads, fails and reads again', async (_what, from, text, make) => {
    athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: 'g' } });
    renderAthena(athena, from, pages);
    if (from === HISTORY_A) await says('Loaded');
    const answer = athena.hold(GET);
    await make();
    if (from === HISTORY_A) await press('Refresh');
    else await says('Loading');
    expect(flashText()).toBe(text);
    await answer(0, refused('InvalidRequestException', 'No.'));
    await says('Failed other');
    expect(flashText()).toBe(text);
    await press('Refresh');
    await answer(1, Response.json({ WorkGroup: { Name: 'g' } }));
    await says('Loaded');
    expect(flashText()).toBe(text);
  });

  it.each(RESULTS)(
    '%s goes with a change of the group alone and stays gone on Back',
    async (_what, from, text, make) => {
      athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: 'g' } });
      const view = renderAthena(athena, from, pages);
      if (from === HISTORY_A) await says('Loaded');
      await make();
      await says('Loaded');
      expect(flashText()).toBe(text);
      await view.go(HISTORY_B);
      expect(flashText()).toBe('');
      await view.go(-1);
      await says('Loaded');
      expect(view.address()).toBe(HISTORY_A);
      expect(flashText()).toBe('');
    },
  );

  it('is not shown on another address of the page it was handed to', async () => {
    athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: 'g' } });
    const view = renderAthena(athena, DETAIL, pages);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      await view.router.navigate(HISTORY_B);
    });
    await says('Loaded');
    expect(view.address()).toBe(HISTORY_B);
    expect(flashText()).toBe('');
    await view.go(HISTORY_A);
    expect(flashText()).toBe('');
  });

  it.each(RESULTS)('%s goes with the target', async (_what, from, text, make) => {
    athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: 'g' } });
    const view = renderAthena(athena, from, pages);
    if (from === HISTORY_A) await says('Loaded');
    await make();
    expect(flashText()).toBe(text);
    await view.switchTarget('second');
    expect(flashText()).toBe('');
    await view.switchTarget('local');
    expect(flashText()).toBe('');
  });
});
