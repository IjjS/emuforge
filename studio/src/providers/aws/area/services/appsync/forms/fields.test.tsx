import createWrapper from '@cloudscape-design/components/test-utils/dom';
import type { GraphqlApi } from '@aws-sdk/client-appsync';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it, vi } from 'vitest';

import {
  createGraphqlApiInput,
  createDraft,
  draftChanged,
  editDraft,
  updateGraphqlApiInput,
  type AppSyncDraft,
} from './draft';
import { AppSyncFields, type AppSyncFieldsRef } from './fields';
import { validateDraft, type DraftValidation } from './validation';

const CONNECTION = { result: undefined, engineOrigin: undefined };
const POOL = { userPoolId: 'us-east-1_pool', awsRegion: 'eu-west-1', appIdClientRegex: '^client$' };
const ROLE = 'arn:aws:iam::000000000000:role/service';
const LOG_ROLE = 'arn:aws:iam::000000000000:role/log';
const LAMBDA = 'arn:aws:lambda:us-east-1:000000000000:function:auth';
const OPEN_ID = { issuer: 'https://example.test', clientId: 'client', iatTTL: 0, authTTL: 30000 };
const POPULATED: GraphqlApi = {
  apiId: 'api',
  arn: 'read-only',
  name: '',
  apiType: 'MERGED',
  visibility: 'PRIVATE',
  ownerContact: '',
  authenticationType: 'AMAZON_COGNITO_USER_POOLS',
  userPoolConfig: { ...POOL, defaultAction: 'DENY' },
  additionalAuthenticationProviders: [
    { authenticationType: 'OPENID_CONNECT', openIDConnectConfig: OPEN_ID },
    {},
    {
      authenticationType: 'AWS_LAMBDA',
      lambdaAuthorizerConfig: {
        authorizerUri: LAMBDA,
        identityValidationExpression: '^token$',
        authorizerResultTtlInSeconds: 0,
      },
    },
  ],
  mergedApiExecutionRoleArn: ROLE,
  xrayEnabled: false,
  introspectionConfig: 'DISABLED',
  queryDepthLimit: 0,
  resolverCountLimit: 0,
  logConfig: { fieldLogLevel: 'DEBUG', cloudWatchLogsRoleArn: LOG_ROLE, excludeVerboseContent: false },
  enhancedMetricsConfig: {
    resolverLevelMetricsBehavior: 'PER_RESOLVER_METRICS',
    dataSourceLevelMetricsBehavior: 'FULL_REQUEST_DATA_SOURCE_METRICS',
    operationLevelMetricsConfig: 'DISABLED',
  },
  tags: { read: 'only' },
};

function open(api?: GraphqlApi, preset?: Partial<AppSyncDraft>, disabled = false) {
  const mode = api === undefined ? 'create' : 'edit';
  const initial = api === undefined ? createDraft() : editDraft(api);
  const sent = vi.fn<(input: unknown) => void>();
  function Form({ pending }: { pending: boolean }) {
    const [draft, setDraft] = useState({ ...initial, ...preset });
    const [submitted, setSubmitted] = useState(false);
    const ref = useRef<AppSyncFieldsRef>(null);
    const validation: DraftValidation | undefined = submitted ? validateDraft(draft, initial, mode) : undefined;
    return (
      <>
        <AppSyncFields
          value={draft}
          initial={initial}
          mode={mode}
          onChange={setDraft}
          connection={CONNECTION}
          validation={validation}
          ref={ref}
          disabled={disabled}
          pending={pending}
        />
        <output aria-label="Draft status">{draftChanged(draft, initial) ? 'Changed' : 'Unchanged'}</output>
        <button
          onClick={() => {
            const check = validateDraft(draft, initial, mode);
            setSubmitted(true);
            if (check.firstInvalid !== undefined) ref.current?.focusField(check.firstInvalid);
            else sent(mode === 'create' ? createGraphqlApiInput(draft) : updateGraphqlApiInput('api', draft));
          }}
        >
          Submit draft
        </button>
      </>
    );
  }
  const client = new QueryClient();
  const form = (pending: boolean) => (
    <QueryClientProvider client={client}>
      <Form pending={pending} />
    </QueryClientProvider>
  );
  const view = render(form(false));
  return {
    setPending: (pending: boolean) => view.rerender(form(pending)),
    sent,
    submit: () => fireEvent.click(screen.getByRole('button', { name: 'Submit draft' })),
  };
}

function field(label: string, scope: HTMLElement = document.body) {
  const found = createWrapper(scope)
    .findAllFormFields()
    .find((form) => form.findLabel()?.getElement().textContent === label);
  if (found === undefined) throw new Error(`No field for ${label}`);
  return found;
}

function select(label: string, scope?: HTMLElement) {
  const wrapper = createWrapper(field(label, scope).getElement()).findSelect();
  if (wrapper === null) throw new Error(`No select for ${label}`);
  return wrapper;
}

function choose(label: string, value: string, scope?: HTMLElement) {
  const wrapper = select(label, scope);
  act(() => {
    wrapper.openDropdown();
  });
  expect(wrapper.findDropdown().findOptionByValue(value)).not.toBeNull();
  act(() => {
    wrapper.selectOptionByValue(value);
  });
}

function input(label: string, scope: HTMLElement = document.body) {
  return within(scope).getByRole('textbox', { name: label });
}

function enter(label: string, value: string, scope?: HTMLElement) {
  fireEvent.change(input(label, scope), { target: { value } });
}

function toggle(label: string) {
  const found = createWrapper(document.body)
    .findAllToggles()
    .find((control) => control.getElement().textContent === label);
  if (found === undefined) throw new Error(`No toggle for ${label}`);
  fireEvent.click(found.findNativeInput().getElement());
}

function textboxAt(label: string, index: number, scope: HTMLElement = document.body) {
  const textbox = within(scope).getAllByRole('textbox', { name: label })[index];
  if (textbox === undefined) throw new Error(`No textbox ${index} for ${label}`);
  return textbox;
}

function addProvider() {
  fireEvent.click(screen.getByRole('button', { name: 'Add provider' }));
}

function row(index: number): HTMLElement {
  const containers = createWrapper(document.body).findAllContainers();
  const wrapper = containers.find((container) => {
    const header = container.findHeader();
    return (
      header !== null &&
      within(header.getElement()).queryByRole('heading', { name: `Provider ${index}`, level: 3 }) !== null
    );
  });
  if (wrapper === undefined) throw new Error(`No additional provider ${index}`);
  return wrapper.getElement();
}

function optionDescription(label: string, value: string, description: string, scope?: HTMLElement) {
  const wrapper = select(label, scope);
  act(() => {
    wrapper.openDropdown();
  });
  expect(wrapper.findDropdown().findOptionByValue(value)?.getElement()).toHaveTextContent(description);
  act(() => {
    wrapper.closeDropdown();
  });
}

it('shows omission once per section and keeps create defaults in the empty controls', () => {
  open();
  expect(screen.getAllByText('Optional settings you leave blank are omitted.')).toHaveLength(3);
  expect(screen.queryByText(/^Default:/)).not.toBeInTheDocument();
  expect(screen.queryByText('Leave this setting out of the request.')).not.toBeInTheDocument();
  for (const [label, copy] of [
    ['API type', 'Not set (default: GRAPHQL)'],
    ['Visibility', 'Not set (default: GLOBAL)'],
    ['X-Ray tracing', 'Not set (default: false)'],
    ['Introspection', 'Not set (default: ENABLED)'],
    ['Merged API execution role', 'Not set'],
  ] as const) {
    expect(select(label).findTrigger().getElement()).toHaveTextContent(copy);
  }
  for (const label of ['Query depth limit', 'Resolver count limit']) {
    expect(input(label)).toHaveValue('');
    expect(input(label)).toHaveAttribute('placeholder', 'Not set (default: 0)');
  }
  expect(select('Primary authentication mode').findTrigger().getElement()).toHaveTextContent('API_KEY');
  optionDescription('API type', '', 'Leave this setting out of the request.');
  optionDescription('Primary authentication mode', 'API_KEY', 'Creating the API does not create a key.');
  toggle('Configure logging');
  expect(select('Exclude verbose content').findTrigger().getElement()).toHaveTextContent('Not set (default: false)');
  optionDescription('Exclude verbose content', '', 'Leave this setting out of the request.');
});

it('blocks a blank name', () => {
  const { submit, sent } = open();
  submit();
  expect(screen.getByText('Enter name.')).toBeInTheDocument();
  expect(sent).not.toHaveBeenCalled();
});

it('preserves long names, whitespace and arbitrary contact text', () => {
  const { submit, sent } = open();
  const name = `  ${'app'.repeat(150)}  with spaces\t `;
  const ownerContact = `  ${'owner! '.repeat(70)} `;
  enter('Name', name);
  enter('Owner contact', ownerContact);
  submit();
  expect(sent).toHaveBeenCalledWith({ name, ownerContact, authenticationType: 'API_KEY' });
  enter('Name', '   ');
  submit();
  expect(sent).toHaveBeenLastCalledWith({ name: '   ', ownerContact, authenticationType: 'API_KEY' });
});

it('omits untouched settings and empty tags', () => {
  const { submit, sent } = open();
  enter('Name', 'Minimal');
  submit();
  expect(sent.mock.calls).toEqual([[{ name: 'Minimal', authenticationType: 'API_KEY' }]]);
});

it('sends explicit false and zero', () => {
  const { submit, sent } = open();
  enter('Name', 'False and zero');
  choose('X-Ray tracing', 'false');
  enter('Query depth limit', '0');
  enter('Resolver count limit', '0');
  submit();
  expect(sent.mock.lastCall?.[0]).toEqual({
    name: 'False and zero',
    authenticationType: 'API_KEY',
    xrayEnabled: false,
    queryDepthLimit: 0,
    resolverCountLimit: 0,
  });
});

it('seeds every writable value, immutable context and the ordered atypical row on edit', () => {
  const { submit, sent } = open(POPULATED);
  expect(screen.getAllByText('Saving replaces the API settings. Clear an optional setting to remove it.')).toHaveLength(
    1,
  );
  expect(screen.queryByText('Optional settings you leave blank are omitted.')).not.toBeInTheDocument();
  expect(screen.getByText(/The update omits cleared settings, removing the execution role/)).toBeInTheDocument();
  expect(screen.getByText(/The update omits cleared logging settings/)).toBeInTheDocument();
  expect(input('Name')).toHaveValue('');
  expect(input('Owner contact')).toHaveValue('');
  expect(input('App client ID regex')).toHaveValue('^client$');
  expect(input('Issued-at TTL', row(1))).toHaveValue('0');
  expect(select('Authentication mode', row(2)).findTrigger().getElement()).toHaveTextContent(
    'Choose authentication mode',
  );
  expect(input('Authorizer result TTL', row(3))).toHaveValue('0');
  expect(input('Query depth limit')).toHaveValue('0');
  expect(screen.getByText('MERGED')).toBeInTheDocument();
  expect(screen.getByText('PRIVATE')).toBeInTheDocument();
  submit();
  expect(sent.mock.lastCall?.[0]).toEqual({
    apiId: 'api',
    name: '',
    ownerContact: '',
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { ...POOL, defaultAction: 'DENY' },
    additionalAuthenticationProviders: POPULATED.additionalAuthenticationProviders,
    mergedApiExecutionRoleArn: ROLE,
    xrayEnabled: false,
    introspectionConfig: 'DISABLED',
    queryDepthLimit: 0,
    resolverCountLimit: 0,
    logConfig: POPULATED.logConfig,
    enhancedMetricsConfig: POPULATED.enhancedMetricsConfig,
  });
});

it('resends an unchanged empty name when another field changes', () => {
  const { submit, sent } = open(POPULATED);
  enter('Owner contact', 'New owner');
  submit();
  expect(sent.mock.lastCall?.[0]).toMatchObject({ name: '', ownerContact: 'New owner' });
});

it('rejects clearing a nonempty starting name', () => {
  const { submit, sent } = open({ ...POPULATED, name: 'Catalog' });
  enter('Name', '');
  submit();
  expect(screen.getByText('Enter name.')).toBeInTheDocument();
  expect(sent).not.toHaveBeenCalled();
});

it('returns to unchanged when the edit is reverted', () => {
  open({ ...POPULATED, name: 'Catalog' });
  const status = screen.getByLabelText('Draft status');
  expect(status).toHaveTextContent('Unchanged');
  enter('Name', 'Other');
  expect(status).toHaveTextContent('Changed');
  enter('Name', 'Catalog');
  expect(status).toHaveTextContent('Unchanged');
});

const EDIT = { name: 'Catalog', authenticationType: 'AWS_IAM' } satisfies GraphqlApi;
const AUTH_MODES = ['API_KEY', 'AWS_IAM', 'AMAZON_COGNITO_USER_POOLS', 'OPENID_CONNECT', 'AWS_LAMBDA'] as const;
const AUTH_CONTEXTS = ['primary', 'additional'] as const;

it.each(['create', 'edit'] as const)('offers each auth mode and emits its own config on %s', (mode) => {
  const api = mode === 'edit' ? EDIT : undefined;
  const { submit, sent } = open(api);
  if (!api) enter('Name', 'Catalog');

  for (const context of AUTH_CONTEXTS) {
    if (context === 'additional') {
      choose('Primary authentication mode', 'OPENID_CONNECT');
      enter('Issuer', 'https://example.test');
      addProvider();
    }
    const scope = context === 'primary' ? document.body : row(1);
    const label = context === 'primary' ? 'Primary authentication mode' : 'Authentication mode';
    for (const kind of AUTH_MODES) {
      choose(label, kind, scope);
      expect(within(scope).queryByRole('textbox', { name: 'App client ID regex' }) !== null).toBe(
        kind === 'AMAZON_COGNITO_USER_POOLS',
      );
      if (context === 'additional') expect(within(scope).queryByText('Default action')).not.toBeInTheDocument();
      expect(within(scope).queryByRole('textbox', { name: 'Issuer' }) !== null).toBe(kind === 'OPENID_CONNECT');
      expect(within(scope).queryByRole('textbox', { name: 'Identity validation expression' }) !== null).toBe(
        kind === 'AWS_LAMBDA',
      );
      if (kind === 'OPENID_CONNECT') {
        enter('Issuer', 'https://example.test', scope);
        enter('Issued-at TTL', '0', scope);
        enter('Authentication TTL', '23', scope);
      }
      if (kind === 'AMAZON_COGNITO_USER_POOLS' || kind === 'AWS_LAMBDA') continue;
      sent.mockClear();
      submit();
      const provider = {
        authenticationType: kind,
        ...(kind === 'OPENID_CONNECT'
          ? {
              openIDConnectConfig: { issuer: 'https://example.test', iatTTL: 0, authTTL: 23 },
            }
          : {}),
      };
      const target =
        context === 'primary'
          ? {
              name: 'Catalog',
              ...provider,
            }
          : {
              name: 'Catalog',
              authenticationType: 'OPENID_CONNECT',
              openIDConnectConfig: { issuer: 'https://example.test' },
              additionalAuthenticationProviders: [provider],
            };
      expect(sent.mock.lastCall?.[0]).toEqual(mode === 'edit' ? { apiId: 'api', ...target } : target);
    }
  }
});

it.each([
  ['AMAZON_COGNITO_USER_POOLS', 'Choose user pool.'],
  ['OPENID_CONNECT', 'Enter issuer.'],
  ['AWS_LAMBDA', 'Choose Lambda authorizer.'],
] as const)('reports the missing required %s input in each provider context', (kind, message) => {
  const { submit, sent } = open();
  enter('Name', 'Catalog');
  choose('Primary authentication mode', kind);
  addProvider();
  choose('Authentication mode', kind, row(1));
  submit();
  expect(screen.getAllByText(message)).toHaveLength(2);
  if (kind === 'AMAZON_COGNITO_USER_POOLS') expect(screen.getByText('Choose default action.')).toBeInTheDocument();
  expect(sent).not.toHaveBeenCalled();
});

it('removes the inactive provider configuration and restores the starting children on return', () => {
  const { submit, sent } = open(POPULATED);
  choose('Primary authentication mode', 'AWS_IAM');
  expect(screen.queryByRole('textbox', { name: 'App client ID regex' })).not.toBeInTheDocument();
  submit();
  expect(sent.mock.lastCall?.[0]).not.toHaveProperty('userPoolConfig');
  choose('Primary authentication mode', 'AMAZON_COGNITO_USER_POOLS');
  expect(input('App client ID regex')).toHaveValue('^client$');
  submit();
  expect(sent.mock.lastCall?.[0]).toMatchObject({ userPoolConfig: { ...POOL, defaultAction: 'DENY' } });
});

it('keeps the remaining row values and order when adding and removing a provider', () => {
  const { submit, sent } = open(POPULATED);
  addProvider();
  choose('Authentication mode', 'AWS_IAM', row(4));
  fireEvent.click(screen.getByRole('button', { name: 'Remove provider 2' }));
  expect(input('Authorizer result TTL', row(2))).toHaveValue('0');
  submit();
  expect(sent.mock.lastCall?.[0]).toMatchObject({
    additionalAuthenticationProviders: [
      POPULATED.additionalAuthenticationProviders?.[0],
      POPULATED.additionalAuthenticationProviders?.[2],
      { authenticationType: 'AWS_IAM' },
    ],
  });
});

it.each(['API_KEY', 'AWS_IAM'] as const)(
  'blocks duplicate %s across primary and additional modes and between rows',
  (mode) => {
    const { submit, sent } = open();
    enter('Name', 'Catalog');
    choose('Primary authentication mode', mode);
    addProvider();
    choose('Authentication mode', mode, row(1));
    submit();
    expect(screen.getByText('Use API key and IAM authorization at most once each.')).toBeInTheDocument();
    choose('Primary authentication mode', 'OPENID_CONNECT');
    enter('Issuer', 'https://example.test');
    addProvider();
    choose('Authentication mode', mode, row(2));
    submit();
    expect(screen.getByText('Use API key and IAM authorization at most once each.')).toBeInTheDocument();
    expect(sent).not.toHaveBeenCalled();
  },
);

it('passes distinct Cognito pools and other combinations through to service validation', () => {
  const distinct = { userPoolId: 'eu-west-1_second', awsRegion: 'eu-west-1', appIdClientRegex: '^second$' };
  const { submit, sent } = open({
    ...POPULATED,
    additionalAuthenticationProviders: [
      { authenticationType: 'AMAZON_COGNITO_USER_POOLS', userPoolConfig: distinct },
      { authenticationType: 'AMAZON_COGNITO_USER_POOLS', userPoolConfig: POOL },
    ],
  });
  submit();
  expect(sent.mock.lastCall?.[0]).toMatchObject({
    userPoolConfig: { ...POOL, defaultAction: 'DENY' },
    additionalAuthenticationProviders: [
      { authenticationType: 'AMAZON_COGNITO_USER_POOLS', userPoolConfig: distinct },
      { authenticationType: 'AMAZON_COGNITO_USER_POOLS', userPoolConfig: POOL },
    ],
  });
  expect(
    (sent.mock.lastCall?.[0] as GraphqlApi).additionalAuthenticationProviders?.[0]?.userPoolConfig,
  ).not.toHaveProperty('defaultAction');
});

it('associates every fixed option with its description and sends both logging and metrics choices', () => {
  const { submit, sent } = open(POPULATED);
  for (const [value, copy] of [
    ['ALLOW', 'allow'],
    ['DENY', 'deny'],
  ] as const) {
    optionDescription('Default action', value, `Set the default action to ${copy}.`);
    choose('Default action', value);
    submit();
    expect(sent.mock.lastCall?.[0]).toMatchObject({ userPoolConfig: { defaultAction: value } });
  }
  for (const [mode, description] of [
    ['API_KEY', 'Use API key authorization. Creating the API does not create a key.'],
    ['AWS_IAM', 'Use IAM authorization.'],
    ['AMAZON_COGNITO_USER_POOLS', 'Choose a Cognito user pool.'],
    ['OPENID_CONNECT', 'Provide an OpenID Connect issuer.'],
    ['AWS_LAMBDA', 'Choose a Lambda authorizer.'],
  ] as const)
    optionDescription('Primary authentication mode', mode, description);

  for (const fieldLogLevel of ['NONE', 'ERROR', 'ALL', 'INFO', 'DEBUG']) {
    optionDescription('Field log level', fieldLogLevel, `Set the field log level to ${fieldLogLevel}.`);
    choose('Field log level', fieldLogLevel);
    submit();
    expect(sent.mock.lastCall?.[0]).toMatchObject({ logConfig: { fieldLogLevel, cloudWatchLogsRoleArn: LOG_ROLE } });
  }
  for (const full of [true, false]) {
    const resolverLevelMetricsBehavior = full ? 'FULL_REQUEST_RESOLVER_METRICS' : 'PER_RESOLVER_METRICS';
    const dataSourceLevelMetricsBehavior = full ? 'FULL_REQUEST_DATA_SOURCE_METRICS' : 'PER_DATA_SOURCE_METRICS';
    const operationLevelMetricsConfig = full ? 'ENABLED' : 'DISABLED';
    optionDescription(
      'Resolver metrics',
      resolverLevelMetricsBehavior,
      full ? 'Set metrics for the full request.' : 'Set metrics per resolver.',
    );
    optionDescription(
      'Data source metrics',
      dataSourceLevelMetricsBehavior,
      full ? 'Set metrics for the full request.' : 'Set metrics per data source.',
    );
    optionDescription(
      'Operation metrics',
      operationLevelMetricsConfig,
      full ? 'Enable operation metrics.' : 'Disable operation metrics.',
    );
    optionDescription(
      'Introspection',
      operationLevelMetricsConfig,
      full ? 'Enable schema introspection.' : 'Disable schema introspection.',
    );
    optionDescription('X-Ray tracing', String(full), full ? 'Enable X-Ray tracing.' : 'Disable X-Ray tracing.');
    optionDescription(
      'Exclude verbose content',
      String(full),
      full ? 'Exclude verbose content.' : 'Include verbose content.',
    );
    choose('Resolver metrics', resolverLevelMetricsBehavior);
    choose('Data source metrics', dataSourceLevelMetricsBehavior);
    choose('Operation metrics', operationLevelMetricsConfig);
    choose('Introspection', operationLevelMetricsConfig);
    choose('X-Ray tracing', String(full));
    choose('Exclude verbose content', String(full));
    submit();
    expect(sent.mock.lastCall?.[0]).toMatchObject({
      enhancedMetricsConfig: {
        resolverLevelMetricsBehavior,
        dataSourceLevelMetricsBehavior,
        operationLevelMetricsConfig,
      },
      introspectionConfig: operationLevelMetricsConfig,
      xrayEnabled: full,
      logConfig: { excludeVerboseContent: full },
    });
  }
});

it('offers both API types and visibilities with descriptions and sends explicit defaults', () => {
  const { submit, sent } = open();
  enter('Name', 'Catalog');
  for (const [apiType, visibility, typeCopy, visibilityCopy] of [
    ['GRAPHQL', 'GLOBAL', 'Create a standalone GraphQL API.', 'Store global visibility.'],
    ['MERGED', 'PRIVATE', 'Create an API for combining source APIs.', 'Store private visibility.'],
  ] as const) {
    optionDescription('API type', apiType, typeCopy);
    optionDescription('Visibility', visibility, visibilityCopy);
    choose('API type', apiType);
    choose('Visibility', visibility);
    submit();
    expect(sent.mock.lastCall?.[0]).toEqual({ name: 'Catalog', authenticationType: 'API_KEY', apiType, visibility });
  }
});

it('identifies every required field in incomplete logging and metrics groups', () => {
  const { submit, sent } = open();
  enter('Name', 'Catalog');
  toggle('Configure logging');
  toggle('Configure enhanced metrics');
  submit();
  for (const message of [
    'Choose field log level.',
    'Choose CloudWatch Logs role.',
    'Choose resolver metrics.',
    'Choose data source metrics.',
    'Choose operation metrics.',
  ])
    expect(screen.getByText(message)).toBeInTheDocument();
  expect(sent).not.toHaveBeenCalled();
});

it('omits cleared groups, role, contact and the last provider in a replacement', () => {
  const { submit, sent } = open({ ...POPULATED, ownerContact: 'contact', additionalAuthenticationProviders: [{}] });
  const tracing = select('X-Ray tracing').findTrigger().getElement();
  const depth = input('Query depth limit');
  expect(tracing).toHaveTextContent('false');
  expect(tracing).not.toHaveTextContent('Not set');
  expect(depth).toHaveValue('0');
  choose('X-Ray tracing', '');
  enter('Query depth limit', '');
  expect(tracing).toHaveTextContent('Not set (default: false)');
  expect(depth).toHaveValue('');
  expect(depth).toHaveAttribute('placeholder', 'Not set (default: 0)');
  toggle('Configure logging');
  toggle('Configure enhanced metrics');
  choose('Merged API execution role', '');
  expect(select('Merged API execution role').findTrigger().getElement()).toHaveTextContent('Not set');
  expect(screen.queryByText('Leave this setting out of the request.')).not.toBeInTheDocument();
  enter('Owner contact', '');
  fireEvent.click(screen.getByRole('button', { name: 'Remove provider 1' }));
  submit();
  expect(sent.mock.lastCall?.[0]).toEqual({
    apiId: 'api',
    name: '',
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { ...POOL, defaultAction: 'DENY' },
    introspectionConfig: 'DISABLED',
    resolverCountLimit: 0,
  });
});

it('shows numeric constraints before submitting', () => {
  open(POPULATED);
  expect(screen.getByText('Enter a depth from 0 to 75.')).toBeInTheDocument();
  expect(screen.getByText('Enter a resolver count from 0 to 10000.')).toBeInTheDocument();
  expect(within(row(1)).getAllByText('Enter an integer in milliseconds.')).toHaveLength(2);
  expect(within(row(3)).getByText('Enter 0 to 3600 seconds.')).toBeInTheDocument();
  choose('Primary authentication mode', 'AWS_LAMBDA');
  expect(screen.getAllByText('Enter 0 to 3600 seconds.')).toHaveLength(2);
});

it.each(['3.5', 'abc'])('rejects %s for all integer fields', (value) => {
  const { submit, sent } = open(POPULATED);
  enter('Query depth limit', value);
  enter('Resolver count limit', value);
  enter('Issued-at TTL', value, row(1));
  enter('Authentication TTL', value, row(1));
  enter('Authorizer result TTL', value, row(3));
  submit();
  expect(screen.getAllByText('Enter an integer.')).toHaveLength(5);
  expect(sent).not.toHaveBeenCalled();
});

it.each([
  ['Query depth limit', 75, 'Enter a depth from 0 to 75.', undefined],
  ['Resolver count limit', 10000, 'Enter a resolver count from 0 to 10000.', undefined],
  ['Authorizer result TTL', 3600, 'Enter 0 to 3600 seconds.', 3],
  ['Authorizer result TTL', 3600, 'Enter 0 to 3600 seconds.', 0],
] as const)('accepts the %s endpoints and rejects adjacent values in context %s', (label, max, message, provider) => {
  const api =
    provider === 0
      ? {
          ...POPULATED,
          authenticationType: 'AWS_LAMBDA' as const,
          lambdaAuthorizerConfig: { authorizerUri: LAMBDA },
        }
      : POPULATED;
  const { submit, sent } = open(api);
  const scope = provider === 3 ? row(3) : document.body;
  const textbox = provider === 0 ? textboxAt(label, 0) : input(label, scope);
  for (const value of [0, max, -1, max + 1]) {
    sent.mockClear();
    fireEvent.change(textbox, { target: { value: String(value) } });
    submit();
    if (value === 0 || value === max) {
      expect(sent).toHaveBeenCalledOnce();
    } else {
      expect(sent).not.toHaveBeenCalled();
      expect(textbox).toHaveAccessibleDescription(`${message} ${message}`);
    }
  }
});

it('retains both explicit OpenID times at zero milliseconds', () => {
  const { submit, sent } = open({
    name: 'Catalog',
    authenticationType: 'OPENID_CONNECT',
    openIDConnectConfig: { issuer: 'issuer' },
  });
  enter('Issued-at TTL', '0');
  enter('Authentication TTL', '0');
  submit();
  expect(sent.mock.lastCall?.[0]).toMatchObject({ openIDConnectConfig: { issuer: 'issuer', iatTTL: 0, authTTL: 0 } });
});

it('focuses the first invalid field', () => {
  const { submit } = open();
  toggle('Configure logging');
  submit();
  expect(input('Name')).toHaveFocus();
  enter('Name', 'Catalog');
  submit();
  expect(select('Field log level').findTrigger().getElement()).toHaveFocus();
});

it('disables visible inputs, selectors and add actions when asked', () => {
  open(undefined, undefined, true);
  expect(input('Name')).toBeDisabled();
  expect(select('Primary authentication mode').findTrigger().getElement()).toBeDisabled();
  expect(select('Merged API execution role').findTrigger().getElement()).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Add provider' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Add tag' })).toHaveAttribute('aria-disabled', 'true');
  addTag();
  expect(screen.queryByRole('textbox', { name: 'Key' })).not.toBeInTheDocument();
});

const addTag = () => fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));

it.each([
  ['Name', 'Catalog'],
  ['Query depth limit', '0'],
  ['Key', 'stage'],
  ['Value - optional', 'local'],
])('keeps the focused %s field read-only until the pending request finishes', (label, starting) => {
  const { setPending } = open(undefined, {
    name: 'Catalog',
    queryDepthLimit: '0',
    tags: [{ key: 'stage', value: 'local' }],
  });
  const textbox = input(label);
  act(() => {
    textbox.focus();
  });
  setPending(true);
  expect(textbox).toHaveFocus();
  expect(textbox).toBeEnabled();
  expect(textbox).toHaveAttribute('readonly');
  enter(label, 'attempted edit');
  expect(textbox).toHaveValue(starting);

  setPending(false);
  expect(textbox).toHaveFocus();
  expect(textbox).not.toHaveAttribute('readonly');
  enter(label, '3');
  expect(textbox).toHaveValue('3');
});

it('makes pending choices, toggles and row actions unavailable without changing the draft', () => {
  const { setPending } = open(undefined, {
    additional: [{ id: 0, fields: { authenticationType: 'AWS_IAM' } }],
    tags: [{ key: 'stage', value: 'local' }],
  });
  setPending(true);

  for (const label of ['Primary authentication mode', 'Merged API execution role']) {
    const trigger = select(label).findTrigger().getElement();
    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(trigger);
    expect(trigger).not.toHaveAttribute('aria-expanded', 'true');
  }
  const logging = screen.getByRole('checkbox', { name: 'Configure logging' });
  expect(logging).toHaveAttribute('aria-disabled', 'true');
  toggle('Configure logging');
  expect(logging).not.toBeChecked();
  for (const name of ['Add provider', 'Remove provider 1', 'Add tag']) {
    const action = screen.getByRole('button', { name });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(action);
  }
  expect(screen.queryByRole('button', { name: 'Remove tag 1' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('heading', { name: /^Provider / })).toHaveLength(1);
  expect(screen.getAllByRole('textbox', { name: 'Key' })).toHaveLength(1);

  setPending(false);
  choose('Primary authentication mode', 'OPENID_CONNECT');
  expect(input('Issuer')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Remove tag 1' })).toBeEnabled();
});

it('adds and removes tag rows while keeping their data and no extra constraint text', () => {
  const { submit, sent } = open();
  enter('Name', 'Catalog');
  addTag();
  addTag();
  fireEvent.change(textboxAt('Key', 0), { target: { value: 'discard' } });
  fireEvent.change(textboxAt('Key', 1), { target: { value: 'keep' } });
  fireEvent.change(textboxAt('Value - optional', 1), { target: { value: 'value' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag 1' }));
  expect(input('Key')).toHaveValue('keep');
  expect(input('Key')).not.toHaveAccessibleDescription();
  submit();
  expect(sent.mock.lastCall?.[0]).toMatchObject({ tags: { keep: 'value' } });
});

it.each([
  [[{ key: '', value: '' }], 'Enter a key.'],
  [
    [
      { key: 'same', value: '' },
      { key: 'same', value: 'again' },
    ],
    'This key is already used.',
  ],
  [[{ key: 'aws:reserved', value: '' }], 'A key cannot begin with “aws:”.'],
  [[{ key: 'k'.repeat(129), value: '' }], 'A key can have up to 128 characters.'],
  [[{ key: 'key', value: 'v'.repeat(257) }], 'A value can have up to 256 characters.'],
] as const)('reports the shared tag error for %j', (rows, message) => {
  const { submit, sent } = open(undefined, { name: 'Catalog', tags: rows.map((tag) => ({ ...tag })) });
  submit();
  expect(screen.getByText(message)).toBeInTheDocument();
  expect(sent).not.toHaveBeenCalled();
});

it('accepts the tag boundary lengths and the literal empty value', () => {
  const key = 'k'.repeat(128);
  const value = 'v'.repeat(256);
  const { submit, sent } = open(undefined, {
    name: 'Catalog',
    tags: [
      { key, value },
      { key: 'empty', value: '' },
    ],
  });
  submit();
  expect(sent.mock.lastCall?.[0]).toMatchObject({ tags: { [key]: value, empty: '' } });
});

it('limits creation to 50 tag rows and permits editing at capacity', () => {
  const tags = Array.from({ length: 49 }, (_, i) => ({ key: `key-${i}`, value: '' }));
  open(undefined, { tags });
  addTag();
  expect(screen.getByText('You can add up to 50 tags.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add tag' })).toHaveAttribute('aria-disabled', 'true');
  addTag();
  expect(screen.getAllByRole('textbox', { name: 'Key' })).toHaveLength(50);
  expect(textboxAt('Key', 49)).toBeEnabled();
});
