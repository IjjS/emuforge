import type { GraphqlApi } from '@aws-sdk/client-appsync';
import { CognitoIdentityProviderClient, ListUserPoolsCommand } from '@aws-sdk/client-cognito-identity-provider';
import { IAMClient, ListRolesCommand } from '@aws-sdk/client-iam';
import { LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { createDraft, createGraphqlApiInput, editDraft, updateGraphqlApiInput, type AppSyncDraft } from './draft';
import { AppSyncFields } from './fields';
import { validateDraft } from './validation';

const ENGINE = 'http://127.0.0.1:9801';
const CONNECTION = { result: undefined, engineOrigin: ENGINE };
const ROLE = 'arn:aws:iam::000000000000:role/service';
const FUNCTION = 'arn:aws:lambda:us-east-1:000000000000:function:auth';
const POOL = 'eu-west-1_external';
const STORED_REGION = 'us-west-2';

const sources = [
  {
    kind: 'execution role',
    label: 'Merged API execution role',
    things: 'roles',
    operation: 'ListRoles',
    field: 'mergedApiExecutionRoleArn',
    value: ROLE,
    descriptors: ['Service role', ROLE, '/path/', 'Role notes'],
    first: { MaxItems: 50 },
    next: { MaxItems: 50, Marker: 'cursor' },
  },
  {
    kind: 'logging role',
    label: 'CloudWatch Logs role',
    things: 'roles',
    operation: 'ListRoles',
    field: 'cloudWatchLogsRoleArn',
    value: ROLE,
    descriptors: ['Service role', ROLE, '/path/', 'Role notes'],
    first: { MaxItems: 50 },
    next: { MaxItems: 50, Marker: 'cursor' },
  },
  {
    kind: 'Lambda',
    label: 'Lambda authorizer',
    things: 'functions',
    operation: 'ListFunctions',
    field: 'authorizerUri',
    value: FUNCTION,
    descriptors: ['Authorizer', FUNCTION, 'nodejs20.x', 'Function notes'],
    first: {},
    next: { Marker: 'cursor' },
  },
  {
    kind: 'pool',
    label: 'User pool',
    things: 'user pools',
    operation: 'ListUserPools',
    field: 'userPoolId',
    value: POOL,
    descriptors: ['External pool', POOL],
    first: { MaxResults: 25 },
    next: { MaxResults: 25, NextToken: 'cursor' },
  },
] as const;
type Source = (typeof sources)[number];
type Operation = Source['operation'];
type Command = ListRolesCommand | ListFunctionsCommand | ListUserPoolsCommand;

const request = vi.fn<(operation: Operation, input: Command['input'], signal: AbortSignal) => Promise<unknown>>();

function response(operation: Operation, ids: readonly string[], next?: string) {
  switch (operation) {
    case 'ListRoles':
      return {
        Roles: ids.map((Arn) => ({
          RoleName: 'Service role',
          Arn,
          Path: '/path/',
          Description: 'Role notes',
          AssumeRolePolicyDocument: JSON.stringify({
            Statement: [{ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' } }],
          }),
        })),
        IsTruncated: next !== undefined,
        Marker: next,
      };
    case 'ListFunctions':
      return {
        Functions: ids.map((FunctionArn) => ({
          FunctionName: 'Authorizer',
          FunctionArn,
          Runtime: 'nodejs20.x',
          Description: 'Function notes',
        })),
        NextMarker: next,
      };
    case 'ListUserPools':
      return {
        UserPools: ids.map((Id) => ({ Name: 'External pool', Id })),
        NextToken: next,
      };
  }
}

beforeEach(() => {
  request.mockReset().mockImplementation(async (operation) => response(operation, []));
  const target = (prototype: object) =>
    prototype as { send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown> };
  vi.spyOn(target(IAMClient.prototype), 'send').mockImplementation((command, { abortSignal }) =>
    request('ListRoles', command.input, abortSignal),
  );
  vi.spyOn(target(LambdaClient.prototype), 'send').mockImplementation((command, { abortSignal }) =>
    request('ListFunctions', command.input, abortSignal),
  );
  vi.spyOn(target(CognitoIdentityProviderClient.prototype), 'send').mockImplementation((command, { abortSignal }) =>
    request('ListUserPools', command.input, abortSignal),
  );
});
afterEach(() => vi.restoreAllMocks());

function deferred() {
  let resolve!: (reply: unknown) => void;
  const promise = new Promise<unknown>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function seed(source: Source, value?: string): GraphqlApi {
  const api: GraphqlApi = { name: 'Catalog', authenticationType: 'API_KEY', ownerContact: 'Keep me' };
  switch (source.field) {
    case 'mergedApiExecutionRoleArn':
      return { ...api, mergedApiExecutionRoleArn: value };
    case 'cloudWatchLogsRoleArn':
      return { ...api, logConfig: { fieldLogLevel: 'NONE', cloudWatchLogsRoleArn: value } };
    case 'authorizerUri':
      return { ...api, authenticationType: 'AWS_LAMBDA', lambdaAuthorizerConfig: { authorizerUri: value } };
    case 'userPoolId':
      return {
        ...api,
        authenticationType: 'AMAZON_COGNITO_USER_POOLS',
        userPoolConfig: { userPoolId: value, awsRegion: STORED_REGION, defaultAction: 'DENY' },
      };
  }
}

function open(api?: GraphqlApi, preset?: Partial<AppSyncDraft>) {
  const initial = api === undefined ? createDraft() : editDraft(api);
  const saved = vi.fn<(input: unknown) => void>();
  function Fields() {
    const [value, setValue] = useState({ ...initial, ...preset });
    const mode = api === undefined ? 'create' : 'edit';
    return (
      <>
        <AppSyncFields mode={mode} value={value} initial={initial} onChange={setValue} connection={CONNECTION} />
        <button
          onClick={() => {
            if (validateDraft(value, initial, mode).firstInvalid !== undefined) return;
            saved(mode === 'create' ? createGraphqlApiInput(value) : updateGraphqlApiInput('api', value));
          }}
        >
          Submit draft
        </button>
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Fields />
    </QueryClientProvider>,
  );
  return { saved, submit: () => fireEvent.click(screen.getByRole('button', { name: 'Submit draft' })) };
}

function select(label: string, scope: HTMLElement = document.body) {
  const field = createWrapper(scope)
    .findAllFormFields()
    .find((candidate) => candidate.findLabel()?.getElement().textContent === label);
  const found = field && createWrapper(field.getElement()).findSelect();
  if (!found) throw new Error(`No select for ${label}`);
  return found;
}

type Select = ReturnType<typeof select>;
function show(field: Select) {
  act(() => {
    field.openDropdown();
  });
}
function hide(field: Select) {
  act(() => {
    field.closeDropdown();
  });
}
function choose(field: Select, value: string) {
  expect(field.findDropdown().findOptionByValue(value)).not.toBeNull();
  act(() => {
    field.selectOptionByValue(value);
  });
}

function option(field: Select, value: string) {
  return waitFor(() => {
    const listed = field.findDropdown().findOptionByValue(value);
    if (listed === null) throw new Error(`Waiting for option ${value}`);
    return listed;
  });
}

function loadMore(field: Select) {
  const footer = field.findDropdownFooter();
  if (!footer) throw new Error('There is no dropdown footer');
  fireEvent.click(within(footer.getElement()).getByRole('button', { name: 'Load more' }));
}

function row(index: number): HTMLElement {
  const found = createWrapper(document.body)
    .findAllContainers()
    .find((container) => {
      const header = container.findHeader();
      return (
        header !== null &&
        within(header.getElement()).queryByRole('heading', { name: `Provider ${index}`, level: 3 }) !== null
      );
    });
  if (!found) throw new Error(`No provider row ${index}`);
  return found.getElement();
}

it.each(sources)(
  'reads fresh unfiltered $kind choices with identifiers and descriptions on every opening',
  async (source) => {
    const external = `${source.value}-later`;
    request
      .mockResolvedValueOnce(response(source.operation, [source.value]))
      .mockResolvedValueOnce(response(source.operation, [source.value, external]));
    open(seed(source));
    const field = select(source.label);
    expect(request).not.toHaveBeenCalled();
    show(field);
    const listed = await option(field, source.value);
    for (const descriptor of source.descriptors) expect(listed.getElement()).toHaveTextContent(descriptor);
    expect(field.findDropdown().findOptionByValue(external)).toBeNull();
    expect(within(field.findDropdown().getElement()).queryByRole('textbox')).not.toBeInTheDocument();
    hide(field);
    show(field);
    await option(field, external);
    expect(request.mock.calls.map(([operation, input]) => [operation, input])).toEqual([
      [source.operation, source.first],
      [source.operation, source.first],
    ]);
  },
);

it.each(sources)('passes the returned cursor and page size for $kind', async (source) => {
  const later = `${source.value}-next`;
  request
    .mockResolvedValueOnce(response(source.operation, [source.value], 'cursor'))
    .mockResolvedValueOnce(response(source.operation, [later]));
  open(seed(source));
  const field = select(source.label);
  show(field);
  await option(field, source.value);
  loadMore(field);
  await option(field, later);
  expect(request.mock.calls.map(([operation, input]) => [operation, input])).toEqual([
    [source.operation, source.first],
    [source.operation, source.next],
  ]);
});

it.each(sources)('shows independent loading and empty states for $kind', async (source) => {
  const pending = deferred();
  request.mockReturnValueOnce(pending.promise);
  open(seed(source));
  const field = select(source.label);
  show(field);
  expect(await screen.findByText(`Loading ${source.things}`)).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Owner contact' })).toHaveValue('Keep me');
  await act(async () => {
    pending.resolve(response(source.operation, []));
  });
  expect(await screen.findByText(`No ${source.things} available`)).toBeInTheDocument();
});

const failures = [
  { kind: 'access-denied', message: 'No permission here.' },
  { kind: 'other', code: 'InvalidRequest', message: 'The service refused this page.' },
  { kind: 'engine-did-not-answer' },
  { kind: 'emulator-did-not-answer', message: '' },
  { kind: 'not-implemented' },
] as const;

it.each(sources.flatMap((source) => failures.map((failure) => ({ source, failure }))))(
  'isolates $failure.kind for $source.kind and shows operation and recovery',
  async ({ source, failure }) => {
    request.mockRejectedValueOnce(new RequestError({ ...failure, operation: source.operation }));
    open(seed(source, source.value));
    const field = select(source.label);
    show(field);
    const messages = {
      'access-denied': `Access denied. ${source.operation} was refused: No permission here.`,
      other: `${source.operation} failed. InvalidRequest: The service refused this page.`,
      'engine-did-not-answer': `${source.operation} failed. The EmuForge engine is not answering. Check the engine connection.`,
      'emulator-did-not-answer': `${source.operation} failed. The emulator is not answering. Check the emulator connection.`,
      'not-implemented': `Not implemented by the emulator. ${source.operation} is unavailable.`,
    };
    expect(await screen.findByText(messages[failure.kind])).toBeInTheDocument();
    expect(field.findTrigger().getElement()).toHaveTextContent(source.value);
    expect(field.findTrigger().getElement()).not.toHaveTextContent("Not in the emulator's list");
    expect(screen.getByRole('textbox', { name: 'Owner contact' })).toHaveValue('Keep me');
    if (failure.kind === 'not-implemented') expect(field.findErrorRecoveryButton()).toBeNull();
    else expect(field.findErrorRecoveryButton()?.getElement()).toHaveTextContent('Retry');
  },
);

it.each(sources)('retries a refused $kind read in place after recovery', async (source) => {
  request
    .mockRejectedValueOnce(new RequestError({ kind: 'engine-did-not-answer', operation: source.operation }))
    .mockResolvedValueOnce(response(source.operation, [source.value]));
  open(seed(source));
  const field = select(source.label);
  show(field);
  const retry = await waitFor(() => {
    const button = field.findErrorRecoveryButton();
    if (button === null) throw new Error('Waiting for Retry');
    return button;
  });
  fireEvent.click(retry.getElement());
  await option(field, source.value);
  expect(request.mock.calls.map(([operation, input]) => [operation, input])).toEqual([
    [source.operation, source.first],
    [source.operation, source.first],
  ]);
});

it.each(
  sources.flatMap((source) =>
    (['listed', 'absent', 'unresolved'] as const).map((membership) => ({ source, membership })),
  ),
)(
  'distinguishes a later start for $source.kind when $membership and preserves its value',
  async ({ source, membership }) => {
    const first = `${source.value}-first`;
    request.mockResolvedValueOnce(response(source.operation, [first], 'cursor'));
    if (membership === 'unresolved') {
      request.mockRejectedValueOnce(new RequestError({ kind: 'engine-did-not-answer', operation: source.operation }));
    } else {
      request.mockResolvedValueOnce(response(source.operation, membership === 'listed' ? [source.value] : []));
    }
    const { submit, saved } = open(seed(source, source.value));
    const field = select(source.label);
    const trigger = field.findTrigger().getElement();
    show(field);
    await option(field, first);
    expect(trigger).toHaveTextContent('Availability not yet confirmed.');
    loadMore(field);
    if (membership === 'listed') {
      await option(field, source.value);
      expect(trigger).toHaveTextContent(source.descriptors[0]);
      choose(field, source.value);
    } else if (membership === 'absent') {
      await waitFor(() => expect(trigger).toHaveTextContent("Not in the emulator's list"));
    } else {
      await screen.findByText(/The EmuForge engine is not answering/);
      expect(trigger).toHaveTextContent('Availability not yet confirmed.');
    }
    submit();
    const picked = {
      mergedApiExecutionRoleArn: { mergedApiExecutionRoleArn: source.value },
      cloudWatchLogsRoleArn: { logConfig: { cloudWatchLogsRoleArn: source.value } },
      authorizerUri: { lambdaAuthorizerConfig: { authorizerUri: source.value } },
      userPoolId: { userPoolConfig: { userPoolId: source.value, awsRegion: STORED_REGION } },
    };
    expect(saved.mock.lastCall?.[0]).toMatchObject(picked[source.field]);
  },
);

it.each(['create', 'edit'] as const)(
  'uses listed pool regions and correct primary and additional pool and Lambda inputs on %s',
  async (mode) => {
    const nextPool = 'us-east-2_second';
    request.mockImplementation(async (operation) =>
      response(operation, operation === 'ListFunctions' ? [FUNCTION] : [POOL, nextPool]),
    );
    const { submit, saved } = open(mode === 'edit' ? { name: 'Catalog', authenticationType: 'API_KEY' } : undefined);
    if (mode === 'create')
      fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Catalog' } });
    const primary = select('Primary authentication mode');
    show(primary);
    choose(primary, 'AMAZON_COGNITO_USER_POOLS');
    const pool = select('User pool');
    show(pool);
    await option(pool, POOL);
    choose(pool, POOL);
    show(select('Default action'));
    choose(select('Default action'), 'ALLOW');
    fireEvent.change(screen.getByRole('textbox', { name: 'App client ID regex' }), { target: { value: '^primary$' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add provider' }));
    const secondary = select('Authentication mode', row(1));
    show(secondary);
    choose(secondary, 'AMAZON_COGNITO_USER_POOLS');
    const additionalPool = select('User pool', row(1));
    show(additionalPool);
    await option(additionalPool, nextPool);
    choose(additionalPool, nextPool);
    submit();
    expect(saved.mock.lastCall?.[0]).toEqual({
      ...(mode === 'edit' ? { apiId: 'api' } : {}),
      name: 'Catalog',
      authenticationType: 'AMAZON_COGNITO_USER_POOLS',
      userPoolConfig: {
        userPoolId: POOL,
        awsRegion: 'eu-west-1',
        defaultAction: 'ALLOW',
        appIdClientRegex: '^primary$',
      },
      additionalAuthenticationProviders: [
        {
          authenticationType: 'AMAZON_COGNITO_USER_POOLS',
          userPoolConfig: { userPoolId: nextPool, awsRegion: 'us-east-2' },
        },
      ],
    });
    for (const [selector, scope] of [
      [primary, document.body],
      [secondary, row(1)],
    ] as const) {
      show(selector);
      choose(selector, 'AWS_LAMBDA');
      const lambda = select('Lambda authorizer', scope);
      show(lambda);
      await option(lambda, FUNCTION);
      choose(lambda, FUNCTION);
      fireEvent.change(within(scope).getByRole('textbox', { name: 'Authorizer result TTL' }), {
        target: { value: '0' },
      });
      fireEvent.change(within(scope).getByRole('textbox', { name: 'Identity validation expression' }), {
        target: { value: '^token$' },
      });
    }
    const lambdaAuthorizerConfig = {
      authorizerUri: FUNCTION,
      authorizerResultTtlInSeconds: 0,
      identityValidationExpression: '^token$',
    };
    submit();
    expect(saved.mock.lastCall?.[0]).toEqual({
      ...(mode === 'edit' ? { apiId: 'api' } : {}),
      name: 'Catalog',
      authenticationType: 'AWS_LAMBDA',
      lambdaAuthorizerConfig,
      additionalAuthenticationProviders: [{ authenticationType: 'AWS_LAMBDA', lambdaAuthorizerConfig }],
    });
  },
);

it('restores the starting pool and stored region after a mode change', async () => {
  const source = sources[3];
  const replacement = 'eu-west-2_new';
  request.mockResolvedValue(response(source.operation, [replacement]));
  const { saved, submit } = open(seed(source, POOL));
  const primary = select('Primary authentication mode');
  const pool = select('User pool');
  show(pool);
  await option(pool, replacement);
  choose(pool, replacement);
  submit();
  expect(saved.mock.lastCall?.[0]).toMatchObject({
    userPoolConfig: { userPoolId: replacement, awsRegion: 'eu-west-2' },
  });
  show(primary);
  choose(primary, 'API_KEY');
  show(primary);
  choose(primary, 'AMAZON_COGNITO_USER_POOLS');
  expect(select('User pool').findTrigger().getElement()).toHaveTextContent(POOL);
  submit();
  expect(saved.mock.lastCall?.[0]).toMatchObject({ userPoolConfig: { userPoolId: POOL, awsRegion: STORED_REGION } });
});

it('ignores a late choice page after its row is removed and another row changes mode', async () => {
  const late = deferred();
  request.mockReturnValueOnce(late.promise).mockResolvedValueOnce(response('ListFunctions', [FUNCTION]));
  open({
    name: 'Catalog',
    authenticationType: 'API_KEY',
    additionalAuthenticationProviders: [
      {
        authenticationType: 'AMAZON_COGNITO_USER_POOLS',
        userPoolConfig: { userPoolId: POOL, awsRegion: STORED_REGION },
      },
      {
        authenticationType: 'AMAZON_COGNITO_USER_POOLS',
        userPoolConfig: { userPoolId: 'us-east-1_other', awsRegion: 'us-east-1' },
      },
    ],
  });
  show(select('User pool', row(1)));
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: 'Remove provider 1' }));
  const mode = select('Authentication mode', row(1));
  show(mode);
  choose(mode, 'AWS_LAMBDA');
  const lambda = select('Lambda authorizer', row(1));
  show(lambda);
  await option(lambda, FUNCTION);
  await act(async () => {
    late.resolve(response('ListUserPools', [POOL]));
  });
  expect(request.mock.calls[0]?.[2].aborted).toBe(true);
  expect(lambda.findDropdown().findOptionByValue(FUNCTION)).not.toBeNull();
  expect(lambda.findDropdown().findOptionByValue(POOL)).toBeNull();
  expect(lambda.findTrigger().getElement()).toHaveTextContent('Choose lambda authorizer');
});
