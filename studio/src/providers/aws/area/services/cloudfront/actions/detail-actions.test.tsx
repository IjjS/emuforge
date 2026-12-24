import {
  AssociateAliasCommand,
  CloudFrontClient,
  CreateMonitoringSubscriptionCommand,
  DeleteMonitoringSubscriptionCommand,
  GetDistributionCommand,
  GetMonitoringSubscriptionCommand,
  ListTagsForResourceCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type DistributionConfig,
  type RealtimeMetricsSubscriptionStatus,
} from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { CLOUDFRONT_PATH, distributionPath } from '../paths';
import { DISTRIBUTIONS_KEY, distributionConfigKey, distributionKey } from '../queries';
import { monitoringKey, tagsKey } from './queries';

await preloadArea(() => import('../../../index'));

const ID = 'detail-owner';
const ARN = 'arn:aws:cloudfront::000000000000:distribution/returned-arn';
const DETAIL = distributionPath(ID);
const PRESENT_TAG = 'team';
const PRESENT_VALUE = 'original tag value';
const NO_TAGS = 'No tags for this distribution.';
const NO_SUBSCRIPTION = 'No monitoring subscription for this distribution.';
const DENIAL = 'Denied by the local policy';

type ActionCommand =
  | TagResourceCommand
  | UntagResourceCommand
  | CreateMonitoringSubscriptionCommand
  | DeleteMonitoringSubscriptionCommand
  | AssociateAliasCommand;
type Command = GetDistributionCommand | ListTagsForResourceCommand | GetMonitoringSubscriptionCommand | ActionCommand;
const parentRead = vi.fn<(input: GetDistributionCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const tagsRead = vi.fn<(input: ListTagsForResourceCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const monitoringRead =
  vi.fn<(input: GetMonitoringSubscriptionCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const write = vi.fn<(command: ActionCommand, signal: AbortSignal) => Promise<unknown>>();

function parent(comment = 'Distribution configuration', config: Partial<DistributionConfig> = {}, arn = ARN) {
  return {
    ETag: 'distribution-version',
    Distribution: {
      Id: ID,
      ARN: arn,
      DistributionConfig: { Enabled: false, Comment: comment, ...config },
    },
  };
}

function tags(...pairs: (readonly [string, string?])[]) {
  return { Tags: { Items: pairs.map(([Key, Value]) => ({ Key, Value })) } };
}

function monitoring(status: RealtimeMetricsSubscriptionStatus) {
  return {
    MonitoringSubscription: { RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: status } },
  };
}

function refusal(status: number, code = 'SyntaxError', message?: string) {
  return {
    name: code,
    message,
    $metadata: { httpStatusCode: status },
    ...(code === 'SyntaxError' ? {} : { $fault: status < 500 ? 'client' : 'server' }),
  };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function content() {
  return screen.getByRole('region', { name: ID });
}

function findContent() {
  return screen.findByRole('region', { name: ID });
}

function successFlash() {
  return present(createWrapper().findFlashbar(), 'success Flashbar').getElement();
}

async function expectMonitoringStatus(status: RealtimeMetricsSubscriptionStatus) {
  await waitFor(() => {
    const heading = within(content()).getByRole('heading', { name: 'Monitoring subscription' });
    const section = present(createWrapper(heading).findClosestContainer(), 'monitoring subscription section');
    const pairs = present(createWrapper(section.getElement()).findKeyValuePairs(), 'monitoring subscription details');
    const item = pairs.findItems().find((pair) => pair.findLabel()?.getElement().textContent === 'Status');
    const value = present(item?.findValue()?.getElement(), 'monitoring status');
    expect(value).toBeVisible();
    expect(value.textContent).toBe(status);
  });
}

function button(name: string, scope: HTMLElement = content()) {
  return within(scope).getByRole('button', { name });
}

function click(name: string, scope?: HTMLElement) {
  fireEvent.click(button(name, scope));
}

function input(scope: HTMLElement, name: string) {
  return within(scope).getByRole('textbox', { name });
}

function change(scope: HTMLElement, name: string, value: string) {
  fireEvent.change(input(scope, name), { target: { value } });
}

async function open(trigger: string, title = trigger) {
  const opener = await within(await findContent()).findByRole('button', { name: trigger });
  opener.focus();
  fireEvent.click(opener);
  return screen.findByRole('dialog', { name: title });
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  parentRead.mockReset().mockResolvedValue(parent());
  tagsRead.mockReset().mockResolvedValue(tags([PRESENT_TAG, PRESENT_VALUE]));
  monitoringRead.mockReset().mockResolvedValue(monitoring('Enabled'));
  write.mockReset().mockRejectedValue(new Error('Unexpected CloudFront action'));
  vi.spyOn(
    CloudFrontClient.prototype as {
      send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof GetDistributionCommand) return parentRead(command.input, abortSignal);
    if (command instanceof ListTagsForResourceCommand) return tagsRead(command.input, abortSignal);
    if (command instanceof GetMonitoringSubscriptionCommand) return monitoringRead(command.input, abortSignal);
    return write(command, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads tags using the returned ARN and monitoring using the current ID', async () => {
  tagsRead.mockResolvedValue(tags());
  renderApp(DETAIL);
  expect(await screen.findByText(NO_TAGS)).toBeVisible();
  expect(await within(content()).findByRole('button', { name: 'Remove subscription' })).toBeEnabled();
  expect(tagsRead.mock.calls.map(([request]) => request)).toEqual([{ Resource: ARN }]);
  expect(monitoringRead.mock.calls.map(([request]) => request)).toEqual([{ DistributionId: ID }]);
});

it('reads an updated ARN on Refresh and renders monitoring before the sorted tags finish', async () => {
  const delayedTags = hold();
  const updatedArn = `${ARN}-refreshed`;
  parentRead.mockResolvedValueOnce(parent()).mockResolvedValueOnce(parent('Refreshed configuration', {}, updatedArn));
  tagsRead.mockResolvedValueOnce(tags(['prior', 'prior value'])).mockReturnValueOnce(delayedTags.promise);
  monitoringRead.mockResolvedValueOnce(monitoring('Enabled')).mockResolvedValueOnce(monitoring('Disabled'));
  renderApp(DETAIL);
  await screen.findByText('prior value');
  click('Refresh');
  expect(await screen.findByText('Refreshed configuration')).toBeVisible();
  await expectMonitoringStatus('Disabled');
  expect(screen.getByText('Loading tags…')).toBeVisible();
  expect(screen.queryByText('prior value')).not.toBeInTheDocument();
  await act(() => delayedTags.resolve(tags(['z', 'last value'], ['A', 'first value'], ['a', 'middle value'])));
  const table = await screen.findByRole('table', { name: 'Tags' });
  expect(
    within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0]?.textContent),
  ).toEqual(['A', 'a', 'z']);
  expect(tagsRead.mock.calls.map(([request]) => request)).toEqual([{ Resource: ARN }, { Resource: updatedArn }]);
});

it.each([{ Staging: true }, { ConnectionMode: 'tenant-only' }] satisfies Partial<DistributionConfig>[])(
  'shows auxiliary data in specialized mode %j without writes',
  async (config) => {
    parentRead.mockResolvedValue(parent('Specialized distribution', config));
    renderApp(DETAIL);
    expect(await screen.findByText(PRESENT_VALUE)).toBeVisible();
    await expectMonitoringStatus('Enabled');
    expect(screen.getByText('Manage this configuration with the CloudFront API.')).toBeVisible();
    expect(
      within(content()).queryByRole('button', {
        name: /Add tag|Edit tag|Remove tag|Create subscription|Remove subscription|Associate alias/,
      }),
    ).not.toBeInTheDocument();
  },
);

const READS = [
  {
    operation: 'ListTagsForResource',
    mock: tagsRead,
    resource: 'tags',
    other: 'Remove subscription',
    fresh: 'fresh tag value',
    stale: 'stale tag value',
    freshReply: () => tags([PRESENT_TAG, 'fresh tag value']),
    staleReply: () => tags([PRESENT_TAG, 'stale tag value']),
  },
  {
    operation: 'GetMonitoringSubscription',
    mock: monitoringRead,
    resource: 'monitoring subscription',
    other: 'Add tag',
    fresh: NO_SUBSCRIPTION,
    stale: 'Enabled',
    freshReply: () => {
      throw refusal(404, 'NoSuchMonitoringSubscription');
    },
    staleReply: () => monitoring('Enabled'),
  },
];

describe.each(READS)('$operation', ({ operation, mock, resource, other, fresh, stale, freshReply, staleReply }) => {
  it('announces loading and leaves the other section usable', async () => {
    const reply = hold();
    mock.mockReturnValueOnce(reply.promise);
    renderApp(DETAIL);
    expect(await screen.findByText(`Loading ${resource}…`)).toBeVisible();
    expect(await within(content()).findByRole('button', { name: other })).toBeEnabled();
    expect(screen.getByText('Distribution configuration')).toBeVisible();
    await act(() => reply.resolve(staleReply()));
    expect(await screen.findByText(stale)).toBeVisible();
  });

  it('reads fresh values when the same distribution is reopened', async () => {
    mock.mockImplementationOnce(async () => staleReply()).mockImplementationOnce(async () => freshReply());
    const { router } = renderApp(DETAIL);
    await screen.findByText(stale);
    await act(() => router.navigate(CLOUDFRONT_PATH));
    await act(() => router.navigate(DETAIL));
    expect(await screen.findByText(fresh)).toBeVisible();
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('ignores an aborted reply that settles after the newer visit', async () => {
    const earlier = hold();
    mock.mockReturnValueOnce(earlier.promise).mockImplementationOnce(async () => freshReply());
    const { router } = renderApp(DETAIL);
    await screen.findByText(`Loading ${resource}…`);
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(1));
    await act(() => router.navigate(CLOUDFRONT_PATH));
    await act(() => router.navigate(DETAIL));
    await screen.findByText(fresh);
    await act(() => earlier.resolve(staleReply()));
    expect(mock.mock.calls[0]?.[1].aborted).toBe(true);
    expect(screen.getByText(fresh)).toBeVisible();
    expect(within(content()).queryByText(stale)).not.toBeInTheDocument();
  });

  it.each([
    {
      kind: 'denied',
      error: refusal(403, 'AccessDenied', DENIAL),
      lines: ['Access denied', `${operation} was refused: ${DENIAL}`],
    },
    {
      kind: 'unsupported',
      error: refusal(501, 'NotImplemented'),
      lines: ['Not implemented by the emulator', `501 Not Implemented for ${operation}`],
    },
    {
      kind: 'engine unreachable',
      error: new TypeError('network error'),
      lines: ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
    },
    {
      kind: 'emulator unreachable',
      error: refusal(503, 'EmulatorUnavailable', 'Local port did not answer'),
      lines: ['The emulator did not answer.', 'Start the local emulator and retry.', 'Local port did not answer'],
    },
    {
      kind: 'other refusal',
      error: refusal(400, 'InvalidArgument', 'Rejected by emulator'),
      lines: [`Could not load ${resource}.`, 'InvalidArgument', 'Rejected by emulator'],
    },
    {
      kind: 'unreadable refusal',
      error: refusal(404, 'SyntaxError', 'SDK XML decoding failed'),
      lines: [`Could not load ${resource}.`, 'HTTP 404'],
    },
  ])('shows a local $kind failure with R5 details', async ({ error, kind, lines }) => {
    mock.mockRejectedValueOnce(error);
    renderApp(DETAIL);
    const failure =
      kind === 'unsupported'
        ? await screen.findByText('Not implemented by the emulator')
        : await within(await findContent()).findByRole('alert');
    expect(failure).toBeVisible();
    for (const line of lines) expect(content()).toHaveTextContent(line);
    expect(content()).not.toHaveTextContent('SDK XML decoding failed');
    expect(await within(content()).findByRole('button', { name: other })).toBeEnabled();
    expect(content()).toHaveTextContent('Distribution configuration');
    if (kind === 'unsupported')
      expect(within(content()).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('replaces a recoverable failure with the fresh Retry answer', async () => {
    mock.mockRejectedValueOnce(refusal(503)).mockImplementationOnce(async () => freshReply());
    renderApp(DETAIL);
    fireEvent.click(await within(await findContent()).findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(fresh)).toBeVisible();
    expect(within(content()).queryByRole('alert')).not.toBeInTheDocument();
    expect(mock).toHaveBeenCalledTimes(2);
  });
});

it.each(['NoSuchDistribution', 'NoSuchResource', 'SyntaxError'])(
  'keeps %s distinct from an absent subscription',
  async (code) => {
    monitoringRead.mockRejectedValueOnce(refusal(404, code));
    renderApp(DETAIL);
    expect(await screen.findByText('Could not load monitoring subscription.')).toBeVisible();
    expect(screen.queryByText(NO_SUBSCRIPTION)).not.toBeInTheDocument();
    expect(within(content()).queryByRole('button', { name: 'Create subscription' })).not.toBeInTheDocument();
  },
);

it.each(['Enabled', 'Disabled'] as const)('shows actual %s status and removal', async (status) => {
  monitoringRead.mockResolvedValue(monitoring(status));
  renderApp(DETAIL);
  await expectMonitoringStatus(status);
  expect(button('Remove subscription')).toBeEnabled();
  expect(within(content()).queryByRole('button', { name: 'Create subscription' })).not.toBeInTheDocument();
});

async function openTag(key: string, value: string) {
  const dialog = await open('Add tag');
  change(dialog, 'Key', key);
  change(dialog, 'Value - optional', value);
  return dialog;
}

function expectTagConstraints(dialog: HTMLElement) {
  const characters = 'Allowed characters are letters, numbers, spaces, and _ . : / = + - @.';
  const key = `1 to 128 characters. ${characters} The “aws:” prefix is reserved, regardless of case.`;
  const value = `Up to 256 characters. ${characters}`;
  expect(within(dialog).getByText(key)).toBeVisible();
  expect(within(dialog).getByText(value)).toBeVisible();
  expect(input(dialog, 'Key')).toHaveAccessibleDescription(expect.stringContaining(key));
  expect(input(dialog, 'Value - optional')).toHaveAccessibleDescription(expect.stringContaining(value));
}

it.each([
  { name: 'trimmed key and blank value', key: '  app  ', value: '   ', expected: ['app', ''] },
  { name: 'case-sensitive key', key: 'TEAM', value: 'another tag', expected: ['TEAM', 'another tag'] },
  {
    name: 'allowed Unicode and punctuation',
    key: 'é 文 2_.:/=+-@',
    value: ' c中 2_.:/=+-@ ',
    expected: ['é 文 2_.:/=+-@', 'c中 2_.:/=+-@'],
  },
  { name: 'one-character key', key: 'a', value: '', expected: ['a', ''] },
  {
    name: 'maximum lengths',
    key: 'é'.repeat(128),
    value: '中'.repeat(256),
    expected: ['é'.repeat(128), '中'.repeat(256)],
  },
])('submits the $name as exactly one tag', async ({ key, value, expected: [Key, Value] }) => {
  write.mockResolvedValue({});
  renderApp(DETAIL);
  const dialog = await openTag(key, value);
  click('Save tag', dialog);
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(write.mock.calls[0]?.[0]).toBeInstanceOf(TagResourceCommand);
  expect(write.mock.calls[0]?.[0].input).toEqual({ Resource: ARN, Tags: { Items: [{ Key, Value }] } });
});

it.each([
  { key: ' team  ', value: 'retained', error: 'This key is already used.' },
  { key: 'aWs:label', value: 'retained', error: 'A key cannot begin with “aws:”.' },
  { key: 'wrong#$%', value: 'retained', error: /Use letters, numbers, spaces/ },
  { key: 'valid', value: 'bad$', error: /Use letters, numbers, spaces/ },
  { key: '', value: 'retained', error: 'A key must have 1 to 128 characters.' },
  { key: 'x'.repeat(129), value: 'retained', error: 'A key must have 1 to 128 characters.' },
  { key: 'valid', value: 'é'.repeat(257), error: 'A value can have up to 256 characters.' },
])('rejects an invalid tag with $error and retains the inputs', async ({ key, value, error }) => {
  renderApp(DETAIL);
  const dialog = await open('Add tag');
  expectTagConstraints(dialog);
  change(dialog, 'Key', key);
  change(dialog, 'Value - optional', value);
  click('Save tag', dialog);
  expect(within(dialog).getByText(error)).toBeVisible();
  expectTagConstraints(dialog);
  expect(input(dialog, 'Key')).toHaveValue(key);
  expect(input(dialog, 'Value - optional')).toHaveValue(value);
  expect(write).not.toHaveBeenCalled();
});

it('keeps the edit key fixed and retains an invalid value for correction', async () => {
  write.mockResolvedValue({});
  renderApp(DETAIL);
  const dialog = await open(`Edit tag ${PRESENT_TAG}`, 'Edit tag');
  expectTagConstraints(dialog);
  const keyField = input(dialog, 'Key');
  expect(keyField).toHaveAttribute('readonly');
  change(dialog, 'Value - optional', 'bad$');
  click('Save tag', dialog);
  expect(within(dialog).getByText(/Use letters, numbers, spaces/)).toBeVisible();
  expectTagConstraints(dialog);
  expect(keyField).toHaveValue(PRESENT_TAG);
  expect(input(dialog, 'Value - optional')).toHaveValue('bad$');
  expect(write).not.toHaveBeenCalled();
  change(dialog, 'Value - optional', ' é 中_.:/=+-@ ');
  click('Save tag', dialog);
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(write.mock.calls[0]?.[0].input).toEqual({
    Resource: ARN,
    Tags: { Items: [{ Key: PRESENT_TAG, Value: 'é 中_.:/=+-@' }] },
  });
});

it('accepts the 50th tag, blocks adding a 51st and leaves edit available at 50', async () => {
  const existing = Array.from({ length: 49 }, (_, index) => [`key-${index}`, `value-${index}`] as const);
  tagsRead.mockResolvedValueOnce(tags(...existing)).mockResolvedValue(tags(...existing, ['fiftieth', '50th value']));
  write.mockResolvedValue({});
  renderApp(DETAIL);
  const dialog = await openTag('fiftieth', '50th value');
  click('Save tag', dialog);
  expect(await screen.findByText('50th value')).toBeVisible();
  const add = button('Add tag');
  expect(add).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(add);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(write.mock.calls[0]?.[0].input).toEqual({
    Resource: ARN,
    Tags: { Items: [{ Key: 'fiftieth', Value: '50th value' }] },
  });
  const edit = await open('Edit tag fiftieth', 'Edit tag');
  change(edit, 'Value - optional', 'Changed at the limit');
  click('Save tag', edit);
  await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
  expect(write.mock.calls[1]?.[0].input).toEqual({
    Resource: ARN,
    Tags: { Items: [{ Key: 'fiftieth', Value: 'Changed at the limit' }] },
  });
});

function absentMonitoring() {
  monitoringRead.mockRejectedValue(refusal(404, 'NoSuchMonitoringSubscription'));
}

it.each(['Enabled', 'Disabled'] as const)('describes and submits the explicitly chosen %s status', async (status) => {
  absentMonitoring();
  write.mockResolvedValue({});
  renderApp(DETAIL);
  expect(await screen.findByText(NO_SUBSCRIPTION)).toBeVisible();
  const dialog = await open('Create subscription');
  const radio = within(dialog).getByRole('radio', { name: new RegExp(status) });
  expect(radio).toHaveAccessibleDescription(`Sends ${status} as the real-time metrics subscription status.`);
  fireEvent.click(radio);
  click('Create subscription', dialog);
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(write.mock.calls[0]?.[0].input).toEqual({
    DistributionId: ID,
    MonitoringSubscription: { RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: status } },
  });
});

it('requires the alias, then names the exact alias and distribution before association', async () => {
  write.mockRejectedValue(refusal(501, 'NotImplemented'));
  renderApp(DETAIL);
  const dialog = await open('Associate alias');
  click('Continue', dialog);
  expect(within(dialog).getByText('Enter an alias.')).toBeVisible();
  expect(write).not.toHaveBeenCalled();
  const alias = '  *.AS-Entered.invalid  ';
  change(dialog, 'Alias', alias);
  click('Continue', dialog);
  expect(dialog).toHaveTextContent(
    /Associate .*\.AS-Entered\.invalid.* with distribution detail-owner in your local emulator\?/,
  );
  expect(write).not.toHaveBeenCalled();
  click('Associate alias', dialog);
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(write.mock.calls[0]?.[0]).toBeInstanceOf(AssociateAliasCommand);
  expect(write.mock.calls[0]?.[0].input).toEqual({ TargetDistributionId: ID, Alias: alias });
  expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
  click('Cancel', dialog);
  expect(button('Associate alias')).toHaveAttribute('aria-disabled', 'true');
  click('Refresh');
  expect(await within(content()).findByRole('button', { name: 'Associate alias' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

type ActionSetup = {
  name: string;
  operation: string;
  trigger: string;
  title?: string;
  submit: string;
  announcement: string;
  prepare?: () => void;
  fill?: (dialog: HTMLElement) => void;
  confirmText?: string;
  retained?: (dialog: HTMLElement) => void;
};

type RefreshCase = {
  message: string;
  result: string;
  section: 'tags' | 'monitoring';
  followUp: () => unknown;
  expected: ActionCommand;
};

const WRITES: (ActionSetup & RefreshCase)[] = [
  {
    name: 'TagResource add',
    operation: 'TagResource',
    trigger: 'Add tag',
    submit: 'Save tag',
    announcement: 'Saving…',
    fill: (dialog) => {
      change(dialog, 'Key', 'owner');
      change(dialog, 'Value - optional', 'draft owner');
    },
    retained: (dialog) => {
      expect(input(dialog, 'Key')).toHaveValue('owner');
      expect(input(dialog, 'Value - optional')).toHaveValue('draft owner');
    },
    message: 'Saved tag owner.',
    result: 'draft owner',
    section: 'tags',
    followUp: () => tags([PRESENT_TAG, PRESENT_VALUE], ['owner', 'draft owner']),
    expected: new TagResourceCommand({ Resource: ARN, Tags: { Items: [{ Key: 'owner', Value: 'draft owner' }] } }),
  },
  {
    name: 'TagResource edit',
    operation: 'TagResource',
    trigger: `Edit tag ${PRESENT_TAG}`,
    title: 'Edit tag',
    submit: 'Save tag',
    announcement: 'Saving…',
    fill: (dialog) => change(dialog, 'Value - optional', 'draft team'),
    retained: (dialog) => {
      expect(input(dialog, 'Key')).toHaveValue(PRESENT_TAG);
      expect(input(dialog, 'Value - optional')).toHaveValue('draft team');
    },
    message: `Saved tag ${PRESENT_TAG}.`,
    result: 'draft team',
    section: 'tags',
    followUp: () => tags([PRESENT_TAG, 'draft team']),
    expected: new TagResourceCommand({ Resource: ARN, Tags: { Items: [{ Key: PRESENT_TAG, Value: 'draft team' }] } }),
  },
  {
    name: 'UntagResource',
    operation: 'UntagResource',
    trigger: `Remove tag ${PRESENT_TAG}`,
    title: 'Remove tag',
    submit: 'Remove tag',
    announcement: 'Deleting…',
    confirmText: `Remove tag ${PRESENT_TAG} from distribution ${ID} in your local emulator?`,
    message: `Removed tag ${PRESENT_TAG}.`,
    result: NO_TAGS,
    section: 'tags',
    followUp: () => tags(),
    expected: new UntagResourceCommand({ Resource: ARN, TagKeys: { Items: [PRESENT_TAG] } }),
  },
  {
    name: 'CreateMonitoringSubscription',
    operation: 'CreateMonitoringSubscription',
    trigger: 'Create subscription',
    submit: 'Create subscription',
    announcement: 'Saving…',
    prepare: absentMonitoring,
    fill: (dialog) => fireEvent.click(within(dialog).getByRole('radio', { name: /Disabled/ })),
    retained: (dialog) => expect(within(dialog).getByRole('radio', { name: /Disabled/ })).toBeChecked(),
    message: `Created monitoring subscription for ${ID}.`,
    result: 'Remove subscription',
    section: 'monitoring',
    followUp: () => monitoring('Disabled'),
    expected: new CreateMonitoringSubscriptionCommand({
      DistributionId: ID,
      MonitoringSubscription: { RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: 'Disabled' } },
    }),
  },
  {
    name: 'DeleteMonitoringSubscription',
    operation: 'DeleteMonitoringSubscription',
    trigger: 'Remove subscription',
    submit: 'Remove subscription',
    announcement: 'Deleting…',
    confirmText: `Remove the monitoring subscription for ${ID} from your local emulator?`,
    message: `Removed monitoring subscription for ${ID}.`,
    result: NO_SUBSCRIPTION,
    section: 'monitoring',
    followUp: () => {
      throw refusal(404, 'NoSuchMonitoringSubscription');
    },
    expected: new DeleteMonitoringSubscriptionCommand({ DistributionId: ID }),
  },
];

const ALIAS: ActionSetup = {
  name: 'AssociateAlias',
  operation: 'AssociateAlias',
  trigger: 'Associate alias',
  submit: 'Associate alias',
  announcement: 'Saving…',
  fill: (dialog) => {
    change(dialog, 'Alias', 'unit.invalid');
    click('Continue', dialog);
  },
  confirmText: `Associate unit.invalid with distribution ${ID} in your local emulator?`,
  retained: (dialog) => {
    click('Edit alias', dialog);
    expect(input(dialog, 'Alias')).toHaveValue('unit.invalid');
  },
};

async function openAction(action: ActionSetup) {
  action.prepare?.();
  renderApp(DETAIL);
  const dialog = await open(action.trigger, action.title);
  action.fill?.(dialog);
  if (action.confirmText !== undefined) expect(dialog).toHaveTextContent(action.confirmText);
  return dialog;
}

describe.each([...WRITES, ALIAS])('$name', (action) => {
  it('cancels without writing and restores focus to the opener', async () => {
    const dialog = await openAction(action);
    click('Cancel', dialog);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(button(action.trigger)).toHaveFocus();
    expect(content()).toHaveTextContent('Distribution configuration');
    expect(write).not.toHaveBeenCalled();
  });

  it('announces pending work and accepts only one submission', async () => {
    const reply = hold();
    write.mockReturnValue(reply.promise);
    const dialog = await openAction(action);
    const submit = button(action.submit, dialog);
    submit.focus();
    click(action.submit, dialog);
    const form = present(dialog.querySelector('form'), 'action form');
    fireEvent.submit(form);
    expect(within(dialog).getByText(action.announcement)).toBeVisible();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveFocus();
    expect(write).toHaveBeenCalledTimes(1);
    await act(() => reply.resolve({}));
  });

  it('retains entries and names a refusal without retrying or changing the detail', async () => {
    write.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'Supplied refusal reason'));
    const dialog = await openAction(action);
    click(action.submit, dialog);
    const failure = await within(dialog).findByText('Supplied refusal reason', { exact: false });
    expect(failure).toBeVisible();
    expect(dialog).toHaveTextContent(action.operation);
    expect(dialog).toHaveTextContent('InvalidArgument');
    if (action.confirmText !== undefined) expect(dialog).toHaveTextContent(action.confirmText);
    action.retained?.(dialog);
    expect(write).toHaveBeenCalledTimes(1);
    expect(parentRead).toHaveBeenCalledTimes(1);
    expect(content()).toHaveTextContent('Distribution configuration');
  });

  it('keeps an unsupported action visible and unavailable after the dialog closes', async () => {
    write.mockRejectedValueOnce(refusal(501, 'NotImplemented'));
    const dialog = await openAction(action);
    expect(button(action.trigger)).not.toHaveAttribute('aria-disabled', 'true');
    click(action.submit, dialog);
    expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
    expect(dialog).toHaveTextContent(action.operation);
    click('Cancel', dialog);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    const trigger = button(action.trigger);
    expect(trigger).toBeVisible();
    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(write).toHaveBeenCalledTimes(1);
  });
});

async function expectResult(action: RefreshCase) {
  if (action.result === 'Remove subscription') {
    expect(await within(content()).findByRole('button', { name: action.result })).toBeEnabled();
    await expectMonitoringStatus('Disabled');
  } else {
    expect(await within(content()).findByText(action.result)).toBeVisible();
  }
}

describe.each(WRITES)('$name acceptance', (action) => {
  const changedRead = () => (action.section === 'tags' ? tagsRead : monitoringRead);
  const unchangedRead = () => (action.section === 'tags' ? monitoringRead : tagsRead);
  const changedKey = action.section === 'tags' ? tagsKey(ARN) : monitoringKey(ID);

  it('submits exactly the requested change, invalidates affected keys and reports success', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    write.mockResolvedValueOnce({});
    const dialog = await openAction(action);
    // Let the unaffected initial read settle before making the write.
    const other = action.section === 'tags' ? 'Remove subscription' : 'Add tag';
    await within(content()).findByRole('button', { name: other });
    changedRead().mockImplementation(async () => action.followUp());
    click(action.submit, dialog);
    await waitFor(() => expect(successFlash()).toHaveTextContent(action.message));
    expect(write.mock.calls[0]?.[0]).toBeInstanceOf(action.expected.constructor);
    expect(write.mock.calls[0]?.[0].input).toEqual(action.expected.input);
    for (const queryKey of [DISTRIBUTIONS_KEY, distributionKey(ID), distributionConfigKey(ID), changedKey]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey, refetchType: 'none' });
    }
    await expectResult(action);
    expect(changedRead()).toHaveBeenCalledTimes(2);
    expect(unchangedRead()).toHaveBeenCalledTimes(1);
  });

  it('shows the changed section before the parent and keeps success when the parent settles', async () => {
    const parentReply = hold();
    write.mockResolvedValueOnce({});
    const dialog = await openAction(action);
    parentRead.mockReturnValueOnce(parentReply.promise);
    changedRead().mockImplementation(async () => action.followUp());
    click(action.submit, dialog);
    expect(await screen.findByText('Loading distribution…')).toBeVisible();
    await expectResult(action);
    expect(dialog).not.toBeInTheDocument();
    expect(successFlash()).toHaveTextContent(action.message);
    await act(() => parentReply.resolve(parent('New parent configuration')));
    expect(await screen.findByText('New parent configuration')).toBeVisible();
    await expectResult(action);
    expect(successFlash()).toHaveTextContent(action.message);
  });

  it('keeps success after a parent read that settles before the new section', async () => {
    const sectionReply = hold();
    write.mockResolvedValueOnce({});
    const dialog = await openAction(action);
    parentRead.mockResolvedValueOnce(parent('New parent configuration'));
    changedRead().mockReturnValueOnce(sectionReply.promise);
    click(action.submit, dialog);
    expect(await screen.findByText('New parent configuration')).toBeVisible();
    const loading = action.section === 'tags' ? 'Loading tags…' : 'Loading monitoring subscription…';
    expect(screen.getByText(loading)).toBeVisible();
    expect(dialog).not.toBeInTheDocument();
    expect(successFlash()).toHaveTextContent(action.message);
    await act(() => {
      try {
        sectionReply.resolve(action.followUp());
      } catch (error) {
        sectionReply.resolve(Promise.reject(error));
      }
    });
    await expectResult(action);
    expect(successFlash()).toHaveTextContent(action.message);
  });

  it('keeps the success message alongside a follow-up read failure', async () => {
    write.mockResolvedValueOnce({});
    const dialog = await openAction(action);
    changedRead().mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'Follow-up read refused'));
    click(action.submit, dialog);
    expect(await screen.findByText(/Follow-up read refused/)).toBeVisible();
    expect(dialog).not.toBeInTheDocument();
    expect(successFlash()).toHaveTextContent(action.message);
    expect(content()).toHaveTextContent('Distribution configuration');
  });
});
