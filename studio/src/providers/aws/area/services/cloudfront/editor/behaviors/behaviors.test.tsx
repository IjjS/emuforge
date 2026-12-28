import type {
  CacheBehavior,
  CacheBehaviors,
  DefaultCacheBehavior,
  EventType,
  Method,
  OriginGroup,
} from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../../lib/aws/request';
import { NOT_IN_LIST } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceOption } from '../../../../components/use-paged-choices';
import type { HeldChoiceSource } from '../../choices/sources';
import { revealError, validationFeedback } from '../distribution/validation-feedback';
import { createOriginGroupsDraft, createOriginsDraft, withReferenceRows } from '../origins';
import { addPathBehavior, counted, MAX_PATH_BEHAVIORS } from './behavior-draft';
import {
  behaviorTargets,
  createDefaultBehaviorDraft,
  createPathBehaviorsDraft,
  defaultBehaviorOutput,
  DefaultBehaviorEditor,
  hasPathBehaviorErrors,
  pathBehaviorsOutput,
  PathBehaviorsEditor,
  validateDefaultBehavior,
  validatePathBehaviors,
  type BehaviorTargets,
  type PathBehaviorsDraft,
} from './index';

const { readChoices, listVersions } = vi.hoisted(() => ({ readChoices: vi.fn(), listVersions: vi.fn() }));

vi.mock(import('../../../../components/lambda-version-list'), async (importOriginal) => ({
  ...(await importOriginal()),
  listFunctionVersionPage: (_endpoint, parent, marker) => listVersions(parent, marker),
}));

vi.mock(import('../../choices/sources'), async (importOriginal) => {
  const actual = await importOriginal();
  const fixture =
    (factory: (endpoint: string | undefined) => HeldChoiceSource, operation?: string) =>
    (endpoint: string | undefined) => {
      const source = factory(endpoint);
      return {
        ...source,
        read: (_at: string, _text: string, token: string | undefined) =>
          readChoices(operation ?? source.operation, token),
      };
    };
  return {
    ...actual,
    cachePolicyChoices: fixture(actual.cachePolicyChoices),
    originRequestPolicyChoices: fixture(actual.originRequestPolicyChoices),
    responseHeadersPolicyChoices: fixture(actual.responseHeadersPolicyChoices),
    keyGroupChoices: fixture(actual.keyGroupChoices),
    liveFunctionChoices: fixture(actual.liveFunctionChoices),
    lambdaFunctionChoices: fixture(actual.lambdaFunctionChoices, 'LambdaListFunctions'),
    encryptionChoices: fixture(actual.encryptionChoices),
    realtimeLogChoices: fixture(actual.realtimeLogChoices),
  };
});

const connection: AreaConnection = { result: undefined, engineOrigin: 'http://127.0.0.1:9111' };
const origin = { Id: 'primary', DomainName: 'example.test' };
const spare = { Id: 'spare', DomainName: 'spare.test' };
const group: OriginGroup = {
  Id: 'failover',
  Members: counted([{ OriginId: 'primary' }, { OriginId: 'spare' }]),
  FailoverCriteria: { StatusCodes: counted([503]) },
};
const origins = createOriginsDraft(counted([origin, spare]));
const groups = createOriginGroupsDraft(counted([group]));
const targets = behaviorTargets(origins, groups);
const UNMANAGED: DefaultCacheBehavior = {
  TargetOriginId: 'primary',
  ViewerProtocolPolicy: 'https-only',
  Compress: false,
  SmoothStreaming: false,
};
const CONFIG: DefaultCacheBehavior = { ...UNMANAGED, CachePolicyId: 'cache-id' };
const FORWARDED = {
  QueryString: true,
  Cookies: { Forward: 'whitelist' as const, WhitelistedNames: counted(['sid']) },
  Headers: counted(['Host']),
  QueryStringCacheKeys: counted(['lang']),
};
const LAMBDA_A = 'arn:aws:lambda:us-east-1:000000000000:function:edge';
const LAMBDA_B = 'arn:aws:lambda:us-east-1:111122223333:function:edge';
const LIVE = 'arn:aws:cloudfront::000000000000:function/viewer';
const LOG = 'arn:aws:cloudfront::000000000000:realtime-log-config/requests';
const CONFLICT = 'Remove the cache policy or clear Forwarded values and all TTLs.';
const NO_POLICY: DefaultCacheBehavior = { ...UNMANAGED, MinTTL: 0 };
const TTL_LABELS = ['Minimum TTL', 'Default TTL', 'Maximum TTL'] as const;
const ENCRYPTION_LABEL = 'Field-level encryption config';
const ENCRYPTION_ID = 'encryption-id';

const FIXTURES: Record<string, ChoiceOption[]> = {
  ListCachePolicies: [
    { value: 'cache-id', label: 'cache-id', description: 'Cached · managed · Policy for tests' },
    { value: 'custom-id', label: 'custom-id', description: 'Own · custom · Policy made for one path' },
  ],
  ListOriginRequestPolicies: [
    { value: 'request-id', label: 'request-id', description: 'Request · custom · Forward headers' },
  ],
  ListResponseHeadersPolicies: [
    { value: 'response-id', label: 'response-id', description: 'Response · managed · Add headers' },
  ],
  ListKeyGroups: [
    { value: 'key-a', label: 'key-a', description: 'First · Public keys' },
    { value: 'key-b', label: 'key-b', description: 'Second · Other public keys' },
  ],
  ListFunctions: [{ value: LIVE, label: LIVE, description: 'viewer · cloudfront-js-2.0' }],
  LambdaListFunctions: [
    { value: LAMBDA_A, label: 'edge', description: `${LAMBDA_A} · python3.12 · Edge function` },
    { value: LAMBDA_B, label: 'edge', description: `${LAMBDA_B} · python3.12 · Other account` },
  ],
  ListFieldLevelEncryptionConfigs: [{ value: ENCRYPTION_ID, label: ENCRYPTION_ID, description: 'Protect fields' }],
  ListRealtimeLogConfigs: [{ value: LOG, label: LOG, description: 'requests · 25%' }],
};

type Context = 'default' | 'path';
interface Fixture {
  /** The editor whose output is saved, and the one shown unless `both` are. */
  context?: Context;
  both?: boolean;
  starting?: DefaultCacheBehavior;
  paths?: CacheBehaviors | undefined;
  pathValidation?: { editing: boolean };
  choices?: BehaviorTargets;
}

function mount({
  context = 'default',
  both = false,
  starting,
  paths,
  pathValidation,
  choices = targets,
}: Fixture = {}) {
  const saved = vi.fn<(value: DefaultCacheBehavior | CacheBehaviors | undefined) => void>();
  function Form({ current }: { current: BehaviorTargets }) {
    const [main, setMain] = useState(() => createDefaultBehaviorDraft(starting));
    const [ordered, setOrdered] = useState(() =>
      createPathBehaviorsDraft(
        paths ?? (context === 'path' && starting ? counted([{ ...starting, PathPattern: '/assets/*' }]) : undefined),
      ),
    );
    const [submitted, setSubmitted] = useState(false);
    const mainErrors = validateDefaultBehavior(main, current);
    const pathErrors = validatePathBehaviors(ordered, current, pathValidation);
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(true);
          if (context === 'default' && Object.keys(mainErrors).length === 0) saved(defaultBehaviorOutput(main));
          if (context === 'path' && !hasPathBehaviorErrors(pathErrors)) saved(pathBehaviorsOutput(ordered));
        }}
      >
        {(both || context === 'default') && (
          <DefaultBehaviorEditor
            draft={main}
            targets={current}
            connection={connection}
            errors={submitted ? mainErrors : undefined}
            onChange={setMain}
          />
        )}
        {(both || context === 'path') && (
          <PathBehaviorsEditor
            draft={ordered}
            targets={current}
            connection={connection}
            errors={submitted ? pathErrors : undefined}
            onChange={setOrdered}
          />
        )}
        <button type="submit">Save changes</button>
      </form>
    );
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (current: BehaviorTargets) => (
    <QueryClientProvider client={client}>
      <Form current={current} />
    </QueryClientProvider>
  );
  const view = render(tree(choices));
  return { saved, setTargets: (current: BehaviorTargets) => view.rerender(tree(current)) };
}

/**
 * Answers a query for a lone class from the document's class index, with the element `querySelector` would find.
 * Cloudscape asks the document for its theme class on each render of a Select, and jsdom walks every node when no
 * element has it, so the cost of many rows grows with the square of their number.
 */
function indexClassQueries() {
  const query = document.querySelector.bind(document);
  vi.spyOn(document, 'querySelector').mockImplementation((selector: string) =>
    /^\.[\w-]+$/.test(selector) ? document.getElementsByClassName(selector.slice(1)).item(0) : query(selector),
  );
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function submit() {
  click('Save changes');
}

function field(label: string, index = 0) {
  const entry = createWrapper(document.body)
    .findAllFormFields()
    .filter((item) => item.findLabel()?.getElement().textContent?.trim() === label)[index];
  if (!entry) throw new Error(`Missing field ${label} (${index})`);
  return entry;
}

function select(label: string, index = 0) {
  const control = createWrapper(field(label, index).getElement()).findSelect();
  if (!control) throw new Error(`Missing select for ${label}`);
  return control;
}

function multi(label: string) {
  const control = createWrapper(field(label).getElement()).findMultiselect();
  if (!control) throw new Error(`Missing multiselect for ${label}`);
  return control;
}

function enter(label: string, value: string, index = 0) {
  const input = createWrapper(field(label, index).getElement()).findInput()?.findNativeInput().getElement();
  if (!input) throw new Error(`Missing input for ${label}`);
  fireEvent.change(input, { target: { value } });
}

function choose(label: string, value: string, index = 0) {
  const control = select(label, index);
  act(() => control.openDropdown());
  act(() => control.selectOptionByValue(value));
}

function chooseMany(label: string, values: readonly string[]) {
  const control = multi(label);
  act(() => control.openDropdown());
  for (const value of values) act(() => control.selectOptionByValue(value));
  act(() => control.closeDropdown());
}

async function chooseHeld(label: string, value: string, index = 0) {
  const control = select(label, index);
  await act(async () => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  await act(async () => control.selectOptionByValue(value));
}

function input(label: string, index = 0) {
  const control = createWrapper(field(label, index).getElement()).findInput();
  if (!control) throw new Error(`Missing input for ${label}`);
  return control.findNativeInput().getElement();
}

function expectChosen(label: string, value: string) {
  expect(select(label).findTrigger().getElement()).toHaveTextContent(value);
}

function expectRefused(saved: ReturnType<typeof mount>['saved']) {
  submit();
  expect(field('Cache policy').findError()?.getElement()).toHaveTextContent(CONFLICT);
  expect(field('Cache policy').findError()?.getElement()).toBeVisible();
  expect(saved).not.toHaveBeenCalled();
}

function expectOptions(label: string, options: readonly string[], multiple = false) {
  const control = multiple ? multi(label) : select(label);
  act(() => control.openDropdown());
  const dropdown = control.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(options.length);
  for (const value of options) {
    const description = dropdown.findOptionByValue(value)?.findDescription()?.getElement();
    expect(description).toHaveTextContent(value === '' ? 'Leaves this setting out of the request.' : /^Sends .+\.$/);
  }
  act(() => control.closeDropdown());
}

function savedBehavior(saved: ReturnType<typeof mount>['saved'], context: Context) {
  const output = saved.mock.lastCall?.[0];
  return (context === 'path' ? (output as CacheBehaviors | undefined)?.Items?.[0] : output) as
    DefaultCacheBehavior | undefined;
}

function openStructureFields() {
  click('Set allowed methods');
  click('Set cached methods');
  click('Set forwarded values');
  choose('Forward query strings', 'true');
  choose('Cookie forwarding', 'whitelist');
  choose('Trusted signers', 'true');
  choose('Trusted key groups', 'true');
  click('Add signer');
  click('Add key group');
  click('Add CloudFront function');
  click('Add Lambda function');
}

function addForwarding() {
  click('Set forwarded values');
  choose('Forward query strings', 'false');
  choose('Cookie forwarding', 'none');
}

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'OPTIONS', 'DELETE'];
const EVENTS: EventType[] = ['viewer-request', 'viewer-response', 'origin-request', 'origin-response'];

beforeEach(() => {
  readChoices.mockReset().mockImplementation(async (operation) => ({
    items: FIXTURES[operation as string] ?? [],
  }));
  listVersions.mockReset().mockImplementation(async (parent: string) => ({
    Versions: [{ FunctionArn: `${parent}:1`, Version: '1', Description: 'First published version' }],
  }));
});

describe.each(['default', 'path'] as const)('%s behavior', (context) => {
  function openPath(edit: boolean) {
    if (context !== 'path') return;
    click(edit ? 'Path behavior 1' : 'Add path behavior');
  }

  it('shows a stored empty field-level encryption config as Not set and preserves it when saving', () => {
    const starting = { ...CONFIG, FieldLevelEncryptionId: '' };
    const { saved } = mount({ context, starting });
    openPath(true);

    const trigger = select('Field-level encryption config').findTrigger().getElement();
    expect(trigger).toHaveTextContent('Not set');
    expect(trigger).toHaveTextContent('Leaves this setting out of the request.');
    submit();
    expect(savedBehavior(saved, context)?.FieldLevelEncryptionId).toBe('');

    choose('Compress', 'true');
    submit();
    expect(savedBehavior(saved, context)).toMatchObject({ FieldLevelEncryptionId: '', Compress: true });
  });

  it.each([
    ['empty', { ...CONFIG, FieldLevelEncryptionId: '' }],
    ['absent', CONFIG],
  ] as const)(
    'restores the %s encryption setting after choosing a config and returning to Not set',
    async (_, starting) => {
      const { saved } = mount({ context, starting });
      openPath(true);
      const trigger = select(ENCRYPTION_LABEL).findTrigger().getElement();
      const expected = context === 'path' ? { ...starting, PathPattern: '/assets/*' } : starting;
      expect(trigger).toHaveTextContent('Not set');

      await chooseHeld(ENCRYPTION_LABEL, ENCRYPTION_ID);
      expect(trigger).toHaveTextContent(ENCRYPTION_ID);
      submit();
      expect(savedBehavior(saved, context)).toStrictEqual({ ...expected, FieldLevelEncryptionId: ENCRYPTION_ID });

      await chooseHeld(ENCRYPTION_LABEL, '');
      expect(trigger).toHaveTextContent('Not set');
      submit();
      expect(savedBehavior(saved, context)).toStrictEqual(expected);
    },
  );

  it('omits a stored nonempty encryption ID when deliberately cleared', async () => {
    const { saved } = mount({ context, starting: { ...CONFIG, FieldLevelEncryptionId: ENCRYPTION_ID } });
    openPath(true);
    const trigger = select(ENCRYPTION_LABEL).findTrigger().getElement();
    expect(trigger).toHaveTextContent(ENCRYPTION_ID);

    await chooseHeld(ENCRYPTION_LABEL, '');
    expect(trigger).toHaveTextContent('Not set');
    submit();
    expect(savedBehavior(saved, context)).toStrictEqual(
      context === 'path' ? { ...CONFIG, PathPattern: '/assets/*' } : CONFIG,
    );
  });

  it.each([false, true])('offers the same required and optional fields and option descriptions (edit=%s)', (edit) => {
    mount({ context, ...(edit ? { starting: CONFIG } : {}) });
    openPath(edit);
    openStructureFields();

    expect(screen.queryByRole('textbox', { name: 'Path pattern' }) !== null).toBe(context === 'path');
    for (const label of [
      'Target origin or origin group',
      'Cache policy',
      'Origin request policy',
      'Response headers policy',
      'Minimum TTL',
      'Default TTL',
      'Maximum TTL',
      'LIVE function 1',
      'Key group 1',
      'Lambda function 1',
      'Published version 1',
      'Field-level encryption config',
      'Realtime log config',
      'Cookie names',
      'Header names',
      'Query string keys',
      'Signer 1',
    ])
      expect(field(label).getElement()).toBeVisible();
    for (const label of [
      'Quantity',
      'Items',
      'TargetOriginId',
      'Function ARN',
      'Lambda function ARN',
      'Caller reference',
    ]) {
      expect(screen.queryByText(label, { exact: true })).toBeNull();
    }

    expectOptions('Viewer protocol policy', ['allow-all', 'https-only', 'redirect-to-https']);
    for (const label of ['Allowed methods', 'Cached methods']) expectOptions(label, METHODS, true);
    for (const label of [
      'Compress',
      'Smooth streaming',
      'gRPC',
      'Trusted signers',
      'Trusted key groups',
      'Include body 1',
    ]) {
      expectOptions(label, ['', 'true', 'false']);
    }
    expectOptions('Forward query strings', ['true', 'false']);
    expectOptions('Cookie forwarding', ['none', 'all', 'whitelist']);
    expectOptions('CloudFront function event 1', EVENTS.slice(0, 2));
    expectOptions('Lambda function event 1', EVENTS);
  });

  it('shows specific required messages and blocks submitting incomplete fields', () => {
    const { saved } = mount({ context });
    openPath(false);
    click('Set forwarded values');
    click('Add CloudFront function');
    click('Add Lambda function');
    submit();
    for (const message of [
      'Choose a target origin or origin group.',
      'Choose a viewer protocol policy.',
      'Enter a minimum TTL when no cache policy is selected.',
      'Choose whether to forward query strings.',
      'Choose a cookie forwarding mode.',
      'Choose a LIVE function.',
      'Choose a CloudFront function event.',
      'Choose a Lambda function.',
      'Choose a Lambda function event.',
    ])
      expect(screen.getByText(message)).toBeVisible();
    expect(screen.queryByText('Enter a path pattern.') !== null).toBe(context === 'path');
    expect(saved).not.toHaveBeenCalled();
  });

  it('explains the no-policy fields before submission without changing validation or output', async () => {
    const { saved } = mount({ context });
    openPath(false);
    if (context === 'path') enter('Path pattern', '*.jpg');
    choose('Target origin or origin group', 'primary');
    choose('Viewer protocol policy', 'allow-all');
    const guidance = /^Without a cache policy, enter a Minimum TTL and configure Forwarded values\./;
    expect(screen.getByText(guidance)).toBeVisible();
    expect(screen.getByText(guidance)).toHaveTextContent(
      'Choose a value for Forward query strings and a Cookie forwarding mode.',
    );
    expect(screen.queryByText('Enter a minimum TTL when no cache policy is selected.')).toBeNull();
    expect(saved).not.toHaveBeenCalled();

    await chooseHeld('Cache policy', 'cache-id');
    expect(screen.queryByText(guidance)).toBeNull();
    await chooseHeld('Cache policy', '');
    expect(screen.getByText(guidance)).toBeVisible();

    enter('Minimum TTL', '0');
    const expected = {
      ...(context === 'path' ? { PathPattern: '*.jpg' } : {}),
      TargetOriginId: 'primary',
      ViewerProtocolPolicy: 'allow-all',
      MinTTL: 0,
    };
    submit();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(savedBehavior(saved, context)).toStrictEqual(expected);

    addForwarding();
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(savedBehavior(saved, context)).toStrictEqual({
      ...expected,
      ForwardedValues: { QueryString: false, Cookies: { Forward: 'none' } },
    });
  });

  it.each([
    [
      'absent signer Items and empty key group Items',
      { Enabled: false, Quantity: 0 },
      { Enabled: false, ...counted([]) },
    ],
    [
      'empty signer Items and absent key group Items',
      { Enabled: false, ...counted([]) },
      { Enabled: false, Quantity: 0 },
    ],
  ] as const)('restores %s when trust returns to disabled', async (_, signers, keyGroups) => {
    const starting = { ...CONFIG, TrustedSigners: signers, TrustedKeyGroups: keyGroups };
    const { saved } = mount({ context, starting });
    openPath(true);

    choose('Trusted signers', 'true');
    click('Add signer');
    enter('Signer 1', 'self');
    choose('Trusted key groups', 'true');
    click('Add key group');
    await chooseHeld('Key group 1', 'key-a');
    choose('Trusted signers', 'false');
    choose('Trusted key groups', 'false');
    submit();

    const expected = context === 'path' ? { ...starting, PathPattern: '/assets/*' } : starting;
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved.mock.lastCall?.[0]).toStrictEqual(context === 'path' ? counted([expected]) : expected);

    choose('Compress', 'true');
    choose('Trusted signers', '');
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(savedBehavior(saved, context)).toStrictEqual({
      ...CONFIG,
      ...(context === 'path' ? { PathPattern: '/assets/*' } : {}),
      Compress: true,
      TrustedKeyGroups: keyGroups,
    });
  });

  it('sends zero entries when disabling trust that started enabled', () => {
    const { saved } = mount({
      context,
      starting: {
        ...CONFIG,
        TrustedSigners: { Enabled: true, ...counted(['self']) },
        TrustedKeyGroups: { Enabled: true, ...counted(['key-a']) },
      },
    });
    openPath(true);
    choose('Trusted signers', 'false');
    choose('Trusted key groups', 'false');
    submit();
    expect(savedBehavior(saved, context)).toStrictEqual({
      ...CONFIG,
      ...(context === 'path' ? { PathPattern: '/assets/*' } : {}),
      TrustedSigners: { Enabled: false, ...counted([]) },
      TrustedKeyGroups: { Enabled: false, ...counted([]) },
    });
  });

  it('omits unset structures on create', async () => {
    const { saved } = mount({ context });
    openPath(false);
    if (context === 'path') enter('Path pattern', '*.jpg');
    choose('Target origin or origin group', 'primary');
    choose('Viewer protocol policy', 'allow-all');
    await chooseHeld('Cache policy', 'cache-id');
    const expected = {
      ...(context === 'path' ? { PathPattern: '*.jpg' } : {}),
      TargetOriginId: 'primary',
      ViewerProtocolPolicy: 'allow-all',
      CachePolicyId: 'cache-id',
    };
    submit();
    expect(savedBehavior(saved, context)).toStrictEqual(expected);

    await chooseHeld(ENCRYPTION_LABEL, ENCRYPTION_ID);
    expect(select(ENCRYPTION_LABEL).findTrigger().getElement()).toHaveTextContent(ENCRYPTION_ID);
    await chooseHeld(ENCRYPTION_LABEL, '');
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(savedBehavior(saved, context)).not.toHaveProperty('FieldLevelEncryptionId');

    for (const label of ['Trusted signers', 'Trusted key groups']) {
      choose(label, 'true');
      choose(label, 'false');
    }
    submit();
    expect(saved).toHaveBeenCalledTimes(3);
    expect(savedBehavior(saved, context)).toStrictEqual({
      ...expected,
      TrustedSigners: { Enabled: false, ...counted([]) },
      TrustedKeyGroups: { Enabled: false, ...counted([]) },
    });

    choose('Trusted signers', '');
    choose('Trusted key groups', '');
    submit();
    expect(saved).toHaveBeenCalledTimes(4);
    expect(savedBehavior(saved, context)).toStrictEqual(expected);
  });

  it('omits cleared settings with their children', () => {
    const { saved } = mount({
      context,
      starting: {
        ...CONFIG,
        ForwardedValues: FORWARDED,
        AllowedMethods: { ...counted(['GET']), CachedMethods: counted(['OPTIONS']) },
        GrpcConfig: { Enabled: false },
      },
    });
    openPath(true);
    const allowedMethods = field('Allowed methods').getElement();
    const clearAllowed = screen.getByRole('button', { name: 'Clear allowed methods' });
    const cachedMethods = field('Cached methods').getElement();
    const clearCached = screen.getByRole('button', { name: 'Clear cached methods' });
    expect(allowedMethods.compareDocumentPosition(clearAllowed)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(clearAllowed.compareDocumentPosition(cachedMethods)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(cachedMethods.compareDocumentPosition(clearCached)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const addHeader = screen.getByRole('button', { name: 'Add header name' });
    const clearForwarded = screen.getByRole('button', { name: 'Clear forwarded values' });
    expect(addHeader.compareDocumentPosition(clearForwarded)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(clearForwarded);
    click('Clear allowed methods');
    choose('gRPC', '');
    submit();
    expect(savedBehavior(saved, context)).toStrictEqual({
      ...CONFIG,
      ...(context === 'path' ? { PathPattern: '/assets/*' } : {}),
    });
  });

  function stored(value: DefaultCacheBehavior) {
    return context === 'path' ? { ...value, PathPattern: '/assets/*' } : value;
  }

  it('places the cache policy after the other held choices, directly before forwarding and the TTLs', () => {
    mount({ context, starting: { ...CONFIG, ForwardedValues: FORWARDED } });
    openPath(true);
    const labels = createWrapper(document.body)
      .findAllFormFields()
      .map((item) => item.findLabel()?.getElement().textContent?.trim());
    const at = labels.indexOf('Cache policy');
    expect(labels.slice(at - 1, at + 2)).toStrictEqual([
      'Realtime log config',
      'Cache policy',
      'Forward query strings',
    ]);
    expect(labels.indexOf('Minimum TTL')).toBeGreaterThan(at);
  });

  it('refuses a custom cache policy with forwarding and keeps both choices', async () => {
    const { saved } = mount({ context });
    openPath(false);
    if (context === 'path') enter('Path pattern', '/static/*');
    choose('Target origin or origin group', 'primary');
    choose('Viewer protocol policy', 'https-only');
    await chooseHeld('Cache policy', 'custom-id');
    click('Set forwarded values');
    choose('Forward query strings', 'true');
    choose('Cookie forwarding', 'all');
    expect(field('Cache policy').findError()).toBeNull();

    expectRefused(saved);
    expectChosen('Cache policy', 'custom-id');
    expectChosen('Forward query strings', 'true');
    expectChosen('Cookie forwarding', 'all');
  });

  it('refuses a cache policy chosen after forwarding neither query strings nor cookies', async () => {
    const { saved } = mount({ context, starting: NO_POLICY });
    openPath(true);
    enter('Minimum TTL', '');
    addForwarding();
    await chooseHeld('Cache policy', 'cache-id');

    expectRefused(saved);
    expectChosen('Cache policy', 'cache-id');
    expectChosen('Forward query strings', 'false');
    expectChosen('Cookie forwarding', 'none');
  });

  it.each(TTL_LABELS.flatMap((label) => [[label, '0'] as const, [label, '60'] as const]))(
    'refuses a cache policy with only %s %s',
    (label, value) => {
      const { saved } = mount({ context, starting: CONFIG });
      openPath(true);
      enter(label, value);

      expectRefused(saved);
      expectChosen('Cache policy', 'cache-id');
      for (const each of TTL_LABELS) expect(input(each)).toHaveDisplayValue(each === label ? value : '');
    },
  );

  it('refuses until forwarding and every TTL beside the cache policy are cleared', () => {
    const { saved } = mount({ context, starting: CONFIG });
    openPath(true);
    addForwarding();
    enter('Minimum TTL', '0');
    enter('Default TTL', '60');
    enter('Maximum TTL', '120');

    expectRefused(saved);
    click('Clear forwarded values');
    expectRefused(saved);
    enter('Minimum TTL', '');
    expectRefused(saved);
    enter('Default TTL', '');
    expectRefused(saved);
    enter('Maximum TTL', '');
    expect(field('Cache policy').findError()).toBeNull();
    submit();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(savedBehavior(saved, context)).toStrictEqual(stored(CONFIG));
  });

  it('keeps the TTL and forwarding checks after the cache policy is removed', async () => {
    const { saved } = mount({ context, starting: CONFIG });
    openPath(true);
    click('Set forwarded values');
    expectRefused(saved);

    await chooseHeld('Cache policy', '');
    submit();
    expect(field('Cache policy').findError()).toBeNull();
    expect(field('Minimum TTL').findError()?.getElement()).toHaveTextContent(
      'Enter a minimum TTL when no cache policy is selected.',
    );
    expect(field('Forward query strings').findError()?.getElement()).toHaveTextContent(
      'Choose whether to forward query strings.',
    );
    expect(field('Cookie forwarding').findError()?.getElement()).toHaveTextContent('Choose a cookie forwarding mode.');

    choose('Forward query strings', 'true');
    choose('Cookie forwarding', 'whitelist');
    click('Add cookie name');
    enter('Minimum TTL', '-1');
    submit();
    expect(field('Minimum TTL').findError()?.getElement()).toHaveTextContent('Enter a nonnegative whole number.');
    expect(field('Cookie name 1').findError()?.getElement()).toHaveTextContent('Fill in this entry or remove it.');

    enter('Cookie name 1', 'sid');
    enter('Minimum TTL', '90');
    enter('Default TTL', '60');
    enter('Maximum TTL', '30');
    submit();
    expect(field('Default TTL').findError()?.getElement()).toHaveTextContent(
      'Default TTL must be greater than or equal to Minimum TTL.',
    );
    expect(field('Maximum TTL').findError()?.getElement()).toHaveTextContent(
      'Maximum TTL must be greater than or equal to Default TTL.',
    );
    expect(saved).not.toHaveBeenCalled();

    enter('Minimum TTL', '0');
    enter('Maximum TTL', '120');
    submit();
    const expected = {
      ...stored(UNMANAGED),
      MinTTL: 0,
      ForwardedValues: {
        QueryString: true,
        Cookies: { Forward: 'whitelist', WhitelistedNames: counted(['sid']) },
      },
    };
    expect(saved).toHaveBeenCalledTimes(1);
    expect(savedBehavior(saved, context)).toStrictEqual({ ...expected, DefaultTTL: 60, MaxTTL: 120 });

    enter('Default TTL', '');
    enter('Maximum TTL', '');
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(savedBehavior(saved, context)).toStrictEqual(expected);
  });

  const EXTERNAL_REST = {
    ...UNMANAGED,
    AllowedMethods: { ...counted(['GET', 'GET'] as Method[]), CachedMethods: counted(['OPTIONS'] as Method[]) },
    OriginRequestPolicyId: 'external-request',
    FunctionAssociations: { Quantity: 0 },
  };
  const EXTERNAL = {
    ...EXTERNAL_REST,
    ForwardedValues: { ...FORWARDED, Cookies: { ...FORWARDED.Cookies, Forward: 'none' as const } },
  };

  function expectExternalKept(saved: ReturnType<typeof mount>['saved']) {
    expect(saved).toHaveBeenCalledTimes(1);
    const output = savedBehavior(saved, context);
    expect(output).toStrictEqual(stored({ ...EXTERNAL, MinTTL: 0, SmoothStreaming: true }));
    expect(output?.ForwardedValues).toBe(EXTERNAL.ForwardedValues);
    expect(output?.AllowedMethods).toBe(EXTERNAL.AllowedMethods);
    expect(output?.FunctionAssociations).toBe(EXTERNAL.FunctionAssociations);
  }

  it('shows a stored cache policy with forwarding through refusal and keeps the rest once the policy is removed', async () => {
    const { saved } = mount({ context, starting: { ...EXTERNAL, CachePolicyId: 'external-cache' } });
    openPath(true);
    choose('Smooth streaming', 'true');

    expectRefused(saved);
    expectChosen('Cache policy', 'external-cache');
    expectChosen('Forward query strings', 'true');
    expectChosen('Cookie forwarding', 'none');
    expect(input('Query string key 1')).toHaveValue('lang');
    expect(input('Header name 1')).toHaveValue('Host');

    await chooseHeld('Cache policy', '');
    enter('Minimum TTL', '0');
    submit();
    expectExternalKept(saved);
  });

  it('shows stored TTLs beside a cache policy through refusal and omits them once cleared', () => {
    const kept = { ...EXTERNAL_REST, CachePolicyId: 'external-cache' };
    const { saved } = mount({ context, starting: { ...kept, MinTTL: 0, DefaultTTL: 60, MaxTTL: 120 } });
    openPath(true);
    const expectValues = () => {
      expectChosen('Cache policy', 'external-cache');
      expect(TTL_LABELS.map((label) => input(label).value)).toStrictEqual(['0', '60', '120']);
    };
    expectValues();
    expectRefused(saved);
    expectValues();

    for (const label of TTL_LABELS) enter(label, '');
    submit();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(savedBehavior(saved, context)).toStrictEqual(stored(kept));
  });

  it('retains compatible external forwarding, duplicate values and untouched empty wrappers', () => {
    const { saved } = mount({ context, starting: { ...EXTERNAL, MinTTL: 0 } });
    openPath(true);
    choose('Smooth streaming', 'true');
    submit();
    expectExternalKept(saved);
  });
});

describe('stored cache policy', () => {
  const STORED = 'stored-id';

  function deferred() {
    let resolve!: (page: { items: ChoiceOption[]; next?: string }) => void;
    const promise = new Promise((settle) => {
      resolve = settle;
    });
    return { promise, resolve };
  }

  function policy(value: string, description: string): ChoiceOption {
    return { value, label: value, description };
  }

  function trigger(index = 0) {
    return select('Cache policy', index).findTrigger().getElement();
  }

  function loadMoreButton(index: number) {
    const footer = select('Cache policy', index).findDropdownFooter()?.getElement();
    return footer && createWrapper(footer).findButton()?.getElement();
  }

  function policyReads() {
    return readChoices.mock.calls.filter(([operation]) => operation === 'ListCachePolicies').map(([, token]) => token);
  }

  it('describes managed and later custom choices before opening and reads each opening afresh', async () => {
    let version = 'loaded';
    // Every page answers at once, and the custom policy is on the last of them.
    const later = ['custom:', 'custom:second', 'custom:third', 'custom:fourth'];
    readChoices.mockImplementation(async (_operation, token: string | undefined) => {
      const page = token === undefined ? 0 : later.indexOf(token) + 1;
      if (page === later.length) return { items: [policy('custom-id', `Own · custom · ${version}`)] };
      const item = page === 0 ? policy('cache-id', `Cached · managed · ${version}`) : policy(`other-${page}`, 'Other');
      return { items: [item], next: later[page] };
    });
    mount({
      both: true,
      starting: CONFIG,
      paths: counted([{ ...CONFIG, PathPattern: '/static/*', CachePolicyId: 'custom-id' }]),
    });
    click('Path behavior 1');
    await waitFor(() => expect(trigger(1)).toHaveTextContent('Own · custom · loaded'));
    expect(trigger(1)).toHaveTextContent('custom-id');
    expect(trigger(0)).toHaveTextContent('cache-id');
    expect(trigger(0)).toHaveTextContent('Cached · managed · loaded');
    // Both behaviors share one lookup.
    expect(policyReads()).toStrictEqual([undefined, ...later]);

    for (const [index, id, name] of [
      [0, 'cache-id', 'Cached · managed'],
      [1, 'custom-id', 'Own · custom'],
    ] as const) {
      for (const opening of ['first', 'second']) {
        version = `${opening} opening ${index}`;
        const before = policyReads().length;
        const control = select('Cache policy', index);
        await act(async () => control.openDropdown());
        for (const page of index === 1 ? later.keys() : []) {
          const shown = page === 0 ? 'cache-id' : `other-${page}`;
          await waitFor(() => expect(control.findDropdown().findOptionByValue(shown)).not.toBeNull());
          await waitFor(() => expect(loadMoreButton(index)).toHaveAccessibleName('Load more'));
          act(() => loadMoreButton(index)?.click());
        }
        await waitFor(() =>
          expect(control.findDropdown().findOptionByValue(id)?.findDescription()?.getElement()).toHaveTextContent(
            `${name} · ${version}`,
          ),
        );
        expect(trigger(index)).toHaveTextContent(`${name} · ${version}`);
        expect(policyReads().slice(before)).toStrictEqual(index === 1 ? [undefined, ...later] : [undefined]);
        await act(async () => control.closeDropdown());
      }
    }
  });

  describe.each(['default', 'path'] as const)('%s behavior', (context) => {
    const starting = { ...CONFIG, CachePolicyId: STORED };

    function open() {
      const view = mount({ context, starting });
      if (context === 'path') click('Path behavior 1');
      return view;
    }

    it('marks a policy missing from the whole list until it is replaced', async () => {
      const { saved } = open();
      await waitFor(() => expect(trigger()).toHaveTextContent(NOT_IN_LIST));
      expect(trigger()).toHaveTextContent(STORED);
      choose('Compress', 'true');
      submit();
      expect(savedBehavior(saved, context)).toMatchObject({ CachePolicyId: STORED, Compress: true });
      expect(trigger()).toHaveTextContent(NOT_IN_LIST);

      await chooseHeld('Cache policy', 'custom-id');
      expect(trigger()).toHaveTextContent('Own · custom · Policy made for one path');
      expect(trigger()).not.toHaveTextContent(NOT_IN_LIST);
      submit();
      expect(savedBehavior(saved, context)).toMatchObject({ CachePolicyId: 'custom-id' });
    });

    it.each([
      ['first', []],
      ['later', [{ items: FIXTURES.ListCachePolicies, next: 'custom:' }]],
    ])('keeps the ID and offers Retry when the %s page fails', async (_page, pages) => {
      for (const page of pages) readChoices.mockResolvedValueOnce(page);
      readChoices
        .mockRejectedValueOnce(new RequestError({ kind: 'other', operation: 'ListCachePolicies', code: 'Unavailable' }))
        .mockResolvedValueOnce({ items: [policy(STORED, 'Found · custom · After retry')] });
      const { saved } = open();
      const retry = await screen.findByRole('button', { name: 'Retry' });
      expect(field('Cache policy').getElement()).toContainElement(retry);
      expect(screen.getByText('The cache policies could not be read')).toBeVisible();
      expect(trigger()).toHaveTextContent(STORED);
      expect(trigger()).not.toHaveTextContent(NOT_IN_LIST);

      fireEvent.click(retry);
      await waitFor(() => expect(trigger()).toHaveTextContent('Found · custom · After retry'));
      expect(trigger()).toHaveTextContent(STORED);
      expect(trigger()).toHaveFocus();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      const failed = pages.length === 0 ? undefined : 'custom:';
      expect(policyReads()).toStrictEqual([...pages.map(() => undefined), failed, failed]);
      submit();
      expect(savedBehavior(saved, context)?.CachePolicyId).toBe(STORED);
    });

    it.each([
      ['a replacement', 'custom-id', 'Own · custom · Policy made for one path'],
      ['a clear', '', 'Not set'],
    ])('keeps %s made while the first lookup is pending', async (_change, value, shown) => {
      const lookup = deferred();
      readChoices.mockReturnValueOnce(lookup.promise);
      const { saved } = mount({
        context,
        both: true,
        starting,
        paths: counted([{ ...starting, PathPattern: '/assets/*' }]),
      });
      click('Path behavior 1');
      const [edited, untouched] = context === 'default' ? [0, 1] : [1, 0];
      expect(trigger(edited)).toHaveTextContent(STORED);
      await chooseHeld('Cache policy', value, edited);
      expect(trigger(edited)).toHaveTextContent(shown);
      expect(trigger(untouched)).not.toHaveTextContent('Late');

      await act(async () =>
        lookup.resolve({
          items: [policy(STORED, 'Late · custom · Stored'), policy('custom-id', 'Late · custom · Replacement')],
        }),
      );
      // The other behavior still holds the stored policy, so its description shows that the late page has arrived.
      await waitFor(() => expect(trigger(untouched)).toHaveTextContent('Late · custom · Stored'));
      expect(trigger(edited)).toHaveTextContent(shown);
      expect(trigger(edited)).not.toHaveTextContent(STORED);
      expect(trigger(edited)).not.toHaveTextContent('Late');
      if (value === '') enter('Minimum TTL', '0', edited);
      submit();
      expect(savedBehavior(saved, context)?.CachePolicyId).toBe(value === '' ? undefined : value);
    });
  });
});

describe('path precedence and targets', () => {
  const first: CacheBehavior = { ...CONFIG, PathPattern: '/first/*', TargetOriginId: 'failover' };
  const second: CacheBehavior = { ...CONFIG, PathPattern: '/second/*', TargetOriginId: 'spare' };

  it.each([
    ['no opening CacheBehaviors', undefined],
    ['an opening path row', counted([first])],
  ] as const)('requires explicit flags on a new Edit row with %s', (_name, paths) => {
    const index = paths?.Quantity ?? 0;
    const { saved } = mount({ context: 'path', paths, pathValidation: { editing: true } });
    if (paths) click('Path behavior 1');
    click('Add path behavior');
    enter('Path pattern', '/new/*', index);
    choose('Target origin or origin group', 'primary', index);
    choose('Viewer protocol policy', 'https-only', index);
    enter('Minimum TTL', '0', index);

    submit();
    expect(field('Compress', index).findError()?.getElement()).toHaveTextContent('Choose a compression setting.');
    expect(field('Smooth streaming', index).findError()?.getElement()).toHaveTextContent(
      'Choose a smooth streaming setting.',
    );
    expect(saved).not.toHaveBeenCalled();

    choose('Compress', 'false', index);
    submit();
    expect(field('Compress', index).findError()).toBeNull();
    expect(field('Smooth streaming', index).findError()?.getElement()).toHaveTextContent(
      'Choose a smooth streaming setting.',
    );
    expect(saved).not.toHaveBeenCalled();

    choose('Smooth streaming', 'false', index);
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith(
      counted([
        ...(paths?.Items ?? []),
        {
          PathPattern: '/new/*',
          TargetOriginId: 'primary',
          ViewerProtocolPolicy: 'https-only',
          MinTTL: 0,
          Compress: false,
          SmoothStreaming: false,
        },
      ]),
    );
  });

  it('validates each existing path row during Edit when one flag is unset', () => {
    const { saved } = mount({ context: 'path', paths: counted([first, second]), pathValidation: { editing: true } });
    click('Path behavior 1');
    click('Path behavior 2');
    choose('Compress', '', 0);
    choose('Smooth streaming', '', 1);
    submit();
    expect(field('Compress', 0).findError()?.getElement()).toHaveTextContent('Choose a compression setting.');
    expect(field('Smooth streaming', 0).findError()).toBeNull();
    expect(field('Compress', 1).findError()).toBeNull();
    expect(field('Smooth streaming', 1).findError()?.getElement()).toHaveTextContent(
      'Choose a smooth streaming setting.',
    );
    expect(saved).not.toHaveBeenCalled();

    choose('Compress', 'false', 0);
    choose('Smooth streaming', 'false', 1);
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith(counted([first, second]));
  });

  it('keeps focus for continued typing after a blocked save reveals the collapsed path row', async () => {
    const { saved } = mount({ context: 'path', paths: counted([first, second]) });
    const section = screen.getByRole('button', { name: 'Path behavior 1' });
    const other = screen.getByRole('button', { name: 'Path behavior 2' });
    click('Path behavior 1');
    enter('Path pattern', '');
    click('Path behavior 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    expect(other).toHaveAttribute('aria-expanded', 'false');

    submit();
    expect(saved).not.toHaveBeenCalled();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(other).toHaveAttribute('aria-expanded', 'false');
    expect(field('Path pattern').findError()?.getElement()).toHaveTextContent('Enter a path pattern.');

    const pattern = within(screen.getByRole('group', { name: 'Path behavior 1' })).getByRole('textbox', {
      name: 'Path pattern',
    });
    pattern.focus();
    const user = userEvent.setup();
    await user.keyboard('/');
    expect(field('Path pattern').findError()).toBeNull();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(pattern).toHaveFocus();
    await user.keyboard('repaired/*');
    expect(pattern).toHaveValue('/repaired/*');
    expect(pattern).toHaveFocus();

    click('Path behavior 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    expect(other).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith(counted([{ ...first, PathPattern: '/repaired/*' }, second]));
  });

  it('moves path rows without changing their settings', () => {
    const { saved } = mount({ context: 'path', paths: counted([first, second]) });
    click('Path behavior 2');
    click('Move behavior 2 up');
    submit();
    expect(saved).toHaveBeenLastCalledWith(counted([second, first]));
  });

  it('restores each reordered path row to its own starting encryption setting', async () => {
    const empty = { ...first, FieldLevelEncryptionId: '' };
    const { saved } = mount({ context: 'path', paths: counted([empty, second]) });
    click('Path behavior 1');
    click('Path behavior 2');
    await chooseHeld(ENCRYPTION_LABEL, ENCRYPTION_ID, 0);
    await chooseHeld(ENCRYPTION_LABEL, ENCRYPTION_ID, 1);
    click('Move behavior 1 down');
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(
      counted([
        { ...second, FieldLevelEncryptionId: ENCRYPTION_ID },
        { ...empty, FieldLevelEncryptionId: ENCRYPTION_ID },
      ]),
    );

    await chooseHeld(ENCRYPTION_LABEL, '', 0);
    await chooseHeld(ENCRYPTION_LABEL, '', 1);
    submit();
    expect(saved.mock.lastCall?.[0]).toStrictEqual(counted([second, empty]));
  });

  it('accepts 74 backed rows and prevents a 75th', () => {
    const rows = Array.from({ length: MAX_PATH_BEHAVIORS }, (_, index) => ({ ...CONFIG, PathPattern: `/${index}` }));
    const draft = createPathBehaviorsDraft(counted(rows));
    expect(hasPathBehaviorErrors(validatePathBehaviors(draft, targets))).toBe(false);
    expect(pathBehaviorsOutput(draft)).toEqual(counted(rows));
    expect(addPathBehavior(draft)).toBe(draft);
    const tooMany: PathBehaviorsDraft = createPathBehaviorsDraft(
      counted([...rows, { ...CONFIG, PathPattern: '/extra' }]),
    );
    expect(validatePathBehaviors(tooMany, targets).list).toBe('Use at most 74 path behaviors.');
    indexClassQueries();
    mount({ context: 'path', paths: counted(rows) });
    expect(screen.getByRole('button', { name: 'Add path behavior' })).toBeDisabled();
  });

  it('locks the target until an origin or group is entered', () => {
    mount({ choices: behaviorTargets(createOriginsDraft(), createOriginGroupsDraft()) });
    expect(screen.getByText('Choose an origin or origin group first.')).toBeVisible();
    expect(select('Target origin or origin group').findTrigger().getElement()).toBeDisabled();
  });

  it('describes current origins and groups and sends the selected ID', () => {
    const { saved } = mount({ starting: CONFIG });
    const control = select('Target origin or origin group');
    expect(control.findTrigger().getElement()).toHaveTextContent('primary');
    expect(control.findTrigger().getElement()).toHaveTextContent('example.test');
    act(() => control.openDropdown());
    expect(control.findDropdown().findOptionByValue('failover')?.findDescription()?.getElement()).toHaveTextContent(
      'primary → spare',
    );
    act(() => control.selectOptionByValue('failover'));
    submit();
    expect(saved).toHaveBeenLastCalledWith({ ...CONFIG, TargetOriginId: 'failover' });
  });

  it('clears the path target on a group rename and restores it when the starting ID returns', () => {
    const { saved, setTargets } = mount({ context: 'path', paths: counted([first, second]) });
    const section = screen.getByRole('button', { name: 'Path behavior 1' });
    const other = screen.getByRole('button', { name: 'Path behavior 2' });
    click('Path behavior 1');
    const trigger = select('Target origin or origin group', 0).findTrigger().getElement();
    expect(trigger).toHaveTextContent('failover');
    click('Path behavior 1');
    click('Path behavior 2');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    expect(other).toHaveAttribute('aria-expanded', 'true');

    const renamed = withReferenceRows(
      groups,
      groups.rows.map((row) => ({ ...row, group: { ...row.group, Id: 'renamed-group' } })),
      ({ group }) => group.Id,
    );
    setTargets(behaviorTargets(origins, renamed));
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(other).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveTextContent(/^Choose a target$/);
    expect(screen.getByText('Choose a replacement target for this behavior.')).toBeVisible();
    expect(select('Target origin or origin group', 1).findTrigger().getElement()).toHaveTextContent('spare');
    submit();
    expect(saved).not.toHaveBeenCalled();

    setTargets(
      behaviorTargets(
        origins,
        withReferenceRows(renamed, groups.rows, ({ group }) => group.Id),
      ),
    );
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(other).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveTextContent('failover');
    expect(trigger).toHaveTextContent('primary → spare');
    expect(screen.queryByText('Choose a replacement target for this behavior.')).toBeNull();
    submit();
    expect(saved).toHaveBeenLastCalledWith(counted([first, second]));
  });

  it('keeps only the removed group target flagged in the path behaviors until replaced', () => {
    const missing = { ...second, PathPattern: '/external/*', TargetOriginId: 'external' };
    const { saved, setTargets } = mount({ context: 'path', paths: counted([first, second, missing]) });
    const section = screen.getByRole('button', { name: 'Path behavior 1' });
    click('Path behavior 2');
    click('Path behavior 3');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    setTargets(
      behaviorTargets(
        origins,
        withReferenceRows(groups, [], ({ group }) => group.Id),
      ),
    );
    expect(screen.getByText('Choose a replacement target for this behavior.')).toBeVisible();
    const trigger = select('Target origin or origin group', 0).findTrigger().getElement();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toBeVisible();
    expect(trigger).toHaveTextContent('failover');
    expect(trigger).toHaveTextContent('No longer a target of this distribution');
    expect(select('Target origin or origin group', 1).findTrigger().getElement()).toHaveTextContent('spare');
    const stored = select('Target origin or origin group', 2).findTrigger().getElement();
    expect(stored).toHaveTextContent('external');
    expect(stored).toHaveTextContent(NOT_IN_LIST);
    submit();
    expect(saved).not.toHaveBeenCalled();

    act(() => trigger.focus());
    fireEvent.keyDown(trigger, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    const options = screen.getByRole('listbox');
    expect(options).toHaveFocus();
    fireEvent.keyDown(options, { key: 'Home', code: 'Home', keyCode: 36 });
    fireEvent.keyDown(options, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveTextContent('primary');
    expect(screen.queryByText('Choose a replacement target for this behavior.')).toBeNull();
    click('Path behavior 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(saved).toHaveBeenLastCalledWith(counted([{ ...first, TargetOriginId: 'primary' }, second, missing]));
  });

  it('clears and restores the default target on an origin rename and keeps the choice on a domain change', () => {
    const { saved, setTargets } = mount({ starting: CONFIG });
    const updatePrimary = (draft: typeof origins, id: string, domain: string) =>
      withReferenceRows(
        draft,
        draft.rows.map((row, index) => (index === 0 ? { ...row, origin: { Id: id, DomainName: domain } } : row)),
        ({ origin }) => origin.Id,
      );
    const renamed = updatePrimary(origins, 'renamed', 'example.test');
    const trigger = select('Target origin or origin group').findTrigger().getElement();
    expect(trigger).toHaveTextContent('primary');

    setTargets(behaviorTargets(renamed, groups));
    expect(trigger).toHaveTextContent(/^Choose a target$/);
    expect(screen.getByText('Choose a replacement target for this behavior.')).toBeVisible();
    submit();
    expect(saved).not.toHaveBeenCalled();

    setTargets(behaviorTargets(updatePrimary(renamed, 'primary', 'example.test'), groups));
    expect(trigger).toHaveTextContent('primary');
    expect(trigger).toHaveTextContent('example.test');
    expect(screen.queryByText('Choose a replacement target for this behavior.')).toBeNull();
    submit();
    expect(saved).toHaveBeenLastCalledWith(CONFIG);

    setTargets(behaviorTargets(renamed, groups));
    choose('Target origin or origin group', 'renamed');
    setTargets(behaviorTargets(updatePrimary(renamed, 'renamed', 'changed.test'), groups));
    expect(trigger).toHaveTextContent('renamed');
    expect(trigger).toHaveTextContent('changed.test');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ ...CONFIG, TargetOriginId: 'renamed' });
  });

  it('keeps a removed default target flagged and blocks saving until replaced', () => {
    const { saved, setTargets } = mount({ starting: CONFIG });
    const remaining = withReferenceRows(
      origins,
      origins.rows.filter(({ origin }) => origin.Id !== 'primary'),
      ({ origin }) => origin.Id,
    );
    setTargets(behaviorTargets(remaining, groups));
    const trigger = select('Target origin or origin group').findTrigger().getElement();
    expect(trigger).toHaveTextContent('primary');
    expect(trigger).toHaveTextContent('No longer a target of this distribution');
    expect(screen.getByText('Choose a replacement target for this behavior.')).toBeVisible();
    submit();
    expect(saved).not.toHaveBeenCalled();

    choose('Target origin or origin group', 'spare');
    expect(trigger).toHaveTextContent('spare');
    expect(screen.queryByText('Choose a replacement target for this behavior.')).toBeNull();
    submit();
    expect(saved).toHaveBeenLastCalledWith({ ...CONFIG, TargetOriginId: 'spare' });
  });

  it('retains an initially missing external choice until it is replaced', () => {
    const { saved } = mount({ starting: { ...CONFIG, TargetOriginId: 'external' } });
    expect(select('Target origin or origin group').findTrigger().getElement()).toHaveTextContent(NOT_IN_LIST);
    choose('Compress', 'true');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ ...CONFIG, TargetOriginId: 'external', Compress: true });
    choose('Target origin or origin group', 'spare');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ ...CONFIG, TargetOriginId: 'spare', Compress: true });
  });
});

describe('caching and trust', () => {
  it('sends the protocol and method sets with their own counts and distinguishes false from omission', () => {
    const { saved } = mount({ starting: CONFIG });
    choose('Viewer protocol policy', 'redirect-to-https');
    click('Set allowed methods');
    chooseMany('Allowed methods', METHODS);
    click('Set cached methods');
    chooseMany('Cached methods', ['HEAD', 'OPTIONS']);
    choose('Compress', 'false');
    choose('Smooth streaming', 'false');
    choose('gRPC', 'false');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      ...CONFIG,
      ViewerProtocolPolicy: 'redirect-to-https',
      GrpcConfig: { Enabled: false },
      AllowedMethods: { ...counted(METHODS as Method[]), CachedMethods: counted(['HEAD', 'OPTIONS']) },
    });
    choose('gRPC', '');
    submit();
    expect(savedBehavior(saved, 'default')).not.toHaveProperty('GrpcConfig');
  });

  it('sends the other policy IDs and forwarding together, with held encryption and logging', async () => {
    const { saved } = mount({ starting: NO_POLICY });
    addForwarding();
    await chooseHeld('Origin request policy', 'request-id');
    await chooseHeld('Response headers policy', 'response-id');
    await chooseHeld('Field-level encryption config', 'encryption-id');
    await chooseHeld('Realtime log config', LOG);
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      ...NO_POLICY,
      OriginRequestPolicyId: 'request-id',
      ResponseHeadersPolicyId: 'response-id',
      FieldLevelEncryptionId: 'encryption-id',
      RealtimeLogConfigArn: LOG,
      ForwardedValues: { QueryString: false, Cookies: { Forward: 'none' } },
    });
  });

  it('requires minimum TTL without a cache policy, accepts zero and keeps constraints beside errors', () => {
    const { saved } = mount({ starting: { ...CONFIG, CachePolicyId: undefined } });
    addForwarding();
    const constraint = 'Enter a whole number of at least 0.';
    for (const label of ['Minimum TTL', 'Default TTL', 'Maximum TTL']) {
      expect(field(label).findConstraint()?.getElement()).toHaveTextContent(constraint);
    }
    submit();
    expect(screen.getByText('Enter a minimum TTL when no cache policy is selected.')).toBeVisible();
    expect(saved).not.toHaveBeenCalled();
    enter('Minimum TTL', '-1');
    expect(screen.getByText('Enter a nonnegative whole number.')).toBeVisible();
    expect(field('Minimum TTL').findConstraint()?.getElement()).toHaveTextContent(constraint);
    submit();
    expect(saved).not.toHaveBeenCalled();
    enter('Minimum TTL', '0');
    submit();
    expect(savedBehavior(saved, 'default')).toMatchObject({ MinTTL: 0, ForwardedValues: { QueryString: false } });
  });

  it.each([
    ['10', '5', '20', 'Default TTL must be greater than or equal to Minimum TTL.'],
    ['0', '20', '10', 'Maximum TTL must be greater than or equal to Default TTL.'],
    ['10', '', '5', 'Maximum TTL must be greater than or equal to Minimum TTL.'],
  ])('rejects unordered TTLs (%s, %s, %s)', (min, def, max, message) => {
    const { saved } = mount({ starting: NO_POLICY });
    enter('Minimum TTL', min);
    enter('Default TTL', def);
    enter('Maximum TTL', max);
    submit();
    expect(screen.getByText(message)).toBeVisible();
    expect(saved).not.toHaveBeenCalled();
  });

  it.each(['none', 'all', 'whitelist'] as const)(
    'sends %s cookie forwarding and discards disabled query keys',
    (mode) => {
      const { saved } = mount({ starting: { ...NO_POLICY, ForwardedValues: FORWARDED } });
      choose('Cookie forwarding', mode);
      choose('Forward query strings', 'false');
      submit();
      expect(savedBehavior(saved, 'default')?.ForwardedValues).toEqual({
        QueryString: false,
        Headers: FORWARDED.Headers,
        Cookies: {
          Forward: mode,
          ...(mode === 'whitelist' ? { WhitelistedNames: FORWARDED.Cookies.WhitelistedNames } : {}),
        },
      });
    },
  );

  it.each([
    ['cookie name', 'Cookie name', 'WhitelistedNames'],
    ['header name', 'Header name', 'Headers'],
    ['query string key', 'Query string key', 'QueryStringCacheKeys'],
  ] as const)('accepts ten entries and blocks adding an eleventh %s', (item, label, key) => {
    const { saved } = mount({ starting: NO_POLICY });
    click('Set forwarded values');
    choose('Forward query strings', 'true');
    choose('Cookie forwarding', 'whitelist');
    const entries = Array.from({ length: 10 }, (_, index) => `entry-${index + 1}`);
    for (const [index, value] of entries.entries()) {
      click(`Add ${item}`);
      enter(`${label} ${index + 1}`, value);
    }
    expect(screen.getByRole('button', { name: `Add ${item}` })).toBeDisabled();
    submit();
    const forwarding = savedBehavior(saved, 'default')?.ForwardedValues;
    expect(key === 'WhitelistedNames' ? forwarding?.Cookies?.[key] : forwarding?.[key]).toStrictEqual(counted(entries));
  });

  it('shows trust list errors once, focuses the first actionable list and sends zero when disabled', () => {
    const { saved } = mount({ starting: CONFIG });
    choose('Trusted signers', 'true');
    choose('Trusted key groups', 'true');
    submit();
    expect(screen.getByText('Enter at least one trusted signer.')).toBe(
      field('Trusted signer entries').findError()?.getElement(),
    );
    expect(screen.getByText('Choose at least one trusted key group.')).toBe(
      field('Trusted key group entries').findError()?.getElement(),
    );
    expect(saved).not.toHaveBeenCalled();

    const signers = validationFeedback(document.body);
    if (!signers) throw new Error('Missing trust validation feedback');
    expect(signers.text).toBe('2 fields need attention. First: Default behavior, Trusted signer entries.');
    expect(revealError(signers)).toBe(true);
    expect(screen.getByRole('button', { name: 'Add signer' })).toHaveFocus();

    choose('Trusted signers', 'false');
    const keyGroups = validationFeedback(document.body);
    if (!keyGroups) throw new Error('Missing trust validation feedback');
    expect(keyGroups.text).toBe('1 field needs attention. First: Default behavior, Trusted key group entries.');
    expect(revealError(keyGroups)).toBe(true);
    expect(screen.getByRole('button', { name: 'Add key group' })).toHaveFocus();

    choose('Trusted key groups', 'false');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      ...CONFIG,
      TrustedSigners: { Enabled: false, ...counted([]) },
      TrustedKeyGroups: { Enabled: false, ...counted([]) },
    });
  });

  it('keeps the order of held key groups and accepts five signers including self', async () => {
    const { saved } = mount({ starting: CONFIG });
    choose('Trusted key groups', 'true');
    choose('Trusted signers', 'true');
    click('Add key group');
    await chooseHeld('Key group 1', 'key-b');
    click('Add key group');
    await chooseHeld('Key group 2', 'key-a');
    const signers = ['self', '000000000001', '000000000002', '000000000003', '000000000004'];
    for (const [index, signer] of signers.entries()) {
      click('Add signer');
      enter(`Signer ${index + 1}`, signer);
    }
    expect(screen.getByRole('button', { name: 'Add signer' })).toBeDisabled();
    submit();
    expect(savedBehavior(saved, 'default')).toMatchObject({
      TrustedKeyGroups: { Enabled: true, ...counted(['key-b', 'key-a']) },
      TrustedSigners: { Enabled: true, ...counted(signers) },
    });
    choose('Trusted signers', 'false');
    choose('Trusted key groups', 'false');
    submit();
    expect(savedBehavior(saved, 'default')).toMatchObject({
      TrustedSigners: { Enabled: false, ...counted([]) },
      TrustedKeyGroups: { Enabled: false, ...counted([]) },
    });
  });
});

const LAMBDA_START = { LambdaFunctionARN: `${LAMBDA_A}:1`, EventType: 'viewer-request' as const };

describe('function associations', () => {
  it('offers only viewer events for a LIVE function and sends the selected ARN and event', async () => {
    const { saved } = mount({ starting: CONFIG });
    click('Add CloudFront function');
    await chooseHeld('LIVE function 1', LIVE);
    expectOptions('CloudFront function event 1', ['viewer-request', 'viewer-response']);
    choose('CloudFront function event 1', 'viewer-response');
    submit();
    expect(savedBehavior(saved, 'default')?.FunctionAssociations).toStrictEqual(
      counted([{ FunctionARN: LIVE, EventType: 'viewer-response' }]),
    );
  });

  it('locks version until a parent is chosen and skips a latest-only page', async () => {
    listVersions.mockImplementation(async (parent: string, marker: string | undefined) => {
      if (marker === undefined)
        return {
          Versions: [{ FunctionArn: `${parent}:$LATEST`, Version: '$LATEST' }],
          NextMarker: 'published',
        };
      return {
        Versions: [{ FunctionArn: `${parent}:2`, Version: '2', Description: 'Second published version' }],
      };
    });
    const { saved } = mount({ starting: CONFIG });
    click('Add Lambda function');
    const version = select('Published version 1');
    expect(version.findTrigger().getElement()).toBeDisabled();
    expect(screen.getByText('Choose a Lambda function first.')).toBeVisible();
    expect(listVersions).not.toHaveBeenCalled();
    await chooseHeld('Lambda function 1', LAMBDA_A);
    await chooseHeld('Published version 1', `${LAMBDA_A}:2`);
    expect(listVersions.mock.calls).toEqual([
      [LAMBDA_A, undefined],
      [LAMBDA_A, 'published'],
    ]);
    choose('Lambda function event 1', 'origin-response');
    submit();
    expect(savedBehavior(saved, 'default')?.LambdaFunctionAssociations).toStrictEqual(
      counted([{ LambdaFunctionARN: `${LAMBDA_A}:2`, EventType: 'origin-response' }]),
    );
  });

  it('keeps a missing external function and version together on an unrelated edit', async () => {
    const missing = 'arn:aws:lambda:eu-west-1:000000000000:function:edge';
    listVersions.mockResolvedValue({ Versions: [] });
    const association = { ...LAMBDA_START, LambdaFunctionARN: `${missing}:1` };
    const { saved } = mount({ starting: { ...CONFIG, LambdaFunctionAssociations: counted([association]) } });
    for (const [label, identity] of [
      ['Lambda function 1', missing],
      ['Published version 1', `${missing}:1`],
    ] as const) {
      const control = select(label);
      await act(async () => control.openDropdown());
      await waitFor(() => {
        expect(control.findTrigger().getElement()).toHaveTextContent(NOT_IN_LIST);
        expect(control.findTrigger().getElement()).toHaveTextContent(identity);
      });
      await act(async () => control.closeDropdown());
    }
    choose('Compress', 'true');
    submit();
    expect(savedBehavior(saved, 'default')?.LambdaFunctionAssociations).toStrictEqual(counted([association]));
  });

  it('clears a version for an identically named parent in another account and restores it on return', async () => {
    const { saved } = mount({ starting: { ...CONFIG, LambdaFunctionAssociations: counted([LAMBDA_START]) } });
    await chooseHeld('Lambda function 1', LAMBDA_B);
    const replacement = `Choose a replacement published version for ${LAMBDA_B}.`;
    expect(screen.getByText(replacement)).toBeVisible();
    expect(select('Published version 1').findTrigger().getElement()).not.toHaveTextContent(`${LAMBDA_A}:1`);
    submit();
    expect(saved).not.toHaveBeenCalled();
    await chooseHeld('Published version 1', `${LAMBDA_B}:1`);
    submit();
    expect(savedBehavior(saved, 'default')?.LambdaFunctionAssociations).toStrictEqual(
      counted([{ ...LAMBDA_START, LambdaFunctionARN: `${LAMBDA_B}:1` }]),
    );
    await chooseHeld('Lambda function 1', LAMBDA_A);
    expect(screen.queryByText(replacement)).toBeNull();
    submit();
    expect(savedBehavior(saved, 'default')?.LambdaFunctionAssociations).toStrictEqual(counted([LAMBDA_START]));
  });

  it('names the new Lambda parent when switching clears a version chosen in a new row', async () => {
    const { saved } = mount({ starting: CONFIG });
    click('Add Lambda function');
    await chooseHeld('Lambda function 1', LAMBDA_A);
    choose('Lambda function event 1', 'viewer-request');
    expect(field('Published version 1').findError()).toBeNull();
    await chooseHeld('Published version 1', `${LAMBDA_A}:1`);

    await chooseHeld('Lambda function 1', LAMBDA_B);
    const replacement = `Choose a replacement published version for ${LAMBDA_B}.`;
    expect(screen.getByText(replacement)).toBeVisible();
    expect(select('Published version 1').findTrigger().getElement()).toHaveTextContent('Choose published version');
    submit();
    expect(screen.getByText(replacement)).toBeVisible();
    expect(saved).not.toHaveBeenCalled();

    await chooseHeld('Published version 1', `${LAMBDA_B}:1`);
    expect(field('Published version 1').findError()).toBeNull();
    submit();
    expect(savedBehavior(saved, 'default')?.LambdaFunctionAssociations).toStrictEqual(
      counted([{ ...LAMBDA_START, LambdaFunctionARN: `${LAMBDA_B}:1` }]),
    );
  });

  it('retains the selected full ARN and version when a fresh function read still returns that parent', async () => {
    const { saved } = mount({ starting: { ...CONFIG, LambdaFunctionAssociations: counted([LAMBDA_START]) } });
    const control = select('Lambda function 1');
    await act(async () => control.openDropdown());
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent('Edge function'));
    await act(async () => control.closeDropdown());
    readChoices.mockResolvedValue({ items: [{ value: LAMBDA_A, label: 'edge', description: 'Updated description' }] });
    await act(async () => control.openDropdown());
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent('Updated description'));
    await act(async () => control.closeDropdown());
    expect(readChoices.mock.calls.filter(([operation]) => operation === 'LambdaListFunctions')).toEqual([
      ['LambdaListFunctions', undefined],
      ['LambdaListFunctions', undefined],
    ]);
    expect(select('Published version 1').findTrigger().getElement()).toHaveTextContent(`${LAMBDA_A}:1`);
    submit();
    expect(savedBehavior(saved, 'default')?.LambdaFunctionAssociations).toStrictEqual(counted([LAMBDA_START]));
  });

  it('sends all four events and a repeat in row order with true, false and omitted IncludeBody', async () => {
    const { saved } = mount({ starting: CONFIG });
    const inputs = [
      { EventType: EVENTS[0], body: 'true', parent: LAMBDA_A },
      { EventType: EVENTS[1], body: 'false', parent: LAMBDA_B },
      { EventType: EVENTS[2], body: '', parent: LAMBDA_A },
      { EventType: EVENTS[3], body: 'true', parent: LAMBDA_B },
      { EventType: EVENTS[0], body: 'false', parent: LAMBDA_A },
    ];
    for (const [index, { EventType, body, parent }] of inputs.entries()) {
      click('Add Lambda function');
      await chooseHeld(`Lambda function ${index + 1}`, parent);
      await chooseHeld(`Published version ${index + 1}`, `${parent}:1`);
      choose(`Lambda function event ${index + 1}`, EventType ?? '');
      choose(`Include body ${index + 1}`, body);
    }
    submit();
    expect(savedBehavior(saved, 'default')?.LambdaFunctionAssociations).toStrictEqual(
      counted(
        inputs.map(({ EventType, body, parent }) => ({
          EventType,
          LambdaFunctionARN: `${parent}:1`,
          ...(body ? { IncludeBody: body === 'true' } : {}),
        })),
      ),
    );
  });

  it('omits the association structure after the last row is removed', () => {
    const { saved } = mount({ starting: { ...CONFIG, LambdaFunctionAssociations: counted([LAMBDA_START]) } });
    click('Remove Lambda function 1');
    submit();
    expect(saved).toHaveBeenLastCalledWith(CONFIG);
  });
});

const HELD_CONFIG: DefaultCacheBehavior = {
  ...CONFIG,
  OriginRequestPolicyId: 'request-id',
  ResponseHeadersPolicyId: 'response-id',
  TrustedKeyGroups: { Enabled: true, ...counted(['key-a']) },
  FunctionAssociations: counted([{ FunctionARN: LIVE, EventType: 'viewer-request' }]),
  LambdaFunctionAssociations: counted([LAMBDA_START]),
  FieldLevelEncryptionId: 'encryption-id',
  RealtimeLogConfigArn: LOG,
};

describe.each([
  ['Cache policy', 'ListCachePolicies', 'cache-id', 'Cached · managed · Policy for tests'],
  ['Origin request policy', 'ListOriginRequestPolicies', 'request-id', 'Request · custom · Forward headers'],
  ['Response headers policy', 'ListResponseHeadersPolicies', 'response-id', 'Response · managed · Add headers'],
  ['Key group 1', 'ListKeyGroups', 'key-a', 'First · Public keys'],
  ['LIVE function 1', 'ListFunctions', LIVE, 'viewer · cloudfront-js-2.0'],
  ['Lambda function 1', 'LambdaListFunctions', LAMBDA_A, 'Edge function'],
  ['Published version 1', 'ListVersionsByFunction', `${LAMBDA_A}:1`, 'First published version'],
  ['Field-level encryption config', 'ListFieldLevelEncryptionConfigs', 'encryption-id', 'Protect fields'],
  ['Realtime log config', 'ListRealtimeLogConfigs', LOG, 'requests · 25%'],
] as const)('%s held choices', (label, operation, value, description) => {
  // The stored cache policy is looked up as the form opens; these cases hold the picker's own reads.
  function holdStoredLookup() {
    readChoices.mockReturnValueOnce(new Promise(() => undefined));
  }

  it('keeps the selected value and shows its listed description', async () => {
    mount({ starting: HELD_CONFIG });
    const control = select(label);
    await act(async () => control.openDropdown());
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent(description));
    expect(control.findDropdown().findOptionByValue(value)).not.toBeNull();
  });

  it('marks an absent stored value only after the last page and retains it in the output', async () => {
    holdStoredLookup();
    if (operation === 'ListVersionsByFunction') {
      listVersions.mockImplementation(async (parent: string, marker: string | undefined) =>
        marker === undefined
          ? { Versions: [{ FunctionArn: `${parent}:2`, Version: '2' }], NextMarker: 'more' }
          : { Versions: [{ FunctionArn: `${parent}:3`, Version: '3' }] },
      );
    } else {
      readChoices.mockImplementation(async (_operation, token: string | undefined) =>
        token === undefined
          ? { items: [{ value: 'other', label: 'Other' }], next: 'more' }
          : { items: [{ value: 'extra', label: 'Extra' }] },
      );
    }
    const { saved } = mount({ starting: HELD_CONFIG });
    const control = select(label);
    await act(async () => control.openDropdown());
    await screen.findByRole('button', { name: 'Load more' });
    expect(control.findTrigger().getElement()).not.toHaveTextContent(NOT_IN_LIST);
    click('Load more');
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent(NOT_IN_LIST));
    expect(control.findTrigger().getElement()).toHaveTextContent(value);
    await act(async () => control.closeDropdown());
    choose('Compress', 'true');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ ...HELD_CONFIG, Compress: true });
  });

  it('retains the stored value when a lookup fails and offers Retry', async () => {
    holdStoredLookup();
    const read = operation === 'ListVersionsByFunction' ? listVersions : readChoices;
    read.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'Unavailable' }));
    const { saved } = mount({ starting: HELD_CONFIG });
    const control = select(label);
    await act(async () => control.openDropdown());
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(control.findTrigger().getElement()).toHaveTextContent(value);
    expect(control.findTrigger().getElement()).not.toHaveTextContent(NOT_IN_LIST);
    await act(async () => fireEvent.click(retry));
    await waitFor(() => expect(control.findTrigger().getElement()).toHaveTextContent(description));
    await act(async () => control.closeDropdown());
    submit();
    expect(saved).toHaveBeenLastCalledWith(HELD_CONFIG);
  });
});
