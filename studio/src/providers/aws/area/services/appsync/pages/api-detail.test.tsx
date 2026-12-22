import {
  AppSyncClient,
  GetGraphqlApiCommand,
  type GetGraphqlApiCommandOutput,
  type GraphqlApi,
} from '@aws-sdk/client-appsync';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { preloadArea } from '../../../../../../test/area-preload';
import { advance, connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { APPSYNC_PATH, GRAPHQL_APIS_PATH, graphqlApiPath } from '../paths';

await preloadArea(() => import('../../../index'));

const get = vi.fn<(input: GetGraphqlApiCommand['input'], signal: AbortSignal) => Promise<GetGraphqlApiCommandOutput>>();
const ARN = 'arn:aws:appsync:us-east-1:000000000000:apis/graph';
const URI = 'https://graphql.example.test/graphql?first=1&second=2';
const DNS = 'graphql.example.test';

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
  get.mockReset();
  vi.spyOn(
    AppSyncClient.prototype as {
      send: (command: GetGraphqlApiCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    expect(command).toBeInstanceOf(GetGraphqlApiCommand);
    return get(command.input, abortSignal);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function reply(graphqlApi: GraphqlApi): GetGraphqlApiCommandOutput {
  return { $metadata: {}, graphqlApi };
}

function hold() {
  let resolve!: (value: GetGraphqlApiCommandOutput) => void;
  const pending = new Promise<GetGraphqlApiCommandOutput>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

function section(heading: string) {
  const container = createWrapper()
    .findAllContainers()
    .find((wrapper) => wrapper.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === heading);
  return present(container, heading).findContent().getElement();
}

function fieldReader(sections: HTMLElement[], exclude?: HTMLElement) {
  const items = sections
    .flatMap((content) => createWrapper(content).findAllKeyValuePairs())
    .filter((pairs) => !exclude?.contains(pairs.getElement()))
    .flatMap((pairs) => pairs.findItems());
  return (label: string) =>
    items
      .find((item) => item.findLabel()?.getElement().textContent === label)
      ?.findValue()
      ?.getElement();
}

function additionalProviders(authorization: HTMLElement) {
  const collection = createWrapper(authorization)
    .findAllSpaceBetweens()
    .reverse()
    .find((layout) =>
      within(layout.getElement()).queryByRole('heading', { name: 'Additional authentication providers' }),
    );
  return present(collection, 'additional authentication providers').getElement();
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('loads GetGraphqlApi using the exact decoded ID and displays identity and inert endpoints', async () => {
  const id = 'graph/west%2F';
  const read = hold();
  get.mockReturnValueOnce(read.pending);
  renderApp(graphqlApiPath(id));
  expect(await screen.findByText('Loading GraphQL API')).toBeInTheDocument();
  await waitFor(() => expect(get).toHaveBeenCalledWith({ apiId: id }, expect.any(AbortSignal)));
  await act(() =>
    read.resolve(
      reply({
        apiId: id,
        name: 'Catalog',
        arn: ARN,
        owner: '000000000000',
        ownerContact: 'platform@example.test',
        apiType: 'GRAPHQL',
        visibility: 'GLOBAL',
        uris: { GRAPHQL: URI, REALTIME: 'wss://realtime.example.test/graphql', CUSTOM: 'https://custom.example.test' },
        dns: { GRAPHQL: DNS, REALTIME: 'realtime.example.test', OTHER: 'unknown.example.test' },
      }),
    ),
  );
  await screen.findByRole('heading', { name: 'API details' });
  expect(screen.getByRole('heading', { name: 'Catalog', level: 1 })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy API ID' })).toBeInTheDocument();
  const field = fieldReader([section('API details'), section('Endpoints')]);
  for (const [label, value] of [
    ['ARN', ARN],
    ['Owner', '000000000000'],
    ['Owner contact', 'platform@example.test'],
    ['API type', 'GRAPHQL'],
    ['Visibility', 'GLOBAL'],
    ['GRAPHQL URI', URI],
    ['GRAPHQL DNS', DNS],
    ['REALTIME URI', 'wss://realtime.example.test/graphql'],
    ['REALTIME DNS', 'realtime.example.test'],
    ['CUSTOM URI', 'https://custom.example.test'],
    ['OTHER DNS', 'unknown.example.test'],
  ] as const) {
    expect(field(label)?.textContent).toBe(value);
  }
  expect(field('CUSTOM DNS')).toHaveTextContent(/^-$/);
  expect(field('OTHER URI')).toHaveTextContent(/^-$/);
  expect(screen.queryByRole('link', { name: /example\.test/ })).not.toBeInTheDocument();
  expect(engine.requests.some((request) => request.url.includes('example.test'))).toBe(false);
});

it.each(['GRAPHQL', 'MERGED'] as const)('shows all stored providers and settings for a %s API', async (type) => {
  const role = 'arn:aws:iam::000000000000:role/merged-execution';
  const logRole = 'arn:aws:iam::000000000000:role/log-writer';
  const functionArn = 'arn:aws:lambda:us-east-1:000000000000:function:authorizer';
  const api: GraphqlApi = {
    apiId: 'graph',
    apiType: type,
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: {
      userPoolId: 'us-east-1_primary',
      awsRegion: 'us-east-1',
      defaultAction: 'DENY',
      appIdClientRegex: '^primary$',
    },
    additionalAuthenticationProviders: [
      { authenticationType: 'API_KEY' },
      {
        authenticationType: 'OPENID_CONNECT',
        openIDConnectConfig: { issuer: 'https://oidc.example.test', clientId: 'client', iatTTL: 0, authTTL: 123 },
      },
      { authenticationType: 'AWS_IAM' },
      {
        authenticationType: 'AWS_LAMBDA',
        lambdaAuthorizerConfig: {
          authorizerUri: functionArn,
          identityValidationExpression: '^lambda$',
          authorizerResultTtlInSeconds: 14,
        },
      },
      {
        authenticationType: 'AMAZON_COGNITO_USER_POOLS',
        userPoolConfig: {
          userPoolId: 'us-west-2_additional',
          awsRegion: 'us-west-2',
          appIdClientRegex: '^additional$',
        },
      },
    ],
    mergedApiExecutionRoleArn: role,
    logConfig: { fieldLogLevel: 'INFO', cloudWatchLogsRoleArn: logRole, excludeVerboseContent: true },
    xrayEnabled: false,
    introspectionConfig: 'DISABLED',
    queryDepthLimit: 0,
    resolverCountLimit: 100,
    enhancedMetricsConfig: {
      resolverLevelMetricsBehavior: 'PER_RESOLVER_METRICS',
      dataSourceLevelMetricsBehavior: 'FULL_REQUEST_DATA_SOURCE_METRICS',
      operationLevelMetricsConfig: 'ENABLED',
    },
  };
  get.mockResolvedValue(reply(api));
  renderApp(graphqlApiPath('graph'));
  await screen.findByRole('heading', { name: 'Authorization' });
  const authorization = section('Authorization');
  const providers = additionalProviders(authorization);
  expect(within(authorization).getByRole('heading', { name: 'Primary authorization' })).toBeInTheDocument();
  const primary = fieldReader([authorization], providers);
  expect(primary('Authentication type')).toHaveTextContent(/^AMAZON_COGNITO_USER_POOLS$/);
  expect(primary('Default action')).toHaveTextContent(/^DENY$/);
  expect(primary('User pool ID')).toHaveTextContent(/^us-east-1_primary$/);
  expect(primary('User pool region')).toHaveTextContent(/^us-east-1$/);
  expect(primary('App client ID regex')?.textContent).toBe('^primary$');
  const extra = within(providers).getAllByRole('listitem');
  expect(extra.map((row) => fieldReader([row])('Authentication type')?.textContent)).toEqual([
    'API_KEY',
    'OPENID_CONNECT',
    'AWS_IAM',
    'AWS_LAMBDA',
    'AMAZON_COGNITO_USER_POOLS',
  ]);
  const additional = fieldReader([providers]);
  expect(additional('OpenID Connect issuer')).toHaveTextContent('https://oidc.example.test');
  expect(additional('Client ID')).toHaveTextContent(/^client$/);
  expect(additional('Issued at TTL (ms)')).toHaveTextContent(/^0$/);
  expect(additional('Authentication TTL (ms)')).toHaveTextContent(/^123$/);
  expect(additional('Lambda authorizer ARN')).toHaveTextContent(functionArn);
  expect(additional('Identity validation expression')?.textContent).toBe('^lambda$');
  expect(additional('Authorizer result TTL (seconds)')).toHaveTextContent(/^14$/);
  const additionalPool = present(extra[4], 'additional Cognito pool');
  const pool = fieldReader([additionalPool]);
  expect(pool('User pool ID')).toHaveTextContent(/^us-west-2_additional$/);
  expect(pool('User pool region')).toHaveTextContent(/^us-west-2$/);
  expect(pool('App client ID regex')?.textContent).toBe('^additional$');
  expect(within(additionalPool).queryByText('Default action')).not.toBeInTheDocument();
  const field = fieldReader([section('Settings')]);
  for (const [label, value] of [
    ['Merged API execution role ARN', role],
    ['CloudWatch Logs role ARN', logRole],
    ['Field log level', 'INFO'],
    ['Exclude verbose content', 'Enabled'],
    ['X-Ray tracing', 'Disabled'],
    ['Schema introspection', 'DISABLED'],
    ['Query depth limit', '0'],
    ['Resolver count limit', '100'],
    ['Resolver metrics', 'PER_RESOLVER_METRICS'],
    ['Data source metrics', 'FULL_REQUEST_DATA_SOURCE_METRICS'],
    ['Operation metrics', 'ENABLED'],
  ] as const) {
    expect(field(label)?.textContent).toBe(value);
  }
});

it.each([
  ['API ID', 'graph'],
  ['ARN', ARN],
  ['GRAPHQL URI', URI],
  ['GRAPHQL DNS', DNS],
])('copies the original %s value', async (label, value) => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  onTestFinished(() => {
    if (previous === undefined) Reflect.deleteProperty(navigator, 'clipboard');
    else Object.defineProperty(navigator, 'clipboard', previous);
  });
  get.mockResolvedValue(reply({ apiId: 'graph', arn: ARN, uris: { GRAPHQL: URI }, dns: { GRAPHQL: DNS } }));
  renderApp(graphqlApiPath('graph'));
  await screen.findByRole('heading', { name: 'API details' });
  fireEvent.click(await screen.findByRole('button', { name: `Copy ${label}` }));
  expect(await screen.findByText(`${label} copied`)).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(value);
});

it('distinguishes absent, empty, unknown, whitespace, zero and boolean values', async () => {
  get.mockResolvedValue(
    reply({
      name: '',
      owner: ' \t owner ',
      ownerContact: '',
      apiType: 'FUTURE_TYPE' as GraphqlApi['apiType'],
      dns: {},
      xrayEnabled: true,
      resolverCountLimit: 0,
      additionalAuthenticationProviders: [{}],
      logConfig: { fieldLogLevel: undefined, cloudWatchLogsRoleArn: '', excludeVerboseContent: false },
    }),
  );
  renderApp(graphqlApiPath('graph'));
  await screen.findByText('Unnamed API');
  const field = fieldReader([section('API details'), section('Endpoints'), section('Settings')]);
  for (const [label, value] of [
    ['ARN', '-'],
    ['Owner contact', 'Empty'],
    ['API type', 'FUTURE_TYPE'],
    ['URIs', '-'],
    ['DNS records', 'None'],
    ['X-Ray tracing', 'Enabled'],
    ['Resolver count limit', '0'],
    ['CloudWatch Logs role ARN', 'Empty'],
    ['Exclude verbose content', 'Disabled'],
  ] as const) {
    expect(field(label)?.textContent).toBe(value);
  }
  expect(field('Owner')?.textContent).toBe(' \t owner ');
  const provider = within(additionalProviders(section('Authorization'))).getByRole('listitem');
  expect(fieldReader([provider])('Authentication type')).toHaveTextContent(/^-$/);
  const detail = within(screen.getByRole('region', { name: 'graph' }));
  expect(detail.getByRole('button', { name: 'Copy API ID' })).toBeInTheDocument();
  for (const label of ['Copy ARN', 'Copy CloudWatch Logs role ARN']) {
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
  }
});

it.each([
  [[], 'None'],
  [undefined, '-'],
] as const)('distinguishes the provider collection %j', async (providers, expected) => {
  get.mockResolvedValue(
    reply({ additionalAuthenticationProviders: providers === undefined ? undefined : [...providers] }),
  );
  renderApp(graphqlApiPath('graph'));
  await screen.findByRole('heading', { name: 'Additional authentication providers' });
  expect(additionalProviders(section('Authorization')).textContent).toBe(
    `Additional authentication providers${expected}`,
  );
});

it('refreshes after an external change and reads again on a fresh visit', async () => {
  const newVisit = hold();
  get
    .mockResolvedValueOnce(reply({ name: 'before' }))
    .mockResolvedValueOnce(reply({ name: 'outside' }))
    .mockReturnValueOnce(newVisit.pending);
  const { router } = renderApp(graphqlApiPath('graph'));
  await screen.findByRole('heading', { name: 'before', level: 1 });
  press('Refresh');
  expect(await screen.findByRole('heading', { name: 'outside', level: 1 })).toBeInTheDocument();
  await waitFor(() => expect(document.title).toBe('outside | EmuForge Studio'));
  expect(screen.queryByText('before')).not.toBeInTheDocument();
  await act(() => router.navigate(APPSYNC_PATH));
  expect(document.title).toBe('AWS AppSync | EmuForge Studio');
  await act(() => router.navigate(graphqlApiPath('graph')));
  expect(await screen.findByRole('heading', { name: 'graph', level: 1 })).toBeInTheDocument();
  expect(document.title).toBe('graph | EmuForge Studio');
  expect(screen.queryByText('outside')).not.toBeInTheDocument();
  await act(() => newVisit.resolve(reply({ name: 'new visit' })));
  expect(await screen.findByRole('heading', { name: 'new visit', level: 1 })).toBeInTheDocument();
  await waitFor(() => expect(document.title).toBe('new visit | EmuForge Studio'));
  expect(get.mock.calls.map(([input]) => input)).toEqual([{ apiId: 'graph' }, { apiId: 'graph' }, { apiId: 'graph' }]);
});

it('keeps a late ID response off the current detail', async () => {
  const obsolete = hold();
  get.mockReturnValueOnce(obsolete.pending).mockResolvedValueOnce(reply({ apiId: 'next', name: 'current API' }));
  const { router } = renderApp(graphqlApiPath('graph'));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  await act(() => router.navigate(graphqlApiPath('next')));
  await screen.findByRole('heading', { name: 'current API', level: 1 });
  await act(() => obsolete.resolve(reply({ apiId: 'graph', name: 'obsolete API' })));
  expect(get.mock.calls[0]?.[1].aborted).toBe(true);
  expect(screen.queryByText('obsolete API')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'current API', level: 1 })).toBeInTheDocument();
  expect(document.title).toBe('current API | EmuForge Studio');
});

it('keeps a late target response off the newly mounted detail', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  engine.healthAnswers = [connectedTo('local'), connectedTo('second')];
  const obsolete = hold();
  get.mockReturnValueOnce(obsolete.pending).mockResolvedValueOnce(reply({ apiId: 'graph', name: 'new target' }));
  renderApp(graphqlApiPath('graph'));
  await advance();
  expect(get).toHaveBeenCalledTimes(1);
  await advance(5_000);
  expect(screen.getByRole('heading', { name: 'new target', level: 1 })).toBeInTheDocument();
  await act(() => obsolete.resolve(reply({ apiId: 'graph', name: 'old target' })));
  expect(get.mock.calls[0]?.[1].aborted).toBe(true);
  expect(screen.queryByText('old target')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'new target', level: 1 })).toBeInTheDocument();
  expect(document.title).toBe('new target | EmuForge Studio');
});

it('removes usable detail throughout a pending or failed refresh', async () => {
  let reject!: (reason: RequestError) => void;
  const pending = new Promise<GetGraphqlApiCommandOutput>((_resolve, fail) => {
    reject = fail;
  });
  get.mockResolvedValueOnce(reply({ apiId: 'graph', arn: ARN, name: 'before' })).mockReturnValueOnce(pending);
  renderApp(graphqlApiPath('graph'));
  await screen.findByRole('heading', { name: 'before', level: 1 });
  press('Refresh');
  expect(await screen.findByText('Loading GraphQL API')).toBeInTheDocument();
  expect(document.title).toBe('graph | EmuForge Studio');
  expect(screen.queryByRole('button', { name: 'Copy ARN' })).not.toBeInTheDocument();
  await act(() => reject(new RequestError({ kind: 'other', operation: 'GetGraphqlApi', code: 'HTTP 503' })));
  expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 503');
  expect(screen.queryByText('before')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy ARN' })).not.toBeInTheDocument();
});

it('shows ID-specific recovery for a missing API', async () => {
  get.mockRejectedValueOnce({ name: 'NotFoundException', $fault: 'client', $metadata: { httpStatusCode: 404 } });
  renderApp(graphqlApiPath('absent'));
  expect(await screen.findByRole('link', { name: 'Back to GraphQL APIs' })).toHaveAttribute('href', GRAPHQL_APIS_PATH);
  expect(screen.getByText(/was not found/).textContent).toBe('GraphQL API absent was not found.');
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

const operation = 'GetGraphqlApi';
const failures: { failure: RequestFailure; text: string }[] = [
  { failure: { kind: 'access-denied', operation, message: 'outside policy' }, text: 'Access denied' },
  {
    failure: { kind: 'other', operation, code: 'HTTP 404', message: 'unavailable route' },
    text: 'HTTP 404: unavailable route',
  },
  {
    failure: { kind: 'engine-did-not-answer', operation },
    text: 'The EmuForge engine is not answering. Check the engine connection.',
  },
  {
    failure: { kind: 'emulator-did-not-answer', operation, message: 'timed out' },
    text: 'The emulator is not answering. Check the emulator connection.',
  },
];

it.each(failures)('shows $failure.kind with operation and recovery', async ({ failure, text }) => {
  get.mockRejectedValueOnce(new RequestError(failure));
  renderApp(graphqlApiPath('graph'));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(text);
  expect(alert).toHaveTextContent(operation);
  if ('message' in failure) expect(alert).toHaveTextContent(failure.message ?? '');
  expect(within(alert).getByRole('button', { name: 'Retry' })).toBeEnabled();
  expect(screen.queryByRole('link', { name: 'Back to GraphQL APIs' })).not.toBeInTheDocument();
  expect(get).toHaveBeenCalledTimes(1);
});

it('marks GetGraphqlApi unavailable after a 501', async () => {
  get.mockRejectedValueOnce({ name: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  renderApp(graphqlApiPath('graph'));
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/501 Not Implemented for GetGraphqlApi/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

it('shows the API after refreshing upon recovery', async () => {
  get
    .mockRejectedValueOnce(new RequestError({ kind: 'engine-did-not-answer', operation }))
    .mockResolvedValueOnce(reply({ apiId: 'graph', name: 'Recovered API' }));
  renderApp(graphqlApiPath('graph'));
  await screen.findByRole('alert');
  press('Refresh');
  expect(await screen.findByRole('heading', { name: 'Recovered API', level: 1 })).toBeInTheDocument();
  expect(get).toHaveBeenCalledTimes(2);
});
