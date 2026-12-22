import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import {
  allowTargetAccess,
  readTargetAccess,
  type TargetAccess,
  type TargetAccessGrantResult,
} from '../target-access-api';
import { TargetAccessDialog } from './target-access-dialog';

vi.mock('../target-access-api', () => ({
  allowTargetAccess: vi.fn(),
  readTargetAccess: vi.fn(),
}));

const inspect = vi.mocked(readTargetAccess);
const allow = vi.mocked(allowTargetAccess);
const endpoint = 'http://127.0.0.1:8314';
const ruleArn = 'arn:aws:events:us-east-1:000000000000:rule/orders/route';
const queueArn = 'arn:aws:sqs:us-east-1:000000000000:orders';
const topicArn = 'arn:aws:sns:us-east-1:000000000000:orders';
const logGroupArn = 'arn:aws:logs:us-east-1:000000000000:log-group:orders';
const functionArn = 'arn:aws:lambda:us-east-1:000000000000:function:orders';
const principal = 'events.amazonaws.com';
type GrantActions = Extract<TargetAccess, { kind: 'missing' }>['grant']['actions'];
const missing = (resource: string, actions: GrantActions): TargetAccess => ({
  kind: 'missing',
  grant: { principal, resource, actions, sourceArn: ruleArn },
});
const missingQueue = missing(queueArn, ['sqs:SendMessage']);

beforeEach(() => {
  inspect.mockReset().mockResolvedValue(missingQueue);
  allow.mockReset();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function open(targetArn = queueArn, compact = false) {
  const target = { bus: 'orders', ruleName: 'route', ruleArn, targetId: 'orders-target', targetArn };
  const onDismiss = vi.fn();
  const onRefreshRule = vi.fn();
  const onConfirmed = vi.fn();
  const client = new QueryClient();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <TargetAccessDialog
            connection={{ engineOrigin: endpoint, result: undefined }}
            target={target}
            compact={compact}
            canGrant
            onDismiss={onDismiss}
            onResult={vi.fn()}
            onRefreshRule={onRefreshRule}
            onConfirmed={onConfirmed}
          />
        </div>
      </AreaRootContext.Provider>
    );
  }

  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const view = await screen.findByRole('dialog', { name: 'EventBridge access' });
  return { dialog: within(view), onDismiss, onRefreshRule, onConfirmed, target, view };
}

const allowName = { name: 'Allow EventBridge' };
const checkName = { name: 'Check again' };

function displayedValues(view: HTMLElement) {
  const items = createWrapper(view)
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems());
  return Object.fromEntries(
    items.map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]),
  );
}

it.each([
  [queueArn, queueArn, ['sqs:SendMessage']],
  [topicArn, topicArn, ['sns:Publish']],
  [logGroupArn, `${logGroupArn}:*`, ['logs:CreateLogStream', 'logs:PutLogEvents']],
  [functionArn, functionArn, ['lambda:InvokeFunction']],
] as const)('checks %s and shows the exact scope of a missing grant before cancel', async (arn, resource, actions) => {
  const pending = deferred<TargetAccess>();
  inspect.mockReturnValueOnce(pending.promise);
  const { dialog, onDismiss, target, view } = await open(arn);
  expect(dialog.getByRole('button', checkName)).toHaveAttribute('aria-disabled', 'true');
  expect(view).toHaveTextContent('Checking access');
  expect(dialog.getByText('This checks the target policy. It does not confirm delivery.')).toBeVisible();
  expect(displayedValues(view)).toEqual({ 'Target ID': target.targetId, 'Target ARN': arn, 'Rule ARN': ruleArn });
  expect(dialog.queryByRole('button', allowName)).toBeNull();
  expect(inspect).toHaveBeenCalledExactlyOnceWith(endpoint, target, expect.any(AbortSignal));

  await act(async () => pending.resolve(missing(resource, actions)));
  expect(await dialog.findByText('Permission needed')).toBeVisible();
  expect(dialog.getByText('Add a statement for this rule and keep the existing statements.')).toBeVisible();
  expect(dialog.getByRole('heading', { name: 'Target and rule' })).toBeVisible();
  expect(dialog.getByRole('heading', { name: 'Will add' })).toBeVisible();
  const values = displayedValues(view);
  expect(values).toMatchObject({
    Principal: principal,
    Actions: actions.join(', '),
    'Rule ARN (grant scope)': ruleArn,
    ...(resource === arn ? { 'Target ARN and resource': resource } : { 'Target ARN': arn, Resource: resource }),
  });
  expect(Object.values(values).filter((value) => value === ruleArn)).toHaveLength(1);
  expect(Object.values(values).filter((value) => value === resource)).toHaveLength(1);
  expect(dialog.getByRole('button', allowName)).toBeEnabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(allow).not.toHaveBeenCalled();
});

it.each([true, false])(
  'uses Close for allowed access and Cancel for a pending grant (compact: %s)',
  async (compact) => {
    inspect.mockResolvedValueOnce(missingQueue).mockResolvedValueOnce({ kind: 'allowed' });
    const { dialog, onDismiss } = await open(queueArn, compact);
    const actions = () =>
      dialog
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-label') !== 'Close dialog')
        .map((button) => button.textContent);
    expect(await dialog.findByRole('button', allowName)).toBeEnabled();
    expect(actions()).toEqual(
      compact ? ['Allow EventBridge', 'Check again', 'Cancel'] : ['Cancel', 'Check again', 'Allow EventBridge'],
    );
    fireEvent.click(dialog.getByRole('button', checkName));
    expect(await dialog.findByText('Allowed for this rule')).toBeVisible();
    expect(actions()).toEqual(compact ? ['Close', 'Check again'] : ['Check again', 'Close']);
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(allow).not.toHaveBeenCalled();
  },
);

it.each([
  ['allowed', 'Allowed for this rule'],
  ['denied', 'An explicit deny blocks this rule.'],
  ['unknown', 'Studio cannot determine access from this policy.'],
  ['destination-missing', 'The destination was not found.'],
  ['unsupported', 'This target type does not support access checks in Studio.'],
] as const)('reports %s without allowing a grant and checks again from fresh data', async (kind, message) => {
  const pending = deferred<TargetAccess>();
  inspect.mockResolvedValueOnce({ kind }).mockReturnValueOnce(pending.promise);
  const { dialog, target, view } = await open();
  expect(await dialog.findByText(message)).toBeVisible();
  expect(dialog.queryByRole('button', allowName)).toBeNull();
  fireEvent.click(dialog.getByRole('button', checkName));
  expect(view).toHaveTextContent('Checking access');
  expect(dialog.queryByText(message)).toBeNull();
  await act(async () => pending.resolve(missingQueue));
  expect(await dialog.findByRole('button', allowName)).toBeEnabled();
  expect(inspect).toHaveBeenCalledTimes(2);
  expect(inspect).toHaveBeenLastCalledWith(endpoint, target, expect.any(AbortSignal));
  expect(allow).not.toHaveBeenCalled();
});

it('asks to refresh a changed rule or target before allowing a new check', async () => {
  inspect.mockResolvedValueOnce({ kind: 'changed' });
  const { dialog, onRefreshRule } = await open();
  expect(await dialog.findByText('The rule or target changed. Refresh the rule before trying again.')).toBeVisible();
  expect(dialog.queryByRole('button', allowName)).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Refresh rule' }));
  expect(onRefreshRule).toHaveBeenCalledOnce();
  expect(allow).not.toHaveBeenCalled();
});

it('prevents duplicate submit and shows an external grant without claiming a new write', async () => {
  const pending = deferred<TargetAccessGrantResult>();
  allow.mockReturnValueOnce(pending.promise);
  const { dialog, onConfirmed, onDismiss, target, view } = await open();
  const submit = await dialog.findByRole('button', allowName);
  fireEvent.click(submit);
  expect(submit).toHaveAttribute('aria-disabled', 'true');
  expect(view).toHaveTextContent('Saving permission');
  fireEvent.click(submit);
  fireEvent.click(dialog.getByRole('button', { name: 'Close dialog' }));
  expect(onDismiss).not.toHaveBeenCalled();
  expect(allow).toHaveBeenCalledExactlyOnceWith(endpoint, target, expect.any(AbortSignal));

  await act(async () => pending.resolve({ kind: 'allowed' }));
  expect(dialog.getByText('Allowed for this rule')).toBeVisible();
  expect(dialog.queryByRole('group', { name: /Allowed for this rule/ })).not.toBeInTheDocument();
  expect(dialog.queryByRole('button', allowName)).toBeNull();
  expect(onConfirmed).not.toHaveBeenCalled();
});

const denial = { kind: 'access-denied', operation: 'SetQueueAttributes', message: 'Target policy refused' } as const;
const refused = 'Could not save permission for orders-target.';
const unconfirmed = 'The write succeeded, but Studio could not confirm access. Check again.';

it.each([
  [{ kind: 'refused', failure: denial }, refused],
  [{ kind: 'unconfirmed', access: missingQueue }, unconfirmed],
] satisfies [TargetAccessGrantResult, string][])(
  'keeps the target after a %o result and rechecks without submitting',
  async (result, message) => {
    allow.mockResolvedValueOnce(result);
    inspect.mockResolvedValueOnce(missingQueue).mockResolvedValueOnce({ kind: 'allowed' });
    const { dialog, onConfirmed, onDismiss, target, view } = await open();
    fireEvent.click(await dialog.findByRole('button', allowName));
    await dialog.findByText(message === refused ? 'Could not save permission for' : message, { exact: false });
    expect(view).toHaveTextContent(message);
    expect(dialog.getByRole('group', { name: (name) => name.includes(message) })).toHaveFocus();
    expect(displayedValues(view)['Target ID']).toBe(target.targetId);
    expect(dialog.queryByRole('button', allowName)).toBeNull();
    fireEvent.click(dialog.getByRole('button', checkName));
    expect(await dialog.findByText('Allowed for this rule')).toBeVisible();
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(allow).toHaveBeenCalledOnce();
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  },
);

it('announces an identical permission refusal once after each deliberate save', async () => {
  allow.mockResolvedValue({ kind: 'refused', failure: denial });
  const { dialog, view } = await open();
  let announcements = 0;
  view.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLElement && target.getAttribute('role') === 'group') announcements++;
  });
  for (const count of [1, 2]) {
    fireEvent.click(await dialog.findByRole('button', allowName));
    const feedback = await dialog.findByRole('group', {
      name: /Could not save permission for orders-target.*Access denied.*Target policy refused/,
    });
    expect(feedback).toHaveFocus();
    expect(announcements).toBe(count);
    expect(allow).toHaveBeenCalledTimes(count);
    const check = dialog.getByRole('button', checkName);
    check.focus();
    fireEvent.click(check);
    expect(await dialog.findByRole('button', allowName)).toBeEnabled();
    expect(announcements).toBe(count);
  }
});

const failures = [
  [{ kind: 'access-denied', operation: 'GetQueueAttributes', message: 'Policy read blocked' }, 'Policy read blocked'],
  [{ kind: 'engine-did-not-answer', operation: 'GetQueueAttributes' }, 'Check that the EmuForge engine is running.'],
  [
    { kind: 'emulator-did-not-answer', operation: 'GetQueueAttributes', message: 'Connection timed out' },
    'Check that the local emulator is running and reachable from the engine.',
  ],
  [{ kind: 'not-implemented', operation: 'GetQueueAttributes' }, '501 Not Implemented for GetQueueAttributes'],
] satisfies [RequestFailure, string][];

it.each([
  ...failures.map(([failure, detail]) => ['read', failure, detail] as const),
  ...failures.map(([failure, detail]) => ['verification', failure, detail] as const),
  ...failures.map(([failure, detail]) => ['save', failure, detail] as const),
])('shows the %s failure %o with the phase and the operation details', async (phase, failure, detail) => {
  if (phase === 'read') inspect.mockRejectedValueOnce(new RequestError(failure));
  else if (phase === 'save') allow.mockResolvedValueOnce({ kind: 'refused', failure });
  else allow.mockResolvedValueOnce({ kind: 'unconfirmed', failure });

  const { dialog, onConfirmed, view } = await open();
  if (phase !== 'read') fireEvent.click(await dialog.findByRole('button', allowName));
  await dialog.findByText(detail, { exact: false });
  if (phase !== 'read') expect(dialog.getByRole('group', { name: (name) => name.includes(detail) })).toHaveFocus();
  if (phase === 'save') expect(view).toHaveTextContent(refused);
  if (phase === 'verification') expect(view).toHaveTextContent(unconfirmed);
  if (failure.kind === 'not-implemented') {
    expect(dialog.getByText('Not implemented by the emulator')).toBeVisible();
    if (phase === 'save') expect(dialog.getByRole('button', allowName)).toBeDisabled();
    if (phase === 'read') expect(dialog.getByRole('button', checkName)).toBeDisabled();
  }
  if (phase === 'verification') expect(dialog.getByRole('button', checkName)).toBeEnabled();
  if (phase !== 'save' || failure.kind !== 'not-implemented')
    expect(dialog.queryByRole('button', allowName)).toBeNull();
  expect(onConfirmed).not.toHaveBeenCalled();
});
