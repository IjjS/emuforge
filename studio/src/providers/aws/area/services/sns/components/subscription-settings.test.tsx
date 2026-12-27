import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';

function hold<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  getTopic: vi.fn(),
  listSubscriptions: vi.fn(),
  readDelivery: vi.fn(),
  getSubscriptionSettings: vi.fn(),
  setSubscriptionSetting: vi.fn(),
  isQueueHeld: vi.fn(),
}));

const TOPIC = 'arn:aws:sns:us-east-1:000000000000:orders';
const ARN = `${TOPIC}:subscription`;
const ENDPOINT = 'arn:aws:sqs:us-east-1:000000000000:orders';
const ENGINE = 'http://127.0.0.1:8309';
const EMULATOR = { port: 9309, endpoint: 'https://127.0.0.1:9309' };
const connection: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'connected', checkedAt: 0, emulator: EMULATOR },
};
/** The connection the area is given, which a case may lose and get back. */
const given: { connection: AreaConnection; changed: () => void } = { connection, changed: () => undefined };
const subscribeToGiven = (changed: () => void) => {
  given.changed = changed;
  return () => undefined;
};

function connect(next: AreaConnection) {
  act(() => {
    given.connection = next;
    given.changed();
  });
}

function Area() {
  const current = useSyncExternalStore(subscribeToGiven, () => given.connection);
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={0}
      connection={current}
    />
  );
}

const POLICY = '{"color":["red"]}';
const REPLACEMENT = '{"color":["blue"]}';
const REFUSAL = 'Filter policy could not be parsed as JSON';
const SETTINGS: api.SubscriptionSettingsAttributes = {
  FilterPolicy: POLICY,
  FilterPolicyScope: 'MessageBody',
  RawMessageDelivery: 'false',
};
const notFound = (operation: string) =>
  new RequestError({ kind: 'other', operation, code: 'NotFound', message: 'Subscription does not exist' });
const invalidPolicy = () =>
  new RequestError({
    kind: 'other',
    operation: 'SetSubscriptionAttributes',
    code: 'InvalidParameter',
    message: REFUSAL,
  });
const PAGE = createWrapper(document.body);

beforeEach(() => {
  vi.resetAllMocks();
  given.connection = connection;
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(api.getTopic).mockResolvedValue({
    found: true,
    topic: { arn: TOPIC, fifo: false, contentBasedDeduplication: false },
  });
  vi.mocked(api.listSubscriptions).mockResolvedValue({
    subscriptions: [{ arn: ARN, endpoint: ENDPOINT, protocol: 'sqs', pending: false }],
  });
  vi.mocked(api.readDelivery).mockResolvedValue({ kind: 'allowed' });
  vi.mocked(api.setSubscriptionSetting).mockResolvedValue(undefined);
  vi.mocked(api.isQueueHeld).mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const SAVE_ACTIONS = ['save-policy', 'save-scope', 'save-raw-delivery'] as const;

function editor() {
  return PAGE.findContainer('[data-testid="subscription-settings"]');
}

function field(id: string) {
  return editor()?.findContent().findFormField(`[data-testid="subscription-${id}"]`);
}

function fieldSelect(id: string) {
  const select = field(id)?.findControl()?.findSelect();
  if (!select) {
    throw new Error(`Select for ${id} is missing`);
  }
  return select;
}

function choose(id: string, value: string) {
  const select = fieldSelect(id);
  select.openDropdown();
  select.selectOptionByValue(value);
}

function expectValue(id: string, value: string) {
  expect(fieldSelect(id).findTrigger().getElement()).toHaveTextContent(value);
}

function flash(type: 'success' | 'error' | 'info') {
  return PAGE.findFlashbar()?.findItemsByType(type)[0];
}

function expectWriteSuccess() {
  return waitFor(() => {
    const header = flash('success')?.findHeader()?.getElement();
    expect(header).toBeVisible();
    expect(header).toHaveTextContent('Subscription settings updated');
  });
}

async function clearModal() {
  return waitFor(() => {
    const modal = PAGE.findModal();
    if (!modal) {
      throw new Error('Clear policy modal is missing');
    }
    expect(modal.getElement()).toBeVisible();
    expect(modal.findHeader().getElement()).toHaveTextContent('Clear filter policy?');
    expect(modal.getElement()).toHaveAccessibleName('Clear filter policy?');
    return modal;
  });
}

function readStatus() {
  return editor()?.findContent().find('[data-testid="subscription-settings-read-status"]');
}

function expectReadStatus(text: string) {
  const status = readStatus()?.findStatusIndicator()?.getElement();
  expect(status).toBeVisible();
  expect(status?.textContent?.trim()).toBe(text);
}

function expectReadErrorDetail(text: string) {
  const detail = readStatus()?.findBox('p')?.getElement();
  expect(detail).toBeVisible();
  expect(detail?.textContent).toBe(text);
}

function policyDescription() {
  return field('filter-policy')?.findDescription()?.getElement();
}

function policyTextarea() {
  return field('filter-policy')?.findControl()?.findTextarea()?.findNativeTextarea().getElement();
}

function expectPolicy(value: string) {
  const textarea = policyTextarea();
  expect(textarea).toBeVisible();
  expect(textarea).toHaveValue(value);
}

function changePolicy(value: string) {
  const textarea = policyTextarea();
  if (!textarea) {
    throw new Error('Filter policy textarea is missing');
  }
  fireEvent.change(textarea, { target: { value } });
}

function writeButton(id: string) {
  const control = editor()?.findContent().findButton(`[data-testid="subscription-settings-${id}"]`);
  if (!control) {
    throw new Error(`Write control ${id} is missing`);
  }
  return control;
}

function headerButton(index: number) {
  const control = editor()?.findHeader()?.findHeader()?.findActions()?.findAllButtons()[index];
  if (!control) {
    throw new Error(`Settings header button ${index} is missing`);
  }
  return control;
}

function settingsOpener() {
  const control = PAGE.findTable()?.findHeaderSlot()?.findHeader()?.findActions()?.findButton();
  if (!control) {
    throw new Error('Settings opener is missing');
  }
  expect(control.getElement()).toHaveTextContent('Subscription settings');
  return control;
}

function retryRead() {
  const control = readStatus()?.findButton();
  expect(control?.getElement()).toHaveTextContent('Retry');
  control?.click();
}

function returnToPolicy() {
  return flash('error')?.findContent()?.findButton()?.getElement();
}

function selectRow(index: number) {
  const radio = PAGE.findTable()?.findRowSelectionArea(index)?.find('input[type="radio"]');
  if (!radio) {
    throw new Error(`Subscription row ${index} is missing`);
  }
  radio.click();
}

async function openSettings() {
  const router = createMemoryRouter(
    [
      {
        path: '/aws/*',
        element: <Area />,
      },
    ],
    { initialEntries: [`/aws/sns/topics/topic/${encodeURIComponent(TOPIC)}`] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(PAGE.findTable()?.findRowSelectionArea(1)?.getElement()).toBeVisible());
  selectRow(1);
  settingsOpener().click();
}

function refreshSettings() {
  const refresh = headerButton(0);
  expect(refresh.getElement()).toHaveTextContent('Refresh');
  return refresh;
}

async function confirmClearWhilePending() {
  const user = userEvent.setup();
  const opener = writeButton('clear-policy').getElement();
  opener.focus();
  await user.keyboard('{Enter}');
  const dialog = await clearModal();
  const dismiss = dialog.findHeader().findButton('[data-testid="subscription-settings-clear-dismiss"]')?.getElement();
  expect(dismiss).toBeVisible();
  expect(dismiss).toBeEnabled();
  const confirm = dialog.findFooter()?.findAllButtons()[1];
  if (!confirm) {
    throw new Error('Clear policy confirmation is missing');
  }
  const target = confirm.getElement();
  expect(target).toHaveTextContent('Clear filter policy');
  target.focus();
  const focusOut = vi.fn();
  target.addEventListener('focusout', focusOut);
  await user.keyboard('{Enter}');
  expect(api.setSubscriptionSetting).toHaveBeenCalledTimes(1);
  expect(target).toHaveFocus();
  expect(target).not.toBeDisabled();
  expect(target).toHaveAttribute('aria-disabled', 'true');
  expect(confirm.findLoadingIndicator()?.getElement()).toBeVisible();
  expect(dialog.findFooter()?.findAllButtons()[0]?.getElement()).toBeDisabled();
  expect(dismiss).toBeVisible();
  expect(dismiss).toBeDisabled();
  const progress = dialog.findContent().find('[data-testid="subscription-settings-clear-progress"]');
  expect(progress?.getElement()).toHaveAttribute('role', 'status');
  expect(progress?.findStatusIndicator()?.getElement()).toHaveTextContent('Clearing filter policy');
  await user.keyboard('{Enter} ');
  fireEvent.keyDown(target, { key: 'Escape', code: 'Escape', keyCode: 27 });
  expect(dialog.getElement()).toBeVisible();
  expect(target).toHaveFocus();
  expect(focusOut).not.toHaveBeenCalled();
  await user.tab({ shift: true });
  expect(target).toHaveFocus();
  expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    ARN,
    { name: 'FilterPolicy', value: '' },
    expect.any(AbortSignal),
  );
}

function clearFeedback() {
  return editor()?.findContent().find('[data-testid="subscription-settings-clear-status"]');
}

describe('subscription settings', () => {
  it('shows loading, then missing values and an unavailable scope', async () => {
    const read = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.getSubscriptionSettings).mockReturnValueOnce(read.promise);
    await openSettings();
    expectReadStatus('Loading subscription settings');
    read.resolve({});
    await waitFor(() => expect(policyDescription()).toHaveTextContent('No filter policy'));
    expect(field('filter-policy')?.findConstraint()?.getElement()).toHaveTextContent('Enter a JSON filter policy.');
    expect(field('filter-policy-scope')?.findConstraint()?.getElement()).toHaveTextContent(
      'Save a filter policy to edit its scope.',
    );
    changePolicy(REPLACEMENT);
    expectValue('filter-policy-scope', 'Not set');
    expectValue('raw-message-delivery', 'Not set');
    expect(fieldSelect('filter-policy-scope').findTrigger().getElement()).toBeDisabled();
    expect(writeButton('save-scope').isDisabled()).toBe(true);
  });

  it('focuses the settings heading on open and restores focus to the opener on Close', async () => {
    const read = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.getSubscriptionSettings).mockReturnValueOnce(read.promise);
    await openSettings();
    const headingText = editor()?.findHeader()?.findHeader()?.findHeadingText().getElement();
    expect(headingText).toHaveTextContent('Subscription settings');
    const heading = headingText?.closest('h2');
    expect(heading).toHaveFocus();
    read.resolve(SETTINGS);
    await waitFor(() => expectPolicy(POLICY));
    expect(heading).toHaveFocus();
    const close = headerButton(1);
    expect(close.getElement()).toHaveTextContent('Close');
    close.click();
    expect(heading).not.toBeInTheDocument();
    expect(settingsOpener().getElement()).toHaveFocus();
  });

  it('sets raw delivery on without a policy and shows the readback', async () => {
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce({ RawMessageDelivery: 'false' })
      .mockResolvedValueOnce({ RawMessageDelivery: 'true' });
    await openSettings();
    await waitFor(() => expect(policyDescription()).toHaveTextContent('No filter policy'));
    expectValue('raw-message-delivery', 'Off');
    choose('raw-message-delivery', 'true');
    writeButton('save-raw-delivery').click();
    expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      ARN,
      { name: 'RawMessageDelivery', value: 'true' },
      expect.any(AbortSignal),
    );
    await expectWriteSuccess();
    await waitFor(() => {
      expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2);
      expect(readStatus()).toBeNull();
    });
    expectValue('raw-message-delivery', 'On');
    expect(policyDescription()).toHaveTextContent('No filter policy');
    expectValue('filter-policy-scope', 'Not set');
  });

  it('preserves an empty object policy and reads external changes when reopened', async () => {
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce({ ...SETTINGS, FilterPolicy: '{}' })
      .mockResolvedValueOnce({ ...SETTINGS, FilterPolicy: REPLACEMENT, FilterPolicyScope: 'MessageAttributes' });
    await openSettings();
    await waitFor(() => expectPolicy('{}'));
    expectValue('filter-policy-scope', 'Message body');
    changePolicy('unsaved');
    headerButton(1).click();
    settingsOpener().click();
    await waitFor(() => expectPolicy(REPLACEMENT));
    expectValue('filter-policy-scope', 'Message attributes');
    expect(api.setSubscriptionSetting).not.toHaveBeenCalled();
    expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2);
  });

  it('refreshes all three settings from the emulator', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValueOnce(SETTINGS).mockResolvedValueOnce({
      FilterPolicy: REPLACEMENT,
      FilterPolicyScope: 'MessageAttributes',
      RawMessageDelivery: 'true',
    });
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    refreshSettings().click();
    await waitFor(() => expectPolicy(REPLACEMENT));
    expectValue('filter-policy-scope', 'Message attributes');
    expectValue('raw-message-delivery', 'On');
  });

  it.each([
    ['save-policy', 'Save filter policy', 'FilterPolicy', REPLACEMENT],
    ['save-scope', 'Save scope', 'FilterPolicyScope', 'MessageAttributes'],
    ['save-raw-delivery', 'Save raw message delivery', 'RawMessageDelivery', 'true'],
  ] as const)(
    'keeps keyboard focus on %s and blocks every other write while pending',
    async (id, label, name, value) => {
      const user = userEvent.setup();
      const write = hold<undefined>();
      vi.mocked(api.setSubscriptionSetting).mockReturnValueOnce(write.promise);
      vi.mocked(api.getSubscriptionSettings)
        .mockResolvedValueOnce(SETTINGS)
        .mockResolvedValueOnce({ ...SETTINGS, [name]: value });
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      changePolicy(REPLACEMENT);
      choose('filter-policy-scope', 'MessageAttributes');
      choose('raw-message-delivery', 'true');

      for (const candidate of [...SAVE_ACTIONS, 'clear-policy']) {
        expect(writeButton(candidate).isDisabled()).toBe(false);
      }
      const submit = writeButton(id);
      const target = submit.getElement();
      expect(target).toHaveTextContent(label);
      target.focus();
      expect(target).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(api.setSubscriptionSetting).toHaveBeenCalledTimes(1);
      expect(target).toHaveFocus();
      expect(target).not.toBeDisabled();
      expect(target).toHaveAttribute('aria-disabled', 'true');
      expect(submit.findLoadingIndicator()?.getElement()).toBeVisible();
      for (const competitor of [...SAVE_ACTIONS.filter((action) => action !== id), 'clear-policy']) {
        expect(writeButton(competitor).getElement()).toBeDisabled();
      }
      await user.keyboard('{Enter}');
      expect(target).toHaveFocus();
      expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
        ENGINE,
        ARN,
        { name, value },
        expect.any(AbortSignal),
      );
      write.resolve(undefined);
      await expectWriteSuccess();
    },
  );

  it('preserves the policy and scope drafts through Refresh and raw delivery readback', async () => {
    const externalPolicy = '{"color":["green"]}';
    const refreshed = { ...SETTINGS, FilterPolicy: externalPolicy, RawMessageDelivery: 'true' };
    const readback = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce(SETTINGS)
      .mockResolvedValueOnce(refreshed)
      .mockReturnValueOnce(readback.promise)
      .mockResolvedValueOnce({ ...refreshed });
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    changePolicy(REPLACEMENT);
    choose('filter-policy-scope', 'MessageAttributes');

    refreshSettings().click();
    await waitFor(() => expect(policyDescription()).toHaveTextContent(externalPolicy));
    expectPolicy(REPLACEMENT);
    expectValue('filter-policy-scope', 'Message attributes');
    expectValue('raw-message-delivery', 'On');

    choose('raw-message-delivery', 'false');
    writeButton('save-raw-delivery').click();
    await expectWriteSuccess();
    expectPolicy(REPLACEMENT);
    expectValue('raw-message-delivery', 'Off');
    readback.resolve({ ...refreshed, RawMessageDelivery: 'false' });
    await waitFor(() => {
      expect(writeButton('save-policy').isDisabled()).toBe(false);
      expect(writeButton('save-scope').isDisabled()).toBe(false);
    });
    expectPolicy(REPLACEMENT);
    expectValue('filter-policy-scope', 'Message attributes');
    expectValue('raw-message-delivery', 'Off');
    expect(writeButton('save-raw-delivery').isDisabled()).toBe(true);
    expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      ARN,
      { name: 'RawMessageDelivery', value: 'false' },
      expect.any(AbortSignal),
    );

    refreshSettings().click();
    await waitFor(() => expectValue('raw-message-delivery', 'On'));
    expectPolicy(REPLACEMENT);
    expectValue('filter-policy-scope', 'Message attributes');
  });

  it('reconciles a saved policy to the emulator readback and preserves the raw delivery draft', async () => {
    const submitted = '{ "color" : ["blue"] }';
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce(SETTINGS)
      .mockResolvedValueOnce({ ...SETTINGS, FilterPolicy: REPLACEMENT });
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    changePolicy(submitted);
    choose('raw-message-delivery', 'true');
    writeButton('save-policy').click();
    await waitFor(() => expectPolicy(REPLACEMENT));
    expect(writeButton('save-policy').isDisabled()).toBe(true);
    expect(writeButton('save-raw-delivery').isDisabled()).toBe(false);
    expectValue('raw-message-delivery', 'On');
  });

  it('keeps the write result alongside a failed readback and retries the read', async () => {
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce(SETTINGS)
      .mockRejectedValueOnce(notFound('GetSubscriptionAttributes'))
      .mockResolvedValueOnce({ ...SETTINGS, FilterPolicy: REPLACEMENT });
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    changePolicy(REPLACEMENT);
    writeButton('save-policy').click();
    await expectWriteSuccess();
    await waitFor(() => expectReadStatus('The subscription settings could not be read'));
    expectReadErrorDetail('NotFound: Subscription does not exist');
    retryRead();
    await waitFor(() => {
      expect(readStatus()).toBeNull();
    });
    expectPolicy(REPLACEMENT);
    expect(api.setSubscriptionSetting).toHaveBeenCalledTimes(1);
  });

  it('shows the original error when reading a deleted subscription and lets the user retry', async () => {
    vi.mocked(api.getSubscriptionSettings).mockRejectedValue(notFound('GetSubscriptionAttributes'));
    await openSettings();
    await waitFor(() => expectReadErrorDetail('NotFound: Subscription does not exist'));
    retryRead();
    await waitFor(() => expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2));
  });

  it('returns keyboard focus from the refusal to the draft and clears the field error on correction', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce(SETTINGS)
      .mockResolvedValueOnce({ ...SETTINGS, FilterPolicy: REPLACEMENT });
    vi.mocked(api.setSubscriptionSetting).mockRejectedValueOnce(invalidPolicy());
    await openSettings();
    await waitFor(() => expect(policyTextarea()).toHaveValue(POLICY));
    changePolicy('{{');
    writeButton('save-policy').click();
    await waitFor(() => {
      expect(flash('error')?.findContent()?.getElement()).toHaveTextContent(`InvalidParameter: ${REFUSAL}`);
      expect(field('filter-policy')?.findError()?.getElement()).toHaveTextContent(`InvalidParameter: ${REFUSAL}`);
    });
    expect(flash('error')?.findContent()?.getElement()).toHaveTextContent(ARN);
    const action = returnToPolicy();
    expect(action).toBeVisible();
    expect(action).toHaveTextContent('Return to filter policy');
    action?.focus();
    await user.keyboard('{Enter}');
    expect(policyTextarea()).toHaveFocus();
    expect(policyTextarea()).toHaveValue('{{');

    changePolicy(REPLACEMENT);
    expect(field('filter-policy')?.findError()).toBeNull();
    writeButton('save-policy').click();
    await expectWriteSuccess();
    await waitFor(() => expect(writeButton('save-policy').isDisabled()).toBe(true));
    expect(policyTextarea()).toHaveValue(REPLACEMENT);
    expect(api.setSubscriptionSetting).toHaveBeenNthCalledWith(
      2,
      ENGINE,
      ARN,
      { name: 'FilterPolicy', value: REPLACEMENT },
      expect.any(AbortSignal),
    );
  });

  it.each(['before', 'after'])(
    'keeps a refusal tied to its submission when the editor switches %s it arrives',
    async (when) => {
      const otherArn = `${TOPIC}:other-subscription`;
      vi.mocked(api.listSubscriptions).mockResolvedValue({
        subscriptions: [
          { arn: ARN, endpoint: ENDPOINT, protocol: 'sqs', pending: false },
          { arn: otherArn, endpoint: `${ENDPOINT}-other`, protocol: 'sqs', pending: false },
        ],
      });
      vi.mocked(api.getSubscriptionSettings).mockImplementation(async (_, arn) =>
        arn === ARN ? SETTINGS : { ...SETTINGS, FilterPolicy: REPLACEMENT },
      );
      const write = hold<undefined>();
      vi.mocked(api.setSubscriptionSetting).mockReturnValueOnce(
        write.promise.then(() => {
          throw invalidPolicy();
        }),
      );
      await openSettings();
      await waitFor(() => expect(policyTextarea()).toHaveValue(POLICY));
      changePolicy('{{');
      writeButton('save-policy').click();
      if (when === 'after') {
        write.resolve(undefined);
        await waitFor(() => expect(returnToPolicy()).toBeVisible());
      }
      selectRow(2);
      settingsOpener().click();
      await waitFor(() => expect(policyTextarea()).toHaveValue(REPLACEMENT));
      if (when === 'before') {
        write.resolve(undefined);
      }
      await waitFor(() => {
        const content = flash('error')?.findContent()?.getElement();
        expect(content).toHaveTextContent(`InvalidParameter: ${REFUSAL}`);
        expect(content).toHaveTextContent(ARN);
        expect(content).not.toHaveTextContent(otherArn);
        expect(returnToPolicy()).toBeUndefined();
        expect(field('filter-policy')?.findError()).toBeNull();
      });
    },
  );

  it.each([
    ['filter-policy-scope', 'MessageAttributes', 'save-scope', 'FilterPolicyScope'],
    ['raw-message-delivery', 'true', 'save-raw-delivery', 'RawMessageDelivery'],
  ])('shows the original error when saving %s to a deleted subscription', async (label, value, save, name) => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(SETTINGS);
    vi.mocked(api.setSubscriptionSetting).mockRejectedValue(notFound('SetSubscriptionAttributes'));
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    choose(label, value);
    writeButton(save).click();
    await waitFor(() => {
      const content = flash('error')?.findContent()?.getElement();
      expect(content).toBeVisible();
      expect(content).toHaveTextContent('NotFound');
      expect(content).toHaveTextContent('Subscription does not exist');
    });
    expect(flash('success')).toBeUndefined();
    expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      ARN,
      { name, value },
      expect.any(AbortSignal),
    );
    expect(writeButton(save).isDisabled()).toBe(false);
  });

  it('names an unsupported read operation and visibly disables its control', async () => {
    vi.mocked(api.getSubscriptionSettings).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'GetSubscriptionAttributes' }),
    );
    await openSettings();
    await waitFor(() => expectReadStatus('Not implemented by the emulator'));
    expectReadErrorDetail(
      'The emulator answered 501 Not Implemented for GetSubscriptionAttributes, so Studio cannot show the subscription settings.',
    );
    expect(refreshSettings().isDisabled()).toBe(true);
  });

  it('names an unsupported write operation and disables writes while keeping refresh available', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(SETTINGS);
    vi.mocked(api.setSubscriptionSetting).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'SetSubscriptionAttributes' }),
    );
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    changePolicy(REPLACEMENT);
    writeButton('save-policy').click();
    await waitFor(() => {
      const item = flash('info');
      expect(item?.getElement()).toBeVisible();
      expect(item?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
      expect(item?.findContent()?.getElement()).toHaveTextContent(
        'The emulator answered 501 Not Implemented for SetSubscriptionAttributes.',
      );
    });
    for (const id of [...SAVE_ACTIONS, 'clear-policy']) {
      const control = writeButton(id);
      expect(control.getElement()).toBeVisible();
      expect(control.isDisabled()).toBe(true);
    }
    expect(refreshSettings().isDisabled()).toBe(false);
    refreshSettings().click();
    await waitFor(() => expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2));
  });

  it('keeps a clear confirmation focused and restores focus to its opener when the write is refused', async () => {
    const otherArn = `${TOPIC}:other-subscription`;
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [
        { arn: ARN, endpoint: ENDPOINT, protocol: 'sqs', pending: false },
        { arn: otherArn, endpoint: `${ENDPOINT}-other`, protocol: 'sqs', pending: false },
      ],
    });
    const write = hold<undefined>();
    vi.mocked(api.setSubscriptionSetting).mockReturnValueOnce(
      write.promise.then(() => {
        throw notFound('SetSubscriptionAttributes');
      }),
    );
    vi.mocked(api.getSubscriptionSettings).mockImplementation(async (_, arn) =>
      arn === ARN ? SETTINGS : { ...SETTINGS, FilterPolicy: REPLACEMENT },
    );
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    expect(clearFeedback()?.getElement()).toBeEmptyDOMElement();
    await confirmClearWhilePending();

    write.resolve(undefined);
    await waitFor(() => {
      expect(PAGE.findModal()).toBeNull();
      const flashContent = flash('error')?.findContent()?.getElement();
      expect(flashContent).toHaveTextContent('NotFound: Subscription does not exist');
      expect(flashContent).toHaveTextContent(ARN);
      const opener = writeButton('clear-policy').getElement();
      expect(opener).toHaveFocus();
      expect(opener).toBeEnabled();
      const feedback = clearFeedback();
      expect(feedback?.getElement()).toHaveAttribute('role', 'status');
      const message = feedback?.findStatusIndicator()?.getElement();
      expect(message).toBeVisible();
      expect(message).toHaveTextContent('The filter policy could not be cleared.');
    });
    expect(api.setSubscriptionSetting).toHaveBeenCalledTimes(1);
    expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(1);
    expectPolicy(POLICY);
    selectRow(2);
    settingsOpener().click();
    await waitFor(() => expectPolicy(REPLACEMENT));
    expect(clearFeedback()?.getElement()).toBeEmptyDOMElement();
    expect(flash('error')?.findContent()?.getElement()).toHaveTextContent(ARN);
  });

  it('keeps a clear confirmation focused, restores focus through readback, and uses the new scope on recreation', async () => {
    const write = hold<undefined>();
    const readback = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.setSubscriptionSetting).mockReturnValueOnce(write.promise);
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce({ ...SETTINGS, FilterPolicyScope: 'MessageAttributes' })
      .mockReturnValueOnce(readback.promise)
      .mockResolvedValueOnce({ ...SETTINGS, FilterPolicy: REPLACEMENT, FilterPolicyScope: 'MessageAttributes' });
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    writeButton('clear-policy').click();
    const dialog = await clearModal();
    expect(dialog.findContent().find('.aws-area-value-address')?.getElement()).toHaveTextContent(ARN);
    const cancel = dialog.findFooter()?.findAllButtons()[0];
    expect(cancel?.getElement()).toBeVisible();
    expect(cancel?.getElement()).toHaveTextContent('Cancel');
    cancel?.click();
    expect(PAGE.findModal()).toBeNull();
    writeButton('clear-policy').click();
    const dismiss = (await clearModal()).findHeader().findButton('[data-testid="subscription-settings-clear-dismiss"]');
    expect(dismiss?.getElement()).toHaveAccessibleName('Close dialog');
    dismiss?.click();
    expect(PAGE.findModal()).toBeNull();
    writeButton('clear-policy').click();
    const escape = await clearModal();
    fireEvent.keyDown(escape.findHeader().getElement(), { key: 'Escape', code: 'Escape', keyCode: 27 });
    expect(PAGE.findModal()).toBeNull();
    expect(api.setSubscriptionSetting).not.toHaveBeenCalled();
    expectPolicy(POLICY);
    expectValue('filter-policy-scope', 'Message attributes');
    choose('filter-policy-scope', 'MessageBody');
    choose('raw-message-delivery', 'true');
    expectValue('filter-policy-scope', 'Message body');
    await confirmClearWhilePending();
    write.resolve(undefined);
    await expectWriteSuccess();
    const close = headerButton(1).getElement();
    expect(close).toHaveTextContent('Close');
    await waitFor(() => {
      expect(PAGE.findModal()).toBeNull();
      expect(close).toHaveFocus();
      expect(close).toBeEnabled();
      expectReadStatus('Loading subscription settings');
    });
    readback.resolve({ RawMessageDelivery: 'false' });
    await waitFor(() => {
      expect(policyDescription()).toHaveTextContent('No filter policy');
      expect(writeButton('save-raw-delivery').isDisabled()).toBe(false);
    });
    expect(close).toHaveFocus();
    expect(close).toBeEnabled();
    expect(clearFeedback()?.getElement()).toBeEmptyDOMElement();
    expect(writeButton('clear-policy').isDisabled()).toBe(true);
    expect(api.setSubscriptionSetting).toHaveBeenCalledTimes(1);
    expectValue('filter-policy-scope', 'Not set');
    expectValue('raw-message-delivery', 'On');
    changePolicy(REPLACEMENT);
    writeButton('save-policy').click();
    expect(api.setSubscriptionSetting).toHaveBeenNthCalledWith(
      2,
      ENGINE,
      ARN,
      { name: 'FilterPolicy', value: REPLACEMENT },
      expect.any(AbortSignal),
    );
    await waitFor(() => {
      expect(writeButton('save-raw-delivery').isDisabled()).toBe(false);
      expectValue('filter-policy-scope', 'Message attributes');
    });
    expect(writeButton('save-policy').isDisabled()).toBe(true);
    expect(writeButton('save-scope').isDisabled()).toBe(true);
    expectValue('raw-message-delivery', 'On');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 681, T4: the options are described, raw delivery is unavailable for Lambda, and the dead-letter queue is a
// setting of its own.
// ---------------------------------------------------------------------------------------------------------------

const queueArn = (name: string) => `arn:aws:sqs:us-east-1:000000000000:${name}`;
const queueUrl = (name: string) => `https://127.0.0.1:9309/000000000000/${name}`;
const redrive = (name: string) => JSON.stringify({ deadLetterTargetArn: queueArn(name) });
const FUNCTION_ARN = 'arn:aws:lambda:us-east-1:000000000000:function:worker';

let queueNames: string[];
let listedKinds: string[];
/** Holds the answers of `ListQueues` while set. */
let listGate: Promise<void> | undefined;

/** The emulator's SQS behind the page's `fetch`: the session route, `ListQueues` and `GetQueueAttributes`. */
async function engine(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(String(input), init);
  if (new URL(request.url).pathname === '/__emuforge/session') {
    return Response.json({ token: 'token-681-s4' });
  }
  const operation = request.headers.get('x-amz-target')?.split('.').at(-1) ?? '';
  const body = JSON.parse((await request.text()) || '{}') as Record<string, unknown>;
  if (operation === 'ListQueues') {
    listedKinds.push('list');
    await listGate;
    return Response.json({ QueueUrls: queueNames.map(queueUrl) });
  }
  if (operation === 'GetQueueAttributes') {
    const name = String(body['QueueUrl']).split('/').at(-1) ?? '';
    return Response.json({ Attributes: { QueueArn: queueArn(name) } });
  }
  return Response.json({ __type: 'UnknownOperation', message: operation }, { status: 400 });
}

const deadLetter = () => fieldSelect('dead-letter-queue');
const deadLetterTrigger = () => deadLetter().findTrigger().getElement();

async function openDeadLetterList(expectedValue: string) {
  deadLetter().openDropdown();
  await waitFor(() => {
    expect(deadLetter().findDropdown().findOptionByValue(expectedValue)).not.toBeNull();
  });
}

const offered = () =>
  (deadLetter().findDropdown().findOptions() ?? []).map((option) => option.getElement().dataset['value']);

describe('subscription settings, the options and the dead-letter queue (issue 681, T4)', () => {
  beforeEach(() => {
    queueNames = ['orders', 'audit', 'ledger.fifo'];
    listedKinds = [];
    listGate = undefined;
    vi.stubGlobal('fetch', engine);
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(SETTINGS);
  });

  it('"Filter policy scope" → each option shows its sentence; "Raw message delivery" → On and Off each show theirs', async () => {
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    const scope = fieldSelect('filter-policy-scope');
    scope.openDropdown();
    expect(
      scope.findDropdown().findOptionByValue('MessageAttributes')?.findDescription()?.getElement(),
    ).toHaveTextContent("The filter policy is matched against the message's attributes.");
    expect(scope.findDropdown().findOptionByValue('MessageBody')?.findDescription()?.getElement()).toHaveTextContent(
      "The filter policy is matched against the message's body.",
    );
    const raw = fieldSelect('raw-message-delivery');
    raw.openDropdown();
    expect(raw.findDropdown().findOptionByValue('true')?.findDescription()?.getElement()).toHaveTextContent(
      'The subscription reads raw message delivery true.',
    );
    expect(raw.findDropdown().findOptionByValue('false')?.findDescription()?.getElement()).toHaveTextContent(
      'The subscription reads raw message delivery false.',
    );
  });

  it('a Lambda subscription → "Raw message delivery" cannot be changed and says why', async () => {
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [{ arn: ARN, endpoint: FUNCTION_ARN, protocol: 'lambda', pending: false }],
    });
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    expect(field('raw-message-delivery')?.findDescription()?.getElement()).toHaveTextContent(
      'A Lambda subscription does not take raw message delivery.',
    );
    expect(fieldSelect('raw-message-delivery').findTrigger().getElement()).toBeDisabled();
    expect(writeButton('save-raw-delivery').isDisabled()).toBe(true);
  });

  it('an SQS subscription → "Raw message delivery" can be changed, with no such reason', async () => {
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    expect(field('raw-message-delivery')?.findDescription()).toBeNull();
    expect(fieldSelect('raw-message-delivery').findTrigger().getElement()).not.toBeDisabled();
  });

  it('no RedrivePolicy → "Dead-letter queue" shows "None" with its sentence and its save is unavailable', async () => {
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    expect(deadLetterTrigger()).toHaveTextContent('None');
    expect(deadLetterTrigger()).toHaveTextContent("The subscription's dead-letter queue is removed.");
    expect(writeButton('save-dead-letter').isDisabled()).toBe(true);
    expect(field('dead-letter-queue')?.findDescription()?.getElement()).toHaveTextContent(
      "Only standard queues: a dead-letter queue is of the endpoint queue's type.",
    );
  });

  it('a policy naming a listed queue → that queue; one naming a queue the list lacks → its ARN, "Not in the emulator\'s list"', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue({ ...SETTINGS, RedrivePolicy: redrive('audit') });
    await openSettings();
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent('audit'));
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent(queueArn('audit')));
    expect(deadLetterTrigger()).not.toHaveTextContent("Not in the emulator's list");
    expect(writeButton('save-dead-letter').isDisabled()).toBe(true);
  });

  it('a policy naming a queue the list lacks → its ARN with "Not in the emulator\'s list", and the save unavailable', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue({ ...SETTINGS, RedrivePolicy: redrive('ghost') });
    await openSettings();
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent("Not in the emulator's list"));
    expect(deadLetterTrigger()).toHaveTextContent(queueArn('ghost'));
    expect(writeButton('save-dead-letter').isDisabled()).toBe(true);
  });

  it("a standard topic → the list is of standard queues and leaves out the subscription's own queue", async () => {
    queueNames = ['orders', 'audit', 'jobs', 'ledger.fifo'];
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    await openDeadLetterList(queueArn('audit'));
    expect(offered()).toEqual(['', queueArn('audit'), queueArn('jobs')]);
  });

  const topicOf = (fifo: boolean) =>
    ({ found: true, topic: { arn: TOPIC, fifo, contentBasedDeduplication: false } }) as const;
  const subscribed = (protocol: string, endpoint: string) => {
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [{ arn: ARN, endpoint, protocol, pending: false }],
    });
  };

  it.each([
    { type: 'standard', endpoint: 'orders', listed: 'audit', described: 'Only standard queues' },
    { type: 'FIFO', endpoint: 'orders.fifo', listed: 'ledger.fifo', described: 'Only FIFO queues' },
  ])(
    "a FIFO topic with a $type SQS endpoint → queues of the endpoint's kind without the endpoint, described so, and the chosen one saved",
    async ({ endpoint, listed, described }) => {
      queueNames = ['orders', 'orders.fifo', 'audit', 'ledger.fifo'];
      vi.mocked(api.getTopic).mockResolvedValue(topicOf(true));
      subscribed('sqs', queueArn(endpoint));
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      await openDeadLetterList(queueArn(listed));
      expect(offered()).toEqual(['', queueArn(listed)]);
      expect(field('dead-letter-queue')?.findDescription()?.getElement()).toHaveTextContent(
        `${described}: a dead-letter queue is of the endpoint queue's type.`,
      );
      deadLetter().selectOptionByValue(queueArn(listed));
      writeButton('save-dead-letter').click();
      await expectWriteSuccess();
      expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
        ENGINE,
        ARN,
        { name: 'RedrivePolicy', value: redrive(listed) },
        expect.any(AbortSignal),
      );
    },
  );

  it.each([
    { type: 'standard', fifo: false, listed: ['orders', 'audit'], described: 'Only standard queues' },
    { type: 'FIFO', fifo: true, listed: ['ledger.fifo'], described: 'Only FIFO queues' },
  ])(
    "a $type topic with an endpoint of another protocol → queues of the topic's kind, described so",
    async ({ fifo, listed, described }) => {
      vi.mocked(api.getTopic).mockResolvedValue(topicOf(fifo));
      subscribed('lambda', FUNCTION_ARN);
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      await openDeadLetterList(queueArn(listed[0] ?? ''));
      expect(offered()).toEqual(['', ...listed.map(queueArn)]);
      expect(field('dead-letter-queue')?.findDescription()?.getElement()).toHaveTextContent(
        `${described}: a dead-letter queue is of the topic's type.`,
      );
    },
  );

  it.each([
    { topic: 'standard', type: 'standard', endpoint: 'orders', listed: 'audit', described: 'Only standard queues' },
    { topic: 'FIFO', type: 'standard', endpoint: 'orders', listed: 'audit', described: 'Only standard queues' },
    { topic: 'FIFO', type: 'FIFO', endpoint: 'orders.fifo', listed: 'ledger.fifo', described: 'Only FIFO queues' },
  ])(
    "GetTopicAttributes answered 501 to the panel, a $topic topic with a $type SQS endpoint → queues of the endpoint's kind are offered, there and in the panel opened again; not sent again",
    async ({ topic, endpoint, listed, described }) => {
      queueNames = ['orders', 'orders.fifo', 'audit', 'ledger.fifo'];
      subscribed('sqs', queueArn(endpoint));
      vi.mocked(api.getTopic)
        .mockResolvedValueOnce(topicOf(topic === 'FIFO'))
        .mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'GetTopicAttributes' }));
      const expectOffered = async () => {
        await waitFor(() => expectPolicy(POLICY));
        await openDeadLetterList(queueArn(listed));
        expect(offered()).toEqual(['', queueArn(listed)]);
        expect(deadLetter().findDropdown().getElement()).not.toHaveTextContent('Loading queues');
        expect(field('dead-letter-queue')?.findDescription()?.getElement()).toHaveTextContent(described);
        expect(field('dead-letter-queue')?.findError()).toBeNull();
      };
      await openSettings();
      await expectOffered();
      expect(headerButton(1).getElement()).toHaveTextContent('Close');
      headerButton(1).click();
      await waitFor(() => expect(editor()).toBeNull());

      settingsOpener().click();
      await expectOffered();
      deadLetter().selectOptionByValue(queueArn(listed));
      writeButton('save-dead-letter').click();
      await expectWriteSuccess();
      expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
        ENGINE,
        ARN,
        { name: 'RedrivePolicy', value: redrive(listed) },
        expect.any(AbortSignal),
      );
      expect(api.getTopic).toHaveBeenCalledTimes(2);
    },
  );

  it('another queue chosen, save → RedrivePolicy with the JSON naming its ARN', async () => {
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    await openDeadLetterList(queueArn('audit'));
    deadLetter().selectOptionByValue(queueArn('audit'));
    expect(writeButton('save-dead-letter').isDisabled()).toBe(false);
    writeButton('save-dead-letter').click();
    await waitFor(() => {
      expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
        ENGINE,
        ARN,
        { name: 'RedrivePolicy', value: redrive('audit') },
        expect.any(AbortSignal),
      );
    });
    await expectWriteSuccess();
  });

  it('"None", save → the attribute is sent with no value', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue({ ...SETTINGS, RedrivePolicy: redrive('audit') });
    await openSettings();
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent(queueArn('audit')));
    deadLetter().openDropdown();
    deadLetter().selectOptionByValue('');
    expect(deadLetterTrigger()).toHaveTextContent("The subscription's dead-letter queue is removed.");
    writeButton('save-dead-letter').click();
    await waitFor(() => {
      expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
        ENGINE,
        ARN,
        { name: 'RedrivePolicy', value: '' },
        expect.any(AbortSignal),
      );
    });
  });

  it("(order) after a save, the subscription's attributes answer before the queue list → the field shows the saved queue", async () => {
    const readback = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.getSubscriptionSettings).mockResolvedValueOnce(SETTINGS).mockReturnValueOnce(readback.promise);
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    await openDeadLetterList(queueArn('audit'));
    deadLetter().selectOptionByValue(queueArn('audit'));
    let release: () => void = () => undefined;
    listGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    writeButton('save-dead-letter').click();
    await expectWriteSuccess();
    readback.resolve({ ...SETTINGS, RedrivePolicy: redrive('audit') });
    await waitFor(() => expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent(queueArn('audit')));
    expect(deadLetterTrigger()).not.toHaveTextContent("Not in the emulator's list");
    release();
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent('audit'));
    expect(deadLetterTrigger()).not.toHaveTextContent("Not in the emulator's list");
    expect(writeButton('save-dead-letter').isDisabled()).toBe(true);
  });

  it("(order) after a save, the queue list answers before the subscription's attributes → the field shows the saved queue", async () => {
    const readback = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.getSubscriptionSettings).mockResolvedValueOnce(SETTINGS).mockReturnValueOnce(readback.promise);
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    await openDeadLetterList(queueArn('audit'));
    deadLetter().selectOptionByValue(queueArn('audit'));
    writeButton('save-dead-letter').click();
    await expectWriteSuccess();
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent('audit'));
    expect(deadLetterTrigger()).not.toHaveTextContent("Not in the emulator's list");
    readback.resolve({ ...SETTINGS, RedrivePolicy: redrive('audit') });
    await waitFor(() => expect(readStatus()).toBeNull());
    expect(deadLetterTrigger()).toHaveTextContent('audit');
    expect(deadLetterTrigger()).not.toHaveTextContent("Not in the emulator's list");
    expect(writeButton('save-dead-letter').isDisabled()).toBe(true);
  });

  it('the emulator refuses the save → the failure is shown at the setting and the choice is kept', async () => {
    vi.mocked(api.setSubscriptionSetting).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'SetSubscriptionAttributes',
        code: 'InvalidParameter',
        message: 'Invalid parameter: RedrivePolicy',
      }),
    );
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    await openDeadLetterList(queueArn('audit'));
    deadLetter().selectOptionByValue(queueArn('audit'));
    writeButton('save-dead-letter').click();
    await waitFor(() => {
      expect(screen.getByText(/The dead-letter queue was not saved\./)).toBeVisible();
    });
    expect(flash('error')?.getElement()).toHaveTextContent('InvalidParameter');
    expect(deadLetterTrigger()).toHaveTextContent('audit');
    expect(writeButton('save-dead-letter').isDisabled()).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 546, R1: the saved dead-letter queue and its link, apart from the choice in the editor.
// ---------------------------------------------------------------------------------------------------------------

describe('the saved dead-letter queue (issue 546, R1)', () => {
  beforeEach(() => {
    queueNames = ['orders', 'audit', 'jobs'];
    listedKinds = [];
    listGate = undefined;
    vi.stubGlobal('fetch', engine);
  });

  const withQueue = (arn: string): api.SubscriptionSettingsAttributes => ({
    ...SETTINGS,
    RedrivePolicy: JSON.stringify({ deadLetterTargetArn: arn }),
  });
  const saved = () => editor()?.findContent().find('[data-testid="subscription-saved-dead-letter-queue"]');
  const savedText = () => saved()?.getElement().textContent ?? '';
  const link = () => saved()?.findLink()?.getElement() ?? null;
  const href = (name: string) => `/aws/sqs/queues/queue/${encodeURIComponent(name)}`;
  const lookups = () => vi.mocked(api.isQueueHeld).mock.calls.map((call) => call[1]);

  async function expectLink(name: string) {
    await waitFor(() => {
      expect(link()).toHaveTextContent('View dead-letter queue');
      expect(link()).toHaveAttribute('href', href(name));
    });
  }

  async function chooseQueue(name: string | undefined) {
    if (name === undefined) {
      deadLetter().openDropdown();
      deadLetter().selectOptionByValue('');
    } else {
      await openDeadLetterList(queueArn(name));
      deadLetter().selectOptionByValue(queueArn(name));
    }
  }

  it('opened → read by the subscription ARN, the queue looked up by its full ARN and linked to its page', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(queueArn('audit')));
    await openSettings();
    await expectLink('audit');
    expect(vi.mocked(api.getSubscriptionSettings).mock.calls.map((call) => call[1])).toEqual([ARN]);
    expect(lookups()).toEqual([queueArn('audit')]);
    expect(savedText()).toContain(queueArn('audit'));
  });

  it('the endpoint queue saved elsewhere, which the choices leave out → linked all the same', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(ENDPOINT));
    await openSettings();
    await expectLink('orders');
    await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent("Not in the emulator's list"));
  });

  it('a name with a character an address encodes → the link holds it encoded', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(queueArn('a%b')));
    await openSettings();
    await expectLink('a%b');
    expect(link()).toHaveAttribute('href', '/aws/sqs/queues/queue/a%25b');
  });

  it.each([
    ['no policy', undefined, 'None'],
    ['a policy that is no JSON', 'not json', 'not json'],
    ['a policy without a target', '{"other":1}', '{"other":1}'],
  ])('%s → no link and no lookup', async (_, policy, shown) => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue({
      ...SETTINGS,
      ...(policy === undefined ? {} : { RedrivePolicy: policy }),
    });
    await openSettings();
    await waitFor(() => expect(savedText()).toContain(shown));
    expect(link()).toBeNull();
    expect(lookups()).toEqual([]);
  });

  it.each([
    ['missing here', queueArn('ghost')],
    ['of the same name in another account', 'arn:aws:sqs:us-east-1:111111111111:audit'],
    ['of the same name in another Region', 'arn:aws:sqs:eu-west-1:000000000000:audit'],
  ])('a queue %s → the saved ARN stays, without a link', async (_, arn) => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(arn));
    vi.mocked(api.isQueueHeld).mockResolvedValue(false);
    await openSettings();
    await waitFor(() => expect(savedText()).toContain('The emulator holds no queue with this ARN.'));
    // Free text of the area, which never breaks inside a word that fits its line.
    expect(screen.getByText('The emulator holds no queue with this ARN.')).toHaveClass('aws-area-value-text');
    expect(savedText()).toContain(arn);
    expect(link()).toBeNull();
    expect(lookups()).toEqual([arn]);
  });

  it('while the queue is looked up → the saved ARN, without a link', async () => {
    const lookup = hold<boolean>();
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(queueArn('audit')));
    vi.mocked(api.isQueueHeld).mockReturnValue(lookup.promise);
    await openSettings();
    await waitFor(() => expect(savedText()).toContain('Looking up the queue'));
    expect(savedText()).toContain(queueArn('audit'));
    expect(link()).toBeNull();
    lookup.resolve(true);
    await expectLink('audit');
  });

  it('a lookup that fails → the saved ARN and the reason, no link; "Retry" looks it up again', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(queueArn('audit')));
    vi.mocked(api.isQueueHeld).mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: 'GetQueueUrl', code: 'InternalError', message: 'it broke' }),
    );
    await openSettings();
    await waitFor(() => expect(savedText()).toContain('InternalError: it broke'));
    expect(savedText()).toContain(queueArn('audit'));
    expect(link()).toBeNull();
    const [, retry] = saved()?.findAllButtons() ?? [];
    expect(retry?.getElement()).toHaveTextContent('Retry');
    retry?.click();
    await expectLink('audit');
    expect(lookups()).toEqual([queueArn('audit'), queueArn('audit')]);
  });

  it('another queue chosen and not saved → the link stays on the saved one', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(queueArn('audit')));
    await openSettings();
    await expectLink('audit');
    await chooseQueue('jobs');
    expect(deadLetterTrigger()).toHaveTextContent('jobs');
    await expectLink('audit');
    expect(lookups()).toEqual([queueArn('audit')]);
  });

  it.each([
    ['another queue', 'jobs', redrive('jobs')],
    ['"None"', undefined, ''],
  ])(
    '%s saved, the list read first and the earlier lookup answered last → the link follows the settings read back',
    async (_, name, value) => {
      const earlier = hold<boolean>();
      const readback = hold<api.SubscriptionSettingsAttributes>();
      vi.mocked(api.getSubscriptionSettings)
        .mockResolvedValueOnce(withQueue(queueArn('audit')))
        .mockReturnValueOnce(readback.promise);
      vi.mocked(api.isQueueHeld).mockReturnValueOnce(earlier.promise).mockResolvedValue(true);
      await openSettings();
      await waitFor(() => expect(savedText()).toContain('Looking up the queue'));
      await waitFor(() => expect(deadLetterTrigger()).toHaveTextContent('audit'));
      await chooseQueue(name);
      writeButton('save-dead-letter').click();
      await expectWriteSuccess();
      expect(api.setSubscriptionSetting).toHaveBeenCalledExactlyOnceWith(
        ENGINE,
        ARN,
        { name: 'RedrivePolicy', value },
        expect.any(AbortSignal),
      );
      // The list has answered; the settings have not.
      await waitFor(() => expect(api.listSubscriptions).toHaveBeenCalledTimes(2));
      expect(link()).toBeNull();
      readback.resolve(name === undefined ? SETTINGS : withQueue(queueArn(name)));
      if (name === undefined) {
        await waitFor(() => expect(savedText()).toContain('None'));
      } else {
        await expectLink(name);
      }
      await act(async () => {
        earlier.resolve(true);
        await earlier.promise;
      });
      expect(savedText()).not.toContain(queueArn('audit'));
      if (name === undefined) {
        expect(link()).toBeNull();
      } else {
        expect(link()).toHaveAttribute('href', href(name));
      }
    },
  );

  it('a refused save → the reason, and the choice and the earlier link stay', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(queueArn('audit')));
    vi.mocked(api.setSubscriptionSetting).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'SetSubscriptionAttributes',
        code: 'InvalidParameter',
        message: 'Invalid parameter: RedrivePolicy',
      }),
    );
    await openSettings();
    await expectLink('audit');
    await chooseQueue('jobs');
    writeButton('save-dead-letter').click();
    await waitFor(() => expect(flash('error')?.getElement()).toHaveTextContent('Invalid parameter: RedrivePolicy'));
    expect(deadLetterTrigger()).toHaveTextContent('jobs');
    await expectLink('audit');
  });

  it('saved, then the settings cannot be read → the success and the failed read apart, no link to the earlier queue', async () => {
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce(withQueue(queueArn('audit')))
      .mockRejectedValue(notFound('GetSubscriptionAttributes'));
    await openSettings();
    await expectLink('audit');
    await chooseQueue('jobs');
    writeButton('save-dead-letter').click();
    await expectWriteSuccess();
    await waitFor(() => expectReadErrorDetail('NotFound: Subscription does not exist'));
    expect(flash('success')).toBeDefined();
    expect(link()).toBeNull();
    expect(savedText()).toContain('From an earlier read.');
  });

  it.each([
    [
      'unavailable',
      new RequestError({ kind: 'not-implemented', operation: 'GetQueueUrl' }),
      ['Not implemented by the emulator', 'GetQueueUrl'],
      false,
    ],
    [
      'denied',
      new RequestError({ kind: 'access-denied', operation: 'GetQueueUrl', message: 'no policy allows it' }),
      ['Access denied', 'no policy allows it'],
      true,
    ],
    [
      'without an answer of the emulator',
      new RequestError({ kind: 'emulator-did-not-answer', operation: 'GetQueueUrl', message: 'timed out' }),
      ['The emulator did not answer', 'timed out'],
      true,
    ],
    [
      'without an answer of the engine',
      new RequestError({ kind: 'engine-did-not-answer', operation: 'GetQueueUrl' }),
      [`The EmuForge engine at ${ENGINE} did not answer`],
      true,
    ],
  ])('the lookup %s → said so beside the saved ARN, and the editor still saves', async (_, error, words, retried) => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(withQueue(queueArn('audit')));
    vi.mocked(api.isQueueHeld).mockRejectedValue(error);
    await openSettings();
    for (const word of words) {
      await waitFor(() => expect(savedText()).toContain(word));
    }
    expect(savedText()).toContain(queueArn('audit'));
    expect(link()).toBeNull();
    expect(savedText().includes('Retry')).toBe(retried);
    await chooseQueue('jobs');
    expect(writeButton('save-dead-letter').isDisabled()).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 546, final critique round 5: what the panel keeps and says while its settings are read again.
// ---------------------------------------------------------------------------------------------------------------

describe('the settings read again in the open panel (issue 546)', () => {
  beforeEach(() => {
    queueNames = ['orders', 'audit'];
    listedKinds = [];
    listGate = undefined;
    vi.stubGlobal('fetch', engine);
  });

  const said = () => editor()?.findContent().find('.aws-area-announcer')?.getElement();
  const savedQueue = () =>
    editor()?.findContent().find('[data-testid="subscription-saved-dead-letter-queue"]')?.getElement();

  function heldReads(first: api.SubscriptionSettingsAttributes) {
    const again = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.getSubscriptionSettings).mockResolvedValueOnce(first).mockReturnValueOnce(again.promise);
    return again;
  }

  it.each(['{Enter}', ' '])(
    '"Refresh" pressed with "%s" → it keeps focus and reads once until the answer',
    async (key) => {
      const user = userEvent.setup();
      const again = heldReads(SETTINGS);
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      const refresh = refreshSettings();
      const target = refresh.getElement();
      target.focus();
      await user.keyboard(key);
      await waitFor(() => expect(refresh.findLoadingIndicator()).not.toBeNull());
      expect(target).toHaveFocus();
      // Not natively disabled, which drops the focus in a browser.
      expect(target).not.toBeDisabled();
      expect(refresh.isDisabled()).toBe(true);
      await user.keyboard(key);
      refresh.click();
      expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2);

      again.resolve({ ...SETTINGS, FilterPolicy: REPLACEMENT });
      await waitFor(() => expectPolicy(REPLACEMENT));
      expect(refreshSettings().getElement()).toBe(target);
      expect(target).toHaveFocus();
      expect(refresh.isDisabled()).toBe(false);
      expect(refresh.findLoadingIndicator()).toBeNull();
    },
  );

  it('"Refresh" answered 501 → unavailable with the operation named, focus kept, nothing sent again', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce(SETTINGS)
      .mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'GetSubscriptionAttributes' }));
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    const refresh = refreshSettings();
    const target = refresh.getElement();
    target.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expectReadStatus('Not implemented by the emulator'));
    expect(target).toHaveFocus();
    expect(target).not.toBeDisabled();
    expect(refresh.isDisabled()).toBe(true);
    expect(target).toHaveAccessibleDescription('Not implemented by the emulator: GetSubscriptionAttributes.');
    await user.keyboard('{Enter} ');
    expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2);
    expect(policyTextarea()).toBeDisabled();
    expect(said()).toHaveTextContent('Not implemented by the emulator');
  });

  it.each(['the topic\'s "Refresh"', 'a reconnection'])(
    'the settings answered 501, then %s → the other reads sent again, the settings not, still unavailable',
    async (trigger) => {
      vi.mocked(api.getSubscriptionSettings)
        .mockResolvedValueOnce(SETTINGS)
        .mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'GetSubscriptionAttributes' }));
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      refreshSettings().click();
      await waitFor(() => expectReadStatus('Not implemented by the emulator'));
      // The topic is read for the page and for the panel.
      const sent = () =>
        [api.getTopic, api.listSubscriptions, api.readDelivery, api.getSubscriptionSettings].map(
          (read) => vi.mocked(read).mock.calls.length,
        );
      expect(sent()).toEqual([2, 1, 1, 2]);
      const expectUnavailable = () => {
        expectReadStatus('Not implemented by the emulator');
        expectReadErrorDetail(
          'The emulator answered 501 Not Implemented for GetSubscriptionAttributes, so Studio cannot show the subscription settings.',
        );
        expect(refreshSettings().isDisabled()).toBe(true);
        expect(refreshSettings().findLoadingIndicator()).toBeNull();
      };

      for (const round of [1, 2]) {
        if (trigger === 'a reconnection') {
          connect({
            engineOrigin: ENGINE,
            result: {
              kind: 'emulator-unreachable',
              checkedAt: 0,
              emulator: EMULATOR,
              reason: 'not_started',
              message: '',
            },
          });
          connect(connection);
        } else {
          const refresh = PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findButton();
          expect(refresh?.getElement()).toHaveAccessibleName('Refresh');
          refresh?.click();
        }
        await waitFor(() => expect(sent()).toEqual([2 + 2 * round, 1 + round, 1 + round, 2]));
        await waitFor(() => expect(PAGE.findTable()?.findRows()).toHaveLength(1));
        expectUnavailable();
      }

      // Opened anew, the panel knows it too.
      headerButton(1).click();
      expect(editor()).toBeNull();
      settingsOpener().click();
      expectUnavailable();
      expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2);
    },
  );

  it('typing in the filter policy when a read starts → read-only with its focus and text, every write locked, then typed on', async () => {
    const user = userEvent.setup();
    const again = heldReads(SETTINGS);
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    const textarea = policyTextarea() as HTMLTextAreaElement;
    changePolicy('draft');
    textarea.focus();
    // A click by script moves no focus, as a read that a reconnection starts.
    refreshSettings().click();
    await waitFor(() => expectReadStatus('Loading subscription settings'));
    expect(textarea).toHaveFocus();
    expect(textarea).not.toBeDisabled();
    expect(textarea.readOnly).toBe(true);
    await user.keyboard('x');
    expectPolicy('draft');
    for (const id of [...SAVE_ACTIONS, 'clear-policy', 'save-dead-letter']) {
      expect(writeButton(id).isDisabled()).toBe(true);
    }

    again.resolve({ ...SETTINGS });
    await waitFor(() => expect(textarea.readOnly).toBe(false));
    expect(policyTextarea()).toBe(textarea);
    expect(textarea).toHaveFocus();
    await user.keyboard('x');
    expectPolicy('draftx');
    expect(writeButton('save-policy').isDisabled()).toBe(false);
  });

  it('a write in flight → the filter policy stays disabled, not read-only', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(SETTINGS);
    vi.mocked(api.setSubscriptionSetting).mockReturnValue(new Promise(() => undefined));
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    choose('raw-message-delivery', 'true');
    writeButton('save-raw-delivery').click();
    await waitFor(() => expect(policyTextarea()).toBeDisabled());
    expect(policyTextarea()?.readOnly).toBe(false);
  });

  it.each([
    ['no saved queue', undefined, 'None', false],
    ['a policy without a target', '{"other":1}', 'names no dead-letter queue', false],
    ['a saved queue', redrive('audit'), queueArn('audit'), true],
  ])('%s read again → the queue is said to be read only when there is one', async (_, policy, shown, spoken) => {
    const again = heldReads({ ...SETTINGS, ...(policy === undefined ? {} : { RedrivePolicy: policy }) });
    await openSettings();
    await waitFor(() => expect(savedQueue()).toHaveTextContent(shown));
    refreshSettings().click();
    await waitFor(() => expectReadStatus('Loading subscription settings'));
    expect(savedQueue()).toHaveTextContent(shown);
    expect(savedQueue()?.textContent.includes('Reading the saved queue again')).toBe(spoken);
    again.resolve({ ...SETTINGS });
    await waitFor(() => expect(readStatus()).toBeNull());
  });

  it("the panel's read → its start and its end announced in a region of its own, each time", async () => {
    const opened = hold<api.SubscriptionSettingsAttributes>();
    const again = hold<api.SubscriptionSettingsAttributes>();
    vi.mocked(api.getSubscriptionSettings)
      .mockReturnValueOnce(opened.promise)
      .mockReturnValueOnce(again.promise)
      .mockRejectedValueOnce(notFound('GetSubscriptionAttributes'));
    await openSettings();
    const region = said();
    expect(region).toHaveAttribute('aria-live', 'polite');
    await waitFor(() => expect(region?.textContent).toBe('Loading subscription settings'));
    opened.resolve(SETTINGS);
    await waitFor(() => expect(region?.textContent).toBe('Subscription settings loaded'));
    refreshSettings().click();
    await waitFor(() => expect(region?.textContent).toBe('Loading subscription settings'));
    again.resolve({ ...SETTINGS });
    await waitFor(() => expect(region?.textContent).toBe('Subscription settings loaded'));
    refreshSettings().click();
    await waitFor(() => expect(region?.textContent).toBe('The subscription settings could not be read'));
    expect(said()).toBe(region);
    expect(screen.queryByText('Topic refreshed')).toBeNull();
  });

  it('the topic\'s "Refresh" → "Topic refreshed" as before, while the panel says its own read is still going', async () => {
    const again = heldReads(SETTINGS);
    await openSettings();
    await waitFor(() => expect(said()).toHaveTextContent('Subscription settings loaded'));
    PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findButton()?.click();
    await waitFor(() => expect(screen.getByText('Topic refreshed')).toBeInTheDocument());
    expect(said()?.textContent).toBe('Loading subscription settings');
    again.resolve({ ...SETTINGS });
    await waitFor(() => expect(said()?.textContent).toBe('Subscription settings loaded'));
    expect(screen.getByText('Topic refreshed')).toBeInTheDocument();
  });

  // Final critique round 6: focus stays in the panel when a read takes away what holds it, and the draft can be copied.

  const savedLink = () =>
    editor()?.findContent().find('[data-testid="subscription-saved-dead-letter-queue"]')?.findLink()?.getElement();

  it.each([
    ['{Enter}', 'answered'],
    [' ', 'answered'],
    ['{Enter}', 'failed again'],
    [' ', 'failed again'],
  ])('"Retry" pressed with "%s", then %s → focus on the panel\'s "Refresh" throughout', async (key, outcome) => {
    const user = userEvent.setup();
    const again = hold<undefined>();
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce(SETTINGS)
      .mockRejectedValueOnce(notFound('GetSubscriptionAttributes'))
      .mockReturnValueOnce(
        again.promise.then(() => {
          if (outcome === 'failed again') {
            throw notFound('GetSubscriptionAttributes');
          }
          return { ...SETTINGS, FilterPolicy: REPLACEMENT };
        }),
      );
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    refreshSettings().click();
    await waitFor(() => expectReadStatus('The subscription settings could not be read'));
    const target = refreshSettings().getElement();
    const retry = readStatus()?.findButton()?.getElement();
    expect(retry).toHaveTextContent('Retry');
    retry?.focus();
    await user.keyboard(key);
    await waitFor(() => expectReadStatus('Loading subscription settings'));
    expect(target).toHaveFocus();
    // The press that moved the focus is not a press of "Refresh" as well, and a second one sends nothing.
    await user.keyboard(key);
    expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(3);

    again.resolve(undefined);
    if (outcome === 'failed again') {
      await waitFor(() => expect(readStatus()?.findButton()?.getElement()).toHaveTextContent('Retry'));
    } else {
      await waitFor(() => expectPolicy(REPLACEMENT));
    }
    expect(refreshSettings().getElement()).toBe(target);
    expect(target).toHaveFocus();
    expect(target).not.toBeDisabled();
  });

  it('"Retry" after a first read that failed → focus on "Refresh" and kept when the settings arrive', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSubscriptionSettings)
      .mockRejectedValueOnce(notFound('GetSubscriptionAttributes'))
      .mockResolvedValueOnce(SETTINGS);
    await openSettings();
    await waitFor(() => expect(readStatus()?.findButton()).not.toBeNull());
    readStatus()?.findButton()?.getElement().focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expectPolicy(POLICY));
    expect(refreshSettings().getElement()).toHaveFocus();
  });

  it.each([
    ['"Save filter policy"', () => writeButton('save-policy').getElement()],
    ['the raw message delivery select', () => fieldSelect('raw-message-delivery').findTrigger().getElement()],
    ['"View dead-letter queue"', () => savedLink()],
  ])('%s focused when a read starts → focus moves to "Refresh" and stays, every write locked', async (_, held) => {
    const again = heldReads({ ...SETTINGS, RedrivePolicy: redrive('audit') });
    await openSettings();
    await waitFor(() => expect(savedLink()).toBeDefined());
    changePolicy(REPLACEMENT);
    const element = held();
    element?.focus();
    expect(element).toHaveFocus();
    refreshSettings().click();
    await waitFor(() => expectReadStatus('Loading subscription settings'));
    const target = refreshSettings().getElement();
    expect(target).toHaveFocus();
    expect(savedLink()).toBeUndefined();
    for (const id of [...SAVE_ACTIONS, 'clear-policy', 'save-dead-letter']) {
      expect(writeButton(id).isDisabled()).toBe(true);
    }
    again.resolve({ ...SETTINGS, RedrivePolicy: redrive('audit') });
    await waitFor(() => expect(savedLink()).toBeDefined());
    expect(target).toHaveFocus();
  });

  it('a save pressed by keyboard → once its readback locks the button, focus is on "Refresh"', async () => {
    const user = userEvent.setup();
    const again = heldReads(SETTINGS);
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    changePolicy(REPLACEMENT);
    writeButton('save-policy').getElement().focus();
    await user.keyboard('{Enter}');
    await expectWriteSuccess();
    await waitFor(() => expect(writeButton('save-policy').getElement()).toBeDisabled());
    expect(refreshSettings().getElement()).toHaveFocus();
    again.resolve({ ...SETTINGS, FilterPolicy: REPLACEMENT });
    await waitFor(() => expect(readStatus()).toBeNull());
    expect(refreshSettings().getElement()).toHaveFocus();
  });

  it('focus outside the panel, or on nothing, when a read starts → left where it is', async () => {
    vi.mocked(api.getSubscriptionSettings).mockImplementation(async () => ({ ...SETTINGS }));
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    const save = writeButton('save-policy').getElement();
    changePolicy(REPLACEMENT);
    save.focus();
    const opener = settingsOpener().getElement();
    opener.focus();
    refreshSettings().click();
    await waitFor(() => expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(readStatus()).toBeNull());
    expect(opener).toHaveFocus();

    save.focus();
    save.blur();
    refreshSettings().click();
    await waitFor(() => expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(readStatus()).toBeNull());
    expect(document.body).toHaveFocus();
  });

  it('typing when a read fails → the draft stays focused and read-only to copy, writes locked, no link', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSubscriptionSettings)
      .mockResolvedValueOnce({ ...SETTINGS, RedrivePolicy: redrive('audit') })
      .mockRejectedValueOnce(notFound('GetSubscriptionAttributes'));
    await openSettings();
    await waitFor(() => expect(savedLink()).toBeDefined());
    const textarea = policyTextarea() as HTMLTextAreaElement;
    changePolicy('draft');
    textarea.focus();
    refreshSettings().click();
    await waitFor(() => expectReadStatus('The subscription settings could not be read'));
    expect(policyTextarea()).toBe(textarea);
    expect(textarea).toHaveFocus();
    expect(textarea).not.toBeDisabled();
    expect(textarea.readOnly).toBe(true);
    await user.keyboard('x');
    expectPolicy('draft');
    for (const id of [...SAVE_ACTIONS, 'clear-policy', 'save-dead-letter']) {
      expect(writeButton(id).isDisabled()).toBe(true);
    }
    expect(savedLink()).toBeUndefined();
    // Free text of the area, which never breaks inside a word that fits its line.
    expect(screen.getByText('From an earlier read. The subscription settings could not be read again.')).toHaveClass(
      'aws-area-value-text',
    );
  });

  it.each([true, false])(
    'typing, a read answered 501 (at once: %s) → the filter policy disabled, focus on "Refresh"',
    async (atOnce) => {
      const again = hold<undefined>();
      vi.mocked(api.getSubscriptionSettings)
        .mockResolvedValueOnce(SETTINGS)
        .mockReturnValueOnce(
          again.promise.then(() => {
            throw new RequestError({ kind: 'not-implemented', operation: 'GetSubscriptionAttributes' });
          }),
        );
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      policyTextarea()?.focus();
      refreshSettings().click();
      if (!atOnce) {
        await waitFor(() => expectReadStatus('Loading subscription settings'));
        expect(policyTextarea()).toHaveFocus();
      }
      again.resolve(undefined);
      await waitFor(() => expectReadStatus('Not implemented by the emulator'));
      expect(policyTextarea()).toBeDisabled();
      expect(refreshSettings().getElement()).toHaveFocus();
    },
  );

  describe('"Retry" of the saved queue\'s lookup', () => {
    /** The bottom of the bars that stay over the top of the page at 390 pixels, breadcrumbs included. */
    const BARS = 106;
    const refusedLookup = () =>
      new RequestError({ kind: 'other', operation: 'GetQueueUrl', code: 'InternalError', message: 'it broke' });
    /** The button after the copy control of the saved ARN: "Retry", while there is one. */
    const queueRetry = () => {
      const block = editor()?.findContent().find('[data-testid="subscription-saved-dead-letter-queue"]');
      const [, retry] = block?.findAllButtons() ?? [];
      if (retry === undefined) {
        return null;
      }
      expect(retry.getElement()).toHaveTextContent('Retry');
      return retry.getElement();
    };

    /** The panel with a lookup that failed, and the next one held. */
    async function failedLookup() {
      const lookup = hold<boolean | 'refused'>();
      vi.mocked(api.getSubscriptionSettings).mockResolvedValue({ ...SETTINGS, RedrivePolicy: redrive('audit') });
      vi.mocked(api.isQueueHeld)
        .mockRejectedValueOnce(refusedLookup())
        .mockReturnValueOnce(
          lookup.promise.then((answer) => {
            if (answer === 'refused') {
              throw refusedLookup();
            }
            return answer;
          }),
        );
      await openSettings();
      await waitFor(() => expect(queueRetry()).toBeVisible());
      return lookup;
    }

    /** Lays the queue's block out `top` pixels below the top of the view, until it is scrolled into the middle. */
    function layOutBlock(top: number) {
      const block = savedQueue() as HTMLElement;
      let at = top;
      const reveal = vi.fn(() => {
        at = 340;
      });
      const revealRefresh = vi.fn();
      vi.spyOn(block, 'getBoundingClientRect').mockImplementation(() => new DOMRect(40, at, 310, 160));
      Object.defineProperty(block, 'scrollIntoView', { value: reveal });
      Object.defineProperty(refreshSettings().getElement(), 'scrollIntoView', { value: revealRefresh });
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: (_: number, y: number) => (y < 0 || y > 844 ? null : y < BARS ? document.body : block),
      });
      return {
        block,
        reveal,
        revealRefresh,
        moveTo: (next: number) => {
          at = next;
        },
      };
    }

    afterEach(() => {
      Reflect.deleteProperty(document, 'elementFromPoint');
    });

    describe.each([
      ['in clear view', 300, 0],
      ['under the bars', 60, 1],
      ['with its last line below the view', 700, 1],
    ])('the block %s', (_, top, scrolls) => {
      it.each([
        ['{Enter}', 'held', true],
        [' ', 'held', true],
        ['{Enter}', 'not held', false],
        ['{Enter}', 'refused again', 'refused'],
        [' ', 'refused again', 'refused'],
      ] as const)(
        'pressed with "%s", then %s → focus and the answer stay at the block',
        async (key, _outcome, answer) => {
          const user = userEvent.setup();
          const lookup = await failedLookup();
          const { block, reveal, revealRefresh } = layOutBlock(top);
          const retry = queueRetry();
          retry?.focus();
          await user.keyboard(key);
          await waitFor(() => expect(savedQueue()).toHaveTextContent('Looking up the queue'));
          // The same button, loading: not natively disabled, which drops the focus in a browser.
          expect(queueRetry()).toBe(retry);
          expect(retry).toHaveFocus();
          expect(retry).not.toBeDisabled();
          expect(retry).toHaveAttribute('aria-disabled', 'true');
          await user.keyboard(key);
          expect(api.isQueueHeld).toHaveBeenCalledTimes(2);

          lookup.resolve(answer);
          await waitFor(() => expect(savedQueue()).not.toHaveTextContent('Looking up the queue'));
          if (answer === 'refused') {
            expect(savedQueue()).toHaveTextContent('InternalError: it broke');
            expect(queueRetry()).toBe(retry);
            expect(retry).toHaveFocus();
            expect(retry).not.toHaveAttribute('aria-disabled', 'true');
          } else {
            expect(queueRetry()).toBeNull();
            expect(savedLink() !== undefined).toBe(answer);
            expect(block).toHaveFocus();
            expect(block).toHaveAccessibleName('Saved dead-letter queue');
          }
          expect(savedQueue()).toBe(block);
          expect(reveal).toHaveBeenCalledTimes(scrolls);
          expect(revealRefresh).not.toHaveBeenCalled();
          expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(1);
        },
      );
    });

    it.each([
      ['held', true],
      ['refused again', 'refused'],
    ] as const)('the block out of clear view when the answer comes (%s) → brought back once', async (_, answer) => {
      const lookup = await failedLookup();
      const { reveal, moveTo } = layOutBlock(300);
      queueRetry()?.click();
      await waitFor(() => expect(savedQueue()).toHaveTextContent('Looking up the queue'));
      expect(reveal).not.toHaveBeenCalled();
      moveTo(60);
      lookup.resolve(answer);
      await waitFor(() => expect(savedQueue()).not.toHaveTextContent('Looking up the queue'));
      expect(reveal).toHaveBeenCalledExactlyOnceWith({ block: 'center', inline: 'nearest' });
    });

    it.each([
      ['held', true],
      ['refused again', 'refused'],
    ] as const)(
      'focus moved away while the queue is looked up (%s) → left there, the page not scrolled',
      async (_, answer) => {
        const lookup = await failedLookup();
        const { reveal, moveTo } = layOutBlock(300);
        queueRetry()?.click();
        await waitFor(() => expect(savedQueue()).toHaveTextContent('Looking up the queue'));
        policyTextarea()?.focus();
        moveTo(60);
        lookup.resolve(answer);
        await waitFor(() => expect(savedQueue()).not.toHaveTextContent('Looking up the queue'));
        expect(policyTextarea()).toHaveFocus();
        expect(reveal).not.toHaveBeenCalled();
      },
    );

    it('the settings read while the queue is looked up → focus on the panel\'s "Refresh", as for any read', async () => {
      await failedLookup();
      const again = hold<api.SubscriptionSettingsAttributes>();
      queueRetry()?.click();
      await waitFor(() => expect(savedQueue()).toHaveTextContent('Looking up the queue'));
      vi.mocked(api.getSubscriptionSettings).mockReturnValueOnce(again.promise);
      refreshSettings().click();
      await waitFor(() => expectReadStatus('Loading subscription settings'));
      expect(queueRetry()).toBeNull();
      expect(refreshSettings().getElement()).toHaveFocus();
      again.resolve({ ...SETTINGS, RedrivePolicy: redrive('audit') });
      await waitFor(() => expect(savedLink()).toBeDefined());
      expect(refreshSettings().getElement()).toHaveFocus();
    });
  });

  describe('the page scrolled down when focus moves to "Refresh"', () => {
    /** The bottom of the bars that stay over the top of the page at 390 pixels, breadcrumbs included. */
    const BARS = 106;

    /** Lays "Refresh" out `top` pixels below the top of the view, whose first `BARS` pixels are covered. */
    function layOutRefresh(top: number) {
      const refresh = refreshSettings().getElement();
      const reveal = vi.fn();
      vi.spyOn(refresh, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, top, 90, 32));
      Object.defineProperty(refresh, 'scrollIntoView', { value: reveal });
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: (_: number, y: number) => (y < 0 || y > 844 ? null : y < BARS ? document.body : refresh),
      });
      return { refresh, reveal };
    }

    afterEach(() => {
      Reflect.deleteProperty(document, 'elementFromPoint');
    });

    const failedRead = async () => {
      vi.mocked(api.getSubscriptionSettings)
        .mockResolvedValueOnce(SETTINGS)
        .mockRejectedValueOnce(notFound('GetSubscriptionAttributes'))
        .mockResolvedValueOnce(SETTINGS);
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      refreshSettings().click();
      await waitFor(() => expect(readStatus()?.findButton()?.getElement()).toHaveTextContent('Retry'));
      return () => {
        readStatus()?.findButton()?.getElement().focus();
        retryRead();
      };
    };
    const removedHolder = async () => {
      heldReads(SETTINGS);
      await openSettings();
      await waitFor(() => expectPolicy(POLICY));
      changePolicy(REPLACEMENT);
      return () => {
        writeButton('save-policy').getElement().focus();
        refreshSettings().click();
      };
    };

    it.each([
      ['"Retry" of the settings', 'under the bars', 40, failedRead],
      ['"Retry" of the settings', 'with its focus ring under the bars', BARS + 2, failedRead],
      ['"Retry" of the settings', 'above the view', -300, failedRead],
      ['a read that locks the focused button', 'under the bars', 40, removedHolder],
    ])('%s, "Refresh" %s → focused and scrolled into the middle of the view', async (_, __, top, arrange) => {
      const move = await arrange();
      const { refresh, reveal } = layOutRefresh(top);
      move();
      await waitFor(() => expect(refresh).toHaveFocus());
      expect(reveal).toHaveBeenCalledExactlyOnceWith({ block: 'center', inline: 'nearest' });
    });

    it.each([
      ['"Retry" of the settings', failedRead],
      ['a read that locks the focused button', removedHolder],
    ])('%s, "Refresh" in clear view → focused, the page not scrolled', async (_, arrange) => {
      const move = await arrange();
      const { refresh, reveal } = layOutRefresh(140);
      move();
      await waitFor(() => expect(refresh).toHaveFocus());
      expect(reveal).not.toHaveBeenCalled();
    });
  });

  it('"Subscription settings" pressed again for the open row → its heading focused and in view each time, the draft kept, nothing read', async () => {
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue(SETTINGS);
    await openSettings();
    await waitFor(() => expectPolicy(POLICY));
    changePolicy(REPLACEMENT);
    const textarea = policyTextarea();
    const heading = editor()?.findHeader()?.findHeader()?.findHeadingText().getElement().closest('h2');
    const reveal = vi.fn();
    Object.defineProperty(heading, 'scrollIntoView', { value: reveal });
    for (const press of [1, 2]) {
      const opener = settingsOpener();
      opener.getElement().focus();
      opener.click();
      expect(heading).toHaveFocus();
      expect(reveal).toHaveBeenCalledTimes(press);
    }
    expect(policyTextarea()).toBe(textarea);
    expectPolicy(REPLACEMENT);
    expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(1);
  });
});
