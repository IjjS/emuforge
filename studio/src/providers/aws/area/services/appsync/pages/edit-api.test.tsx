import {
  AppSyncClient,
  GetGraphqlApiCommand,
  ListGraphqlApisCommand,
  ListTagsForResourceCommand,
  UpdateGraphqlApiCommand,
  type GraphqlApi,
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
import { EDIT_API_TITLE, GRAPHQL_APIS_PATH, editApiPath, graphqlApiPath } from '../paths';

await preloadArea(() => import('../../../index'));

const EMPTY = { $metadata: {} };
const ID = 'graph';
const ARN = 'arn:aws:appsync:us-east-1:000000000000:apis/graph';
const ROLE = 'arn:aws:iam::000000000000:role/previous';
const NEW_ROLE = 'arn:aws:iam::000000000000:role/replacement';
const FUNCTION = 'arn:aws:lambda:us-east-1:000000000000:function:authorizer';
const POOL = 'us-east-2_replacement';
const NAME = 'Catalog';
const SAVE = 'Save changes';
const SUCCESS = 'GraphQL API graph updated.';
const EDIT = editApiPath(ID);
const DETAIL = graphqlApiPath(ID);
const BASE: GraphqlApi = {
  apiId: ID,
  name: NAME,
  arn: ARN,
  apiType: 'GRAPHQL',
  visibility: 'GLOBAL',
  authenticationType: 'API_KEY',
};

const RETAINED = {
  authenticationType: 'AMAZON_COGNITO_USER_POOLS',
  ownerContact: '',
  userPoolConfig: {
    userPoolId: 'us-east-1_original',
    awsRegion: 'eu-west-1',
    defaultAction: 'DENY',
    appIdClientRegex: '',
  },
  additionalAuthenticationProviders: [
    {
      authenticationType: 'OPENID_CONNECT',
      openIDConnectConfig: { issuer: 'https://issuer.test', clientId: '', iatTTL: 0 },
    },
    {},
  ],
  mergedApiExecutionRoleArn: ROLE,
  xrayEnabled: false,
  introspectionConfig: 'ENABLED',
  queryDepthLimit: 0,
  resolverCountLimit: 0,
  logConfig: { fieldLogLevel: 'DEBUG', cloudWatchLogsRoleArn: ROLE, excludeVerboseContent: false },
  enhancedMetricsConfig: {
    resolverLevelMetricsBehavior: 'PER_RESOLVER_METRICS',
    dataSourceLevelMetricsBehavior: 'FULL_REQUEST_DATA_SOURCE_METRICS',
    operationLevelMetricsConfig: 'DISABLED',
  },
} satisfies Partial<GraphqlApi>;

type Command = UpdateGraphqlApiCommand | GetGraphqlApiCommand | ListGraphqlApisCommand | ListTagsForResourceCommand;
const update = vi.fn<(input: UpdateGraphqlApiCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const get = vi.fn<(input: GetGraphqlApiCommand['input'], signal: AbortSignal) => Promise<unknown>>();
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
  get.mockReset().mockResolvedValue(detail());
  update.mockReset().mockResolvedValue({ ...EMPTY, graphqlApi: { apiId: 'wrong', name: 'Write response name' } });
  tags.mockReset().mockResolvedValue({ ...EMPTY, tags: { stage: 'before refresh' } });
  list.mockReset().mockResolvedValue({ ...EMPTY, graphqlApis: [] });
  vi.spyOn(
    AppSyncClient.prototype as { send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown> },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof UpdateGraphqlApiCommand) return update(command.input, abortSignal);
    if (command instanceof GetGraphqlApiCommand) return get(command.input, abortSignal);
    if (command instanceof ListGraphqlApisCommand) return list();
    if (command instanceof ListTagsForResourceCommand) return tags();
    throw new Error('Unexpected AppSync command');
  });
  vi.spyOn(IAMClient.prototype as { send: (command: ListRolesCommand) => Promise<unknown> }, 'send').mockResolvedValue({
    ...EMPTY,
    Roles: [{ RoleName: 'Replacement', Arn: NEW_ROLE }],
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
    UserPools: [{ Id: POOL, Name: 'Replacement pool' }],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function detail(graphqlApi = BASE) {
  return { ...EMPTY, graphqlApi };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const field = (name: string, scope = document.body) => within(scope).getByRole('textbox', { name });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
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

async function openEdit() {
  const app = renderApp(EDIT);
  await screen.findByRole('textbox', { name: 'Name' });
  return app;
}

async function expectUpdated() {
  const notifications = await screen.findByRole('list', { name: 'Notifications' });
  expect(notifications).toHaveTextContent(SUCCESS);
}

function expectNoUpdateResult() {
  expect(screen.queryByRole('list', { name: 'Notifications' })?.textContent ?? '').not.toContain(SUCCESS);
}

function expectEditFrame() {
  expect(screen.getByRole('heading', { level: 1, name: EDIT_API_TITLE })).toBeInTheDocument();
  expect(document.title).toBe(`${EDIT_API_TITLE} | EmuForge Studio`);
  const crumbs = createWrapper().findBreadcrumbGroup()?.findBreadcrumbLinks();
  expect(crumbs?.map((control) => control.getElement().textContent)).toEqual([
    'EmuForge',
    'AWS',
    'AppSync',
    'GraphQL APIs',
    ID,
    EDIT_API_TITLE,
  ]);
  expect(crumbs?.[3]?.getElement()).toHaveAttribute('href', GRAPHQL_APIS_PATH);
  expect(crumbs?.[4]?.getElement()).toHaveAttribute('href', DETAIL);
  expect(createWrapper().findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute(
    'href',
    GRAPHQL_APIS_PATH,
  );
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  expect(screen.getByText('These GraphQL APIs are in your local emulator')).toBeInTheDocument();
  expect(button('Copy API ID')).toBeInTheDocument();
  expect(screen.getByText('GRAPHQL')).toBeInTheDocument();
  expect(screen.getByText('GLOBAL')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'API type' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Visibility' })).not.toBeInTheDocument();
}

it('opens from loaded detail and starts from a fresh GetGraphqlApi', async () => {
  get.mockResolvedValueOnce(detail()).mockResolvedValueOnce(detail({ ...BASE, name: 'Changed externally' }));
  renderApp(DETAIL);
  const link = await screen.findByRole('link', { name: 'Edit' });
  expect(link).toHaveAttribute('href', EDIT);
  fireEvent.click(link);
  expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Changed externally');
  expect(get.mock.calls.map(([input]) => input)).toEqual([{ apiId: ID }, { apiId: ID }]);
  expectEditFrame();
});

it('opens the edit URL directly with its context', async () => {
  await openEdit();
  expect(get.mock.calls.map(([input]) => input)).toEqual([{ apiId: ID }]);
  expectEditFrame();
});

it('withholds Edit when detail is loading or failed, including after refreshing a loaded API', async () => {
  const pending = hold();
  get
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(detail())
    .mockRejectedValueOnce(new Error('Read refused'));
  renderApp(DETAIL);
  await screen.findByText('Loading GraphQL API');
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
  await waitFor(() => expect(get).toHaveBeenCalledOnce());
  press('Refresh');
  expect(await screen.findByRole('link', { name: 'Edit' })).toBeInTheDocument();
  press('Refresh');
  await screen.findByText('GetGraphqlApi failed.');
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
  await act(() => pending.resolve(detail({ ...BASE, name: 'Stale' })));
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
});

it('shows missing recovery and can refresh when the API becomes available', async () => {
  get.mockRejectedValueOnce({ name: 'NotFoundException', $fault: 'client', $metadata: { httpStatusCode: 404 } });
  renderApp(EDIT);
  const link = await screen.findByRole('link', { name: 'Back to GraphQL APIs' });
  expect(link).toHaveAttribute('href', GRAPHQL_APIS_PATH);
  expect(screen.getByText('was not found.', { exact: false })).toHaveTextContent('GraphQL API graph was not found.');
  expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();
  press('Refresh');
  expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue(NAME);
  expect(update).not.toHaveBeenCalled();
});

it('offers no Save during loading or a failed read and Retry loads external changes', async () => {
  const pending = hold();
  get.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(detail({ ...BASE, name: 'External rename' }));
  renderApp(EDIT);
  await screen.findByText('Loading GraphQL API');
  expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();
  await waitFor(() => expect(get).toHaveBeenCalledOnce());
  // A response without an API is an invalid read, even when the HTTP request succeeded.
  await act(() => pending.resolve(EMPTY));
  await screen.findByText('GetGraphqlApi failed.');
  expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();
  press('Retry');
  expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('External rename');
  expect(button(SAVE)).toBeDisabled();
  expect(update).not.toHaveBeenCalled();
});

it('cancels to detail without writing even after editing', async () => {
  const { router } = await openEdit();
  enter('Name', 'Unsaved');
  press('Cancel');
  await screen.findByText('before refresh');
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(update).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(2);
});

it('discards an obsolete load when the route ID changes', async () => {
  const original = hold();
  get
    .mockReturnValueOnce(original.promise)
    .mockResolvedValueOnce(detail({ ...BASE, apiId: 'other', name: 'Other API' }));
  const { router } = renderApp(EDIT);
  await waitFor(() => expect(get).toHaveBeenCalledOnce());
  await act(() => router.navigate(editApiPath('other')));
  expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Other API');
  expect(get.mock.calls[0]?.[1].aborted).toBe(true);
  await act(() => original.resolve(detail()));
  expect(field('Name')).toHaveValue('Other API');
  expect(get.mock.calls.map(([input]) => input)).toEqual([{ apiId: ID }, { apiId: 'other' }]);
});

it('discards an obsolete load when the target changes', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  engine.healthAnswers = [connectedTo('local'), connectedTo('second')];
  const original = hold();
  get.mockReturnValueOnce(original.promise).mockResolvedValueOnce(detail({ ...BASE, name: 'Second target API' }));
  renderApp(EDIT);
  await advance();
  expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();
  expect(get).toHaveBeenCalledOnce();
  await advance(5_000);
  expect(field('Name')).toHaveValue('Second target API');
  expect(get.mock.calls[0]?.[1].aborted).toBe(true);
  await act(() => original.resolve(detail()));
  expect(field('Name')).toHaveValue('Second target API');
});

it.each(['route ID', 'target'])('ignores a pending update when the %s changes', async (change) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  if (change === 'target') engine.healthAnswers = [connectedTo('local'), connectedTo('second')];
  const pending = hold();
  update.mockReturnValueOnce(pending.promise);
  get.mockResolvedValueOnce(detail()).mockResolvedValueOnce(detail({ ...BASE, name: 'New visit' }));
  const { router } = renderApp(EDIT);
  await advance();
  enter('Name', 'Pending rename');
  press(SAVE);
  await advance();
  expect(update).toHaveBeenCalledOnce();
  const path = change === 'route ID' ? editApiPath('other') : EDIT;
  if (change === 'route ID') {
    await act(() => router.navigate(path));
    await advance();
  } else {
    await advance(5_000);
  }
  expect(field('Name')).toHaveValue('New visit');
  expect(update.mock.calls[0]?.[1].aborted).toBe(true);
  await act(() => pending.resolve(EMPTY));
  expect(router.state.location.pathname).toBe(path);
  expectNoUpdateResult();
  expect(get).toHaveBeenCalledTimes(2);
});

const failures = [
  [{ kind: 'other', code: 'BadRequestException', message: 'Invalid request' }, 'BadRequestException'],
  [{ kind: 'access-denied', message: 'Policy refused the request' }, 'Access denied'],
  [{ kind: 'engine-did-not-answer' }, 'The EmuForge engine is not answering. Check the engine connection.'],
  [
    { kind: 'emulator-did-not-answer', message: 'No route' },
    'The emulator is not answering. Check the emulator connection.',
  ],
  [{ kind: 'not-implemented' }, 'Not implemented by the emulator'],
] as const;

it.each(failures)('shows edit read failure %# without Save', async (failure, message) => {
  get.mockRejectedValueOnce(new RequestError({ ...failure, operation: 'GetGraphqlApi' } satisfies RequestFailure));
  renderApp(EDIT);
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(screen.getByText(/GetGraphqlApi/)).toBeInTheDocument();
  if (failure.kind === 'access-denied') expect(screen.getByText(/Policy refused the request/)).toBeInTheDocument();
  if (failure.kind === 'other') {
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByText(failure.message, { exact: false })).toBeInTheDocument();
  }
  if (failure.kind === 'not-implemented') expect(button('Refresh')).toBeDisabled();
  else expect(button('Retry')).toBeEnabled();
  expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();
  expect(update).not.toHaveBeenCalled();
});

it('explains disabled Save on an unchanged or reverted draft', async () => {
  await openEdit();
  expect(button(SAVE)).toBeDisabled();
  expect(button(SAVE)).toHaveAccessibleDescription('No changes to save.');
  enter('Name', 'Other');
  expect(button(SAVE)).toBeEnabled();
  enter('Name', NAME);
  expect(button(SAVE)).toBeDisabled();
  expect(screen.getByText('No changes to save.')).toBeInTheDocument();
  expect(update).not.toHaveBeenCalled();
});

it('focuses the first invalid field after clearing a nonempty name', async () => {
  await openEdit();
  enter('Name', '');
  press(SAVE);
  expect(screen.getByText('Enter name.')).toBeInTheDocument();
  expect(field('Name')).toHaveFocus();
  expect(update).not.toHaveBeenCalled();
});

it.each(['GRAPHQL', 'MERGED'] as const)(
  'renames %s and resends the complete retained writable configuration by route ID',
  async (apiType) => {
    get.mockResolvedValueOnce(
      detail({
        ...BASE,
        ...RETAINED,
        apiId: 'stored-id',
        apiType,
        owner: '000000000000',
        dns: { GRAPHQL: 'local.test' },
        uris: { GRAPHQL: 'https://local.test' },
        tags: { ignored: 'yes' },
      }),
    );
    await openEdit();
    expect(field('Owner contact')).toHaveValue('');
    expect(field('App client ID regex')).toHaveValue('');
    expect(field('Query depth limit')).toHaveValue('0');
    enter('Name', 'Renamed');
    press(SAVE);
    await expectUpdated();
    expect(update.mock.calls.map(([input]) => input)).toStrictEqual([{ apiId: ID, name: 'Renamed', ...RETAINED }]);
  },
);

it('replaces modes, provider order and held choices while clearing optional settings', async () => {
  get.mockResolvedValueOnce(detail({ ...BASE, ...RETAINED, ownerContact: 'Remove me' }));
  await openEdit();

  pick('Primary authentication mode', 'API_KEY');
  pick('Primary authentication mode', 'AWS_IAM');
  pick('Primary authentication mode', 'OPENID_CONNECT');
  const [primaryIssuer, additionalIssuer] = screen.getAllByRole('textbox', { name: 'Issuer' });
  expect(additionalIssuer).toBe(field('Issuer', provider(1)));
  fireEvent.change(present(primaryIssuer, 'primary issuer'), { target: { value: 'inactive' } });
  pick('Primary authentication mode', 'AWS_LAMBDA');
  await pickHeld('Lambda authorizer', FUNCTION);
  pick('Primary authentication mode', 'AMAZON_COGNITO_USER_POOLS');
  expect(field('App client ID regex')).toHaveValue('');
  await pickHeld('User pool', POOL);
  pick('Default action', 'ALLOW');

  press('Remove provider 2');
  press('Add provider');
  pick('Authentication mode', 'AWS_LAMBDA', provider(2));
  await pickHeld('Lambda authorizer', FUNCTION, provider(2));
  enter('Authorizer result TTL', '0', provider(2));
  await pickHeld('Merged API execution role', NEW_ROLE);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Configure logging' }));
  enter('Owner contact', '');
  pick('Introspection', '');
  enter('Resolver count limit', '');

  press(SAVE);
  await expectUpdated();
  expect(update.mock.calls.map(([input]) => input)).toStrictEqual([
    {
      apiId: ID,
      name: NAME,
      authenticationType: 'AMAZON_COGNITO_USER_POOLS',
      userPoolConfig: { userPoolId: POOL, awsRegion: 'us-east-2', defaultAction: 'ALLOW', appIdClientRegex: '' },
      additionalAuthenticationProviders: [
        RETAINED.additionalAuthenticationProviders[0],
        {
          authenticationType: 'AWS_LAMBDA',
          lambdaAuthorizerConfig: { authorizerUri: FUNCTION, authorizerResultTtlInSeconds: 0 },
        },
      ],
      mergedApiExecutionRoleArn: NEW_ROLE,
      xrayEnabled: false,
      queryDepthLimit: 0,
      enhancedMetricsConfig: RETAINED.enhancedMetricsConfig,
    },
  ]);
});

it('retains Save focus and submits only once while pending', async () => {
  const pending = hold();
  update.mockReturnValueOnce(pending.promise);
  await openEdit();
  enter('Name', 'Renamed');
  const submit = button(SAVE);
  submit.focus();
  fireEvent.click(submit);
  fireEvent.click(submit);
  await waitFor(() => expect(submit).toHaveAttribute('aria-disabled', 'true'));
  fireEvent.click(submit);
  expect(submit).toHaveFocus();
  expect(update).toHaveBeenCalledOnce();
  await act(() => pending.resolve(EMPTY));
  await expectUpdated();
});

it('keeps Name focused and sends one update when Enter is repeated during submission', async () => {
  const user = userEvent.setup();
  const pending = hold();
  update.mockReturnValueOnce(pending.promise);
  await openEdit();
  const name = field('Name');
  await user.type(name, ' revised');
  expect(name).toHaveFocus();

  await user.keyboard('{Enter}');
  await waitFor(() => expect(name).toHaveAttribute('readonly'));
  expect(name).toBeEnabled();
  expect(name).toHaveFocus();
  await user.keyboard('{Enter}{Enter}');
  expect(name).toHaveFocus();
  expect(update).toHaveBeenCalledOnce();

  await act(() => pending.resolve(EMPTY));
  await expectUpdated();
});

it('updates by route ID and opens a fresh detail read with DNS', async () => {
  get.mockResolvedValueOnce(detail()).mockResolvedValueOnce(
    detail({
      ...BASE,
      name: 'Read response name',
      dns: { GRAPHQL: 'new-api.example.test' },
    }),
  );
  const { router } = await openEdit();
  enter('Name', 'Renamed');
  press(SAVE);
  expect(await screen.findByText('new-api.example.test')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Read response name', level: 1 })).toBeInTheDocument();
  expect(screen.queryByText('Write response name')).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(get.mock.calls.map(([input]) => input)).toEqual([{ apiId: ID }, { apiId: ID }]);
  await expectUpdated();
});

it('keeps the update flash when the destination read fails', async () => {
  get.mockResolvedValueOnce(detail()).mockRejectedValueOnce(new Error('Destination failed'));
  await openEdit();
  enter('Name', 'Renamed');
  press(SAVE);
  expect(await screen.findByText('GetGraphqlApi failed.')).toBeInTheDocument();
  await expectUpdated();
});

it('keeps the update result when tag and API refresh answers settle in reverse order', async () => {
  const nextApi = hold();
  const nextTags = hold();
  get.mockResolvedValueOnce(detail()).mockResolvedValueOnce(detail()).mockReturnValueOnce(nextApi.promise);
  tags.mockResolvedValueOnce({ ...EMPTY, tags: { stage: 'before refresh' } }).mockReturnValueOnce(nextTags.promise);
  await openEdit();
  enter('Name', 'Renamed');
  press(SAVE);
  await screen.findByText('before refresh');
  press('Refresh');
  await waitFor(() => expect(tags).toHaveBeenCalledTimes(2));
  await act(() => nextTags.resolve({ ...EMPTY, tags: { stage: 'after refresh' } }));
  await expectUpdated();
  await act(() => nextApi.resolve(detail({ ...BASE, name: 'Updated externally' })));
  expect(await screen.findByText('after refresh')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Updated externally', level: 1 })).toBeInTheDocument();
  await expectUpdated();
});

it('reads the list anew when returning after update', async () => {
  list.mockResolvedValueOnce({ ...EMPTY, graphqlApis: [BASE] }).mockResolvedValueOnce({
    ...EMPTY,
    graphqlApis: [{ ...BASE, name: 'Changed' }],
  });
  renderApp(GRAPHQL_APIS_PATH);
  fireEvent.click(await screen.findByRole('link', { name: NAME }));
  fireEvent.click(await screen.findByRole('link', { name: 'Edit' }));
  await screen.findByRole('textbox', { name: 'Name' });
  enter('Name', 'Changed');
  press(SAVE);
  await expectUpdated();
  const listCrumb = createWrapper().findBreadcrumbGroup()?.findBreadcrumbLinks()[3]?.getElement();
  fireEvent.click(present(listCrumb, 'GraphQL APIs crumb'));
  expect(await screen.findByRole('link', { name: 'Changed' })).toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(2);
});

it.each([
  ...failures,
  [{ kind: 'other', code: 'NotFoundException', message: 'API disappeared' }, /NotFoundException/],
] as const)('retains edits and ID on update failure %#', async (failure, message) => {
  update.mockRejectedValueOnce(
    new RequestError({ ...failure, operation: 'UpdateGraphqlApi' } satisfies RequestFailure),
  );
  const { router } = await openEdit();
  enter('Name', 'Unsaved');
  enter('Owner contact', 'Keep this');
  press(SAVE);
  const alert = within(await screen.findByRole('alert'));
  expect(alert.getByText(message, { exact: typeof message === 'string' })).toBeInTheDocument();
  expect(alert.getByText(/UpdateGraphqlApi/)).toBeInTheDocument();
  if (failure.kind === 'access-denied' || failure.kind === 'other') {
    expect(alert.getByText(failure.message, { exact: false })).toBeInTheDocument();
  }
  expect(field('Name')).toHaveValue('Unsaved');
  expect(field('Owner contact')).toHaveValue('Keep this');
  expect(router.state.location.pathname).toBe(EDIT);
  expectNoUpdateResult();
  expect(get).toHaveBeenCalledOnce();
  if (failure.kind === 'not-implemented') expect(button(SAVE)).toBeDisabled();
  else expect(button(SAVE)).toBeEnabled();
});

it('resubmits corrected inputs with the original retained settings', async () => {
  get.mockResolvedValueOnce(detail({ ...BASE, ...RETAINED }));
  update.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'UpdateGraphqlApi',
      code: 'BadRequestException',
      message: 'Bad name',
    }),
  );
  await openEdit();
  enter('Name', 'First');
  press(SAVE);
  await screen.findByRole('alert');
  enter('Name', 'Corrected');
  press(SAVE);
  await expectUpdated();
  expect(update.mock.calls.map(([input]) => input)).toStrictEqual([
    { apiId: ID, name: 'First', ...RETAINED },
    { apiId: ID, name: 'Corrected', ...RETAINED },
  ]);
});
