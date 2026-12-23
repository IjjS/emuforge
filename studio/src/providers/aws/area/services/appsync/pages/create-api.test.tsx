import {
  AppSyncClient,
  CreateGraphqlApiCommand,
  GetGraphqlApiCommand,
  ListGraphqlApisCommand,
  ListTagsForResourceCommand,
} from '@aws-sdk/client-appsync';
import { CognitoIdentityProviderClient, type ListUserPoolsCommand } from '@aws-sdk/client-cognito-identity-provider';
import { IAMClient, type ListRolesCommand } from '@aws-sdk/client-iam';
import { LambdaClient, type ListFunctionsCommand } from '@aws-sdk/client-lambda';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { preloadArea } from '../../../../../../test/area-preload';
import { advance, connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { CREATE_API_PATH, CREATE_API_TITLE, GRAPHQL_APIS_PATH, graphqlApiPath } from '../paths';

await preloadArea(() => import('../../../index'));

const EMPTY = { $metadata: {} };
const CREATED_ID = 'new / API';
const ARN = 'arn:aws:appsync:us-east-1:000000000000:apis/new';
const ROLE = 'arn:aws:iam::000000000000:role/appsync';
const FUNCTION = 'arn:aws:lambda:us-east-1:000000000000:function:authorizer';
const POOL = 'us-east-2_pool';
const DISCARD = 'Discard what you entered?';
const NAME = 'Catalog';

type Command = CreateGraphqlApiCommand | GetGraphqlApiCommand | ListGraphqlApisCommand | ListTagsForResourceCommand;
const create = vi.fn<(input: CreateGraphqlApiCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const get = vi.fn<(input: GetGraphqlApiCommand['input']) => Promise<unknown>>();
const list = vi.fn<() => Promise<unknown>>();
const tags = vi.fn<() => Promise<unknown>>();
let engine: FakeEngine;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  create.mockReset().mockResolvedValue({ ...EMPTY, graphqlApi: { apiId: CREATED_ID, name: 'Write response name' } });
  get.mockReset().mockResolvedValue(graphqlApi());
  list.mockReset().mockResolvedValue({ ...EMPTY, graphqlApis: [] });
  tags.mockReset().mockResolvedValue({ ...EMPTY, tags: { stage: 'before refresh' } });
  vi.spyOn(
    AppSyncClient.prototype as { send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown> },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof CreateGraphqlApiCommand) return create(command.input, abortSignal);
    if (command instanceof GetGraphqlApiCommand) return get(command.input);
    if (command instanceof ListGraphqlApisCommand) return list();
    if (command instanceof ListTagsForResourceCommand) return tags();
    throw new Error('Unexpected AppSync command');
  });
  vi.spyOn(IAMClient.prototype as { send: (command: ListRolesCommand) => Promise<unknown> }, 'send').mockResolvedValue({
    ...EMPTY,
    Roles: [{ Arn: ROLE, RoleName: 'AppSync' }],
  });
  vi.spyOn(
    LambdaClient.prototype as { send: (command: ListFunctionsCommand) => Promise<unknown> },
    'send',
  ).mockResolvedValue({
    ...EMPTY,
    Functions: [{ FunctionName: 'Authorizer', FunctionArn: FUNCTION }],
  });
  vi.spyOn(
    CognitoIdentityProviderClient.prototype as { send: (command: ListUserPoolsCommand) => Promise<unknown> },
    'send',
  ).mockResolvedValue({
    ...EMPTY,
    UserPools: [{ Id: POOL, Name: 'Customers' }],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function graphqlApi(name = NAME) {
  return { ...EMPTY, graphqlApi: { apiId: CREATED_ID, name, arn: ARN } };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const field = (name: string, scope = document.body) => within(scope).getByRole('textbox', { name });
const button = (name: string, scope = document.body) => within(scope).getByRole('button', { name });
const press = (name: string, scope?: HTMLElement) => fireEvent.click(button(name, scope));
const enter = (name: string, value: string, scope?: HTMLElement) =>
  fireEvent.change(field(name, scope), { target: { value } });

function dropdown(label: string, scope = document.body) {
  const formField = createWrapper(scope)
    .findAllFormFields()
    .find((control) => control.findLabel()?.getElement().textContent === label);
  return present(createWrapper(present(formField, label).getElement()).findSelect(), label);
}

function pick(label: string, value: string, scope?: HTMLElement) {
  const control = dropdown(label, scope);
  act(() => control.openDropdown());
  act(() => control.selectOptionByValue(value));
}

async function pickHeld(label: string, value: string, scope?: HTMLElement) {
  const control = dropdown(label, scope);
  act(() => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  act(() => control.selectOptionByValue(value));
}

function provider(index: number) {
  return present(
    createWrapper()
      .findAllContainers()
      .find((container) => container.findHeader()?.getElement().textContent?.startsWith(`Provider ${index}`))
      ?.getElement(),
    `provider ${index}`,
  );
}

async function openCreate() {
  const app = renderApp(CREATE_API_PATH);
  await screen.findByRole('textbox', { name: 'Name' });
  return app;
}

async function expectCreated() {
  expect(await screen.findByRole('list', { name: 'Notifications' })).toHaveTextContent('GraphQL API Catalog created.');
}

function expectCreateFrame() {
  expect(screen.getByRole('heading', { name: CREATE_API_TITLE, level: 1 })).toBeInTheDocument();
  expect(document.title).toBe(`${CREATE_API_TITLE} | EmuForge Studio`);
  const crumbs = createWrapper().findBreadcrumbGroup()?.findBreadcrumbLinks();
  expect(crumbs?.map((control) => control.getElement().textContent)).toEqual([
    'EmuForge',
    'AWS',
    'AppSync',
    'GraphQL APIs',
    CREATE_API_TITLE,
  ]);
  expect(crumbs?.[3]?.getElement()).toHaveAttribute('href', GRAPHQL_APIS_PATH);
  expect(createWrapper().findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute(
    'href',
    GRAPHQL_APIS_PATH,
  );
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  expect(screen.getByText('These GraphQL APIs are in your local emulator')).toBeInTheDocument();
  expect(get).not.toHaveBeenCalled();
}

it('opens the literal create route directly as a resource screen', async () => {
  await openCreate();
  expectCreateFrame();
  expect(list).not.toHaveBeenCalled();
});

it.each(['empty', 'populated'])('opens create from the %s list', async (kind) => {
  if (kind === 'populated') list.mockResolvedValueOnce({ ...EMPTY, graphqlApis: [{ apiId: 'old', name: NAME }] });
  renderApp(GRAPHQL_APIS_PATH);
  await (kind === 'empty' ? screen.findByText('No GraphQL APIs') : screen.findByRole('link', { name: NAME }));
  const link = screen.getByRole('link', { name: CREATE_API_TITLE });
  expect(link).toHaveAttribute('href', CREATE_API_PATH);
  fireEvent.click(link);
  await screen.findByRole('textbox', { name: 'Name' });
  expectCreateFrame();
});

it.each(['pristine', 'reverted'])('returns to the list on %s Cancel', async (kind) => {
  await openCreate();
  if (kind === 'reverted') {
    enter('Name', NAME);
    enter('Name', '');
  }
  press('Cancel');
  expect(await screen.findByText('No GraphQL APIs')).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: DISCARD })).not.toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it.each([
  ['field', 'Keep editing'],
  ['choice', 'Esc'],
  ['row', 'Close'],
] as const)('opens discard for a changed %s and restores focus after %s', async (kind, answer) => {
  await openCreate();
  switch (kind) {
    case 'field':
      enter('Name', NAME);
      break;
    case 'choice':
      pick('API type', 'MERGED');
      break;
    case 'row':
      press('Add tag');
      enter('Key', 'stage');
      break;
  }
  const cancel = button('Cancel');
  cancel.focus();
  fireEvent.click(cancel);
  const dialog = await screen.findByRole('dialog', { name: DISCARD });
  if (answer === 'Esc') {
    fireEvent.keyDown(button('Keep editing', dialog), { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else {
    press(answer, dialog);
  }
  await waitFor(() => expect(screen.queryByRole('dialog', { name: DISCARD })).not.toBeInTheDocument());
  await waitFor(() => expect(cancel).toHaveFocus());
  if (kind === 'field') expect(field('Name')).toHaveValue(NAME);
  if (kind === 'choice') expect(dropdown('API type').findTrigger().getElement()).toHaveTextContent('MERGED');
  if (kind === 'row') expect(field('Key')).toHaveValue('stage');
  expect(create).not.toHaveBeenCalled();
});

it('discards without creating', async () => {
  await openCreate();
  enter('Name', NAME);
  press('Cancel');
  press('Discard', await screen.findByRole('dialog', { name: DISCARD }));
  expect(await screen.findByText('No GraphQL APIs')).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it('focuses the first invalid field and sends nothing', async () => {
  await openCreate();
  press(CREATE_API_TITLE);
  expect(screen.getByText('Enter name.')).toBeInTheDocument();
  expect(field('Name')).toHaveFocus();
  expect(create).not.toHaveBeenCalled();
});

it('sends only the name and API_KEY by default and opens fresh detail by returned ID despite a duplicate name', async () => {
  list.mockResolvedValueOnce({ ...EMPTY, graphqlApis: [{ apiId: 'already-stored', name: NAME }] });
  const { router } = renderApp(GRAPHQL_APIS_PATH);
  await screen.findByRole('link', { name: NAME });
  fireEvent.click(screen.getByRole('link', { name: CREATE_API_TITLE }));
  enter('Name', NAME);
  press(CREATE_API_TITLE);
  expect(await screen.findByText('before refresh')).toBeInTheDocument();
  expect(create.mock.calls.map(([input]) => input)).toStrictEqual([{ name: NAME, authenticationType: 'API_KEY' }]);
  expect(get.mock.calls).toEqual([[{ apiId: CREATED_ID }]]);
  expect(list).toHaveBeenCalledOnce();
  expect(router.state.location.pathname).toBe(graphqlApiPath(CREATED_ID));
  expect(screen.getByRole('list', { name: 'Notifications' })).toHaveTextContent('GraphQL API Catalog created.');
  expect(screen.queryByText('Write response name')).not.toBeInTheDocument();
});

it.each([
  ['AWS_IAM', {}],
  ['OPENID_CONNECT', { openIDConnectConfig: { issuer: 'https://example.test', iatTTL: 0 } }],
  [
    'AMAZON_COGNITO_USER_POOLS',
    { userPoolConfig: { userPoolId: POOL, awsRegion: 'us-east-2', defaultAction: 'DENY' } },
  ],
  ['AWS_LAMBDA', { lambdaAuthorizerConfig: { authorizerUri: FUNCTION, authorizerResultTtlInSeconds: 0 } }],
] as const)('sends the exact create input for %s', async (authenticationType, config) => {
  await openCreate();
  enter('Name', NAME);
  pick('Primary authentication mode', 'OPENID_CONNECT');
  enter('Issuer', 'inactive');
  pick('Primary authentication mode', authenticationType === 'OPENID_CONNECT' ? 'AWS_IAM' : authenticationType);
  if (authenticationType === 'AMAZON_COGNITO_USER_POOLS') {
    await pickHeld('User pool', POOL);
    pick('Default action', 'DENY');
  }
  if (authenticationType === 'AWS_LAMBDA') {
    await pickHeld('Lambda authorizer', FUNCTION);
    enter('Authorizer result TTL', '0');
  }
  if (authenticationType === 'OPENID_CONNECT') {
    pick('Primary authentication mode', 'OPENID_CONNECT');
    enter('Issuer', 'https://example.test');
    enter('Issued-at TTL', '0');
  }
  press(CREATE_API_TITLE);
  await expectCreated();
  expect(create.mock.calls.map(([input]) => input)).toStrictEqual([{ name: NAME, authenticationType, ...config }]);
});

it('creates a private merged API with its optional groups, ordered providers, held choices and tags', async () => {
  await openCreate();
  enter('Name', NAME);
  enter('Owner contact', 'owner@example.test');
  pick('API type', 'MERGED');
  pick('Visibility', 'PRIVATE');
  pick('Primary authentication mode', 'AWS_IAM');
  press('Add provider');
  press('Add provider');
  pick('Authentication mode', 'AWS_LAMBDA', provider(1));
  await pickHeld('Lambda authorizer', FUNCTION, provider(1));
  pick('Authentication mode', 'AMAZON_COGNITO_USER_POOLS', provider(2));
  await pickHeld('User pool', POOL, provider(2));
  await pickHeld('Merged API execution role', ROLE);
  pick('X-Ray tracing', 'false');
  pick('Introspection', 'DISABLED');
  enter('Query depth limit', '7');
  enter('Resolver count limit', '0');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Configure logging' }));
  pick('Field log level', 'INFO');
  await pickHeld('CloudWatch Logs role', ROLE);
  pick('Exclude verbose content', 'false');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Configure enhanced metrics' }));
  pick('Resolver metrics', 'PER_RESOLVER_METRICS');
  pick('Data source metrics', 'FULL_REQUEST_DATA_SOURCE_METRICS');
  pick('Operation metrics', 'ENABLED');
  press('Add tag');
  enter('Key', 'stage');
  enter('Value - optional', 'test');
  press(CREATE_API_TITLE);
  await expectCreated();
  expect(create.mock.calls.map(([input]) => input)).toStrictEqual([
    {
      name: NAME,
      ownerContact: 'owner@example.test',
      apiType: 'MERGED',
      visibility: 'PRIVATE',
      authenticationType: 'AWS_IAM',
      additionalAuthenticationProviders: [
        { authenticationType: 'AWS_LAMBDA', lambdaAuthorizerConfig: { authorizerUri: FUNCTION } },
        {
          authenticationType: 'AMAZON_COGNITO_USER_POOLS',
          userPoolConfig: { userPoolId: POOL, awsRegion: 'us-east-2' },
        },
      ],
      mergedApiExecutionRoleArn: ROLE,
      xrayEnabled: false,
      introspectionConfig: 'DISABLED',
      queryDepthLimit: 7,
      resolverCountLimit: 0,
      logConfig: { fieldLogLevel: 'INFO', cloudWatchLogsRoleArn: ROLE, excludeVerboseContent: false },
      enhancedMetricsConfig: {
        resolverLevelMetricsBehavior: 'PER_RESOLVER_METRICS',
        dataSourceLevelMetricsBehavior: 'FULL_REQUEST_DATA_SOURCE_METRICS',
        operationLevelMetricsConfig: 'ENABLED',
      },
      tags: { stage: 'test' },
    },
  ]);
});

it('returns to a fresh list when acceptance contains no ID', async () => {
  create.mockResolvedValueOnce(EMPTY);
  const { router } = renderApp(GRAPHQL_APIS_PATH);
  await screen.findByText('No GraphQL APIs');
  fireEvent.click(screen.getByRole('link', { name: CREATE_API_TITLE }));
  enter('Name', NAME);
  list.mockResolvedValueOnce({ ...EMPTY, graphqlApis: [{ apiId: CREATED_ID, name: 'Fresh list' }] });
  press(CREATE_API_TITLE);
  await expectCreated();
  expect(await screen.findByRole('link', { name: 'Fresh list' })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(GRAPHQL_APIS_PATH);
  expect(list).toHaveBeenCalledTimes(2);
  expect(get).not.toHaveBeenCalled();
});

it('keeps creation success when the destination read fails', async () => {
  get.mockRejectedValueOnce(new Error('Destination failed'));
  await openCreate();
  enter('Name', NAME);
  press(CREATE_API_TITLE);
  expect(await screen.findByText('GetGraphqlApi failed.')).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Notifications' })).toHaveTextContent('GraphQL API Catalog created.');
});

it('keeps creation success through tag and API refresh answers in reverse order', async () => {
  const nextApi = hold();
  const nextTags = hold();
  get.mockResolvedValueOnce(graphqlApi()).mockReturnValueOnce(nextApi.promise);
  tags.mockResolvedValueOnce({ ...EMPTY, tags: { stage: 'before refresh' } }).mockReturnValueOnce(nextTags.promise);
  await openCreate();
  enter('Name', NAME);
  press(CREATE_API_TITLE);
  await screen.findByText('before refresh');
  press('Refresh');
  await waitFor(() => expect(tags).toHaveBeenCalledTimes(2));
  await act(() => nextTags.resolve({ ...EMPTY, tags: { stage: 'after refresh' } }));
  expect(screen.getByRole('list', { name: 'Notifications' })).toHaveTextContent('GraphQL API Catalog created.');
  await act(() => nextApi.resolve(graphqlApi('Updated externally')));
  expect(await screen.findByText('after refresh')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Updated externally', level: 1 })).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Notifications' })).toHaveTextContent('GraphQL API Catalog created.');
});

it('keeps submit focused and prevents repeated create while pending', async () => {
  const pending = hold();
  create.mockReturnValueOnce(pending.promise);
  await openCreate();
  enter('Name', NAME);
  const submit = button(CREATE_API_TITLE);
  submit.focus();
  fireEvent.click(submit);
  fireEvent.click(submit);
  await waitFor(() => expect(submit).toHaveAttribute('aria-disabled', 'true'));
  fireEvent.click(submit);
  expect(submit).toHaveFocus();
  expect(create).toHaveBeenCalledOnce();
  await act(() => pending.resolve(EMPTY));
  await expectCreated();
});

it('keeps Name focused and sends one create when Enter is repeated during submission', async () => {
  const user = userEvent.setup();
  const pending = hold();
  create.mockReturnValueOnce(pending.promise);
  await openCreate();
  const name = field('Name');
  await user.type(name, NAME);
  expect(name).toHaveFocus();

  await user.keyboard('{Enter}');
  await waitFor(() => expect(name).toHaveAttribute('readonly'));
  expect(name).toBeEnabled();
  expect(name).toHaveFocus();
  await user.keyboard('{Enter}{Enter}');
  expect(name).toHaveFocus();
  expect(create).toHaveBeenCalledOnce();

  await act(() => pending.resolve(EMPTY));
  await expectCreated();
});

it('resets on a target change and ignores the old completion', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  engine.healthAnswers = [connectedTo('local'), connectedTo('second')];
  const pending = hold();
  create.mockReturnValueOnce(pending.promise);
  const { router } = renderApp(CREATE_API_PATH);
  await advance();
  enter('Name', NAME);
  press(CREATE_API_TITLE);
  await advance();
  expect(create).toHaveBeenCalledOnce();
  await advance(5_000);
  expect(field('Name')).toHaveValue('');
  expect(create.mock.calls[0]?.[1].aborted).toBe(true);
  await act(() => pending.resolve(graphqlApi()));
  expect(router.state.location.pathname).toBe(CREATE_API_PATH);
  expect(screen.queryByRole('list', { name: 'Notifications' })?.textContent ?? '').not.toContain(
    'GraphQL API Catalog created.',
  );
  expect(get).not.toHaveBeenCalled();
});

const failures = [
  [{ kind: 'other', code: 'BadRequestException', message: 'Name refused' }, 'CreateGraphqlApi failed.', /Name refused/],
  [{ kind: 'access-denied', message: 'Policy refused the create' }, 'Access denied', /Policy refused the create/],
  [
    { kind: 'engine-did-not-answer' },
    'The EmuForge engine is not answering. Check the engine connection.',
    /CreateGraphqlApi/,
  ],
  [
    { kind: 'emulator-did-not-answer', message: 'No route' },
    'The emulator is not answering. Check the emulator connection.',
    /CreateGraphqlApi/,
  ],
  [{ kind: 'not-implemented' }, 'Not implemented by the emulator', /CreateGraphqlApi/],
] as const;

it.each(failures)('retains the form on create failure %#', async (failure, header, detail) => {
  create.mockRejectedValueOnce(
    new RequestError({ ...failure, operation: 'CreateGraphqlApi' } satisfies RequestFailure),
  );
  const { router } = await openCreate();
  enter('Name', NAME);
  enter('Owner contact', 'owner');
  pick('Visibility', 'PRIVATE');
  press('Add tag');
  enter('Key', 'key');
  press(CREATE_API_TITLE);
  const alert = within(await screen.findByRole('alert'));
  expect(alert.getByText(header)).toBeInTheDocument();
  expect(alert.getByText(detail)).toBeInTheDocument();
  expect(field('Name')).toHaveValue(NAME);
  expect(field('Owner contact')).toHaveValue('owner');
  expect(field('Key')).toHaveValue('key');
  expect(dropdown('Visibility').findTrigger().getElement()).toHaveTextContent('PRIVATE');
  expect(router.state.location.pathname).toBe(CREATE_API_PATH);
  expect(screen.queryByRole('list', { name: 'Notifications' })?.textContent ?? '').not.toContain(
    'GraphQL API Catalog created.',
  );
  expect(get).not.toHaveBeenCalled();
  if (failure.kind === 'not-implemented') expect(button(CREATE_API_TITLE)).toBeDisabled();
  else expect(button(CREATE_API_TITLE)).toBeEnabled();
});

it('sends corrected values on resubmit', async () => {
  create.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'CreateGraphqlApi',
      code: 'BadRequestException',
      message: 'Bad name',
    }),
  );
  await openCreate();
  enter('Name', 'Wrong');
  press(CREATE_API_TITLE);
  await screen.findByRole('alert');
  enter('Name', NAME);
  press(CREATE_API_TITLE);
  await expectCreated();
  expect(create.mock.calls.map(([input]) => input)).toStrictEqual([
    { name: 'Wrong', authenticationType: 'API_KEY' },
    { name: NAME, authenticationType: 'API_KEY' },
  ]);
});
