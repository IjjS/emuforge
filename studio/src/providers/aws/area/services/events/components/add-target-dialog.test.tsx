import type { Target } from '@aws-sdk/client-eventbridge';
import { IAMClient } from '@aws-sdk/client-iam';
import { LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda';
import { SQSClient } from '@aws-sdk/client-sqs';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { listRuleTargets } from '../rule-api';
import { putRuleTargets, PutTargetsError } from '../target-api';
import type { TargetKind } from '../target-form';
import { AddTargetDialog } from './add-target-dialog';

const topic = { label: 'Orders', value: 'arn:topic', description: 'arn:topic' };
const functionArn = 'arn:aws:lambda:us-east-1:123456789012:function:order-handler';

vi.mock('../rule-api', async (original) => ({
  ...(await original<typeof import('../rule-api')>()),
  listRuleTargets: vi.fn(),
}));
vi.mock('../target-api', async (original) => ({
  ...(await original<typeof import('../target-api')>()),
  putRuleTargets: vi.fn(),
}));
vi.mock('../target-sources', async (original) => {
  const sources = await original<typeof import('../target-sources')>();
  return {
    ...sources,
    targetChoiceSource: (kind: TargetKind, endpoint: string) =>
      kind === 'lambda'
        ? sources.targetChoiceSource(kind, endpoint)
        : {
            key: ['topics'],
            endpoint,
            operation: 'ListTopics',
            read: () => Promise.resolve({ items: [topic] }),
            optionOf: (resource: typeof topic) => resource,
          },
  };
});

const read = vi.mocked(listRuleTargets);
const write = vi.mocked(putRuleTargets);
const connection = { engineOrigin: 'http://127.0.0.1:8327', result: undefined };

beforeEach(() => {
  read.mockReset().mockResolvedValue([]);
  write.mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.restoreAllMocks());

async function openAndSubmit(
  configure?: (dialog: NonNullable<ReturnType<ReturnType<typeof createWrapper>['findModal']>>) => Promise<void>,
  destination = { kind: 'sns', value: topic.value },
) {
  const onAdded = vi.fn();
  const onUnavailable = vi.fn();
  function Root() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext value={root}>
        <div ref={root}>
          <AddTargetDialog
            connection={connection}
            bus="orders"
            name="route"
            onAdded={onAdded}
            onUnavailable={onUnavailable}
            onDismiss={vi.fn()}
          />
        </div>
      </AreaRootContext>
    );
  }
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Root />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const dialog = await waitFor(() => {
    const modal = createWrapper(container).findModal();
    if (!modal) throw new Error('Expected the Add target dialog');
    return modal;
  });
  const input = dialog.findContent().findInput()?.findNativeInput().getElement();
  if (!input) throw new Error('Expected the target ID');
  fireEvent.change(input, { target: { value: 'delivery' } });
  act(() => dialog.findContent().findSelect()?.openDropdown());
  act(() => dialog.findContent().findSelect()?.selectOptionByValue(destination.kind));
  const select = dialog.findContent().findAllSelects()[1];
  act(() => select?.openDropdown());
  await waitFor(() => expect(select?.findDropdown().findOptionByValue(destination.value)).toBeTruthy());
  act(() => select?.selectOptionByValue(destination.value));
  await configure?.(dialog);
  const confirm = dialog.findFooter()?.findAllButtons()[1];
  if (!confirm) throw new Error('Expected the confirm button');
  act(() => confirm.click());
  return { dialog, input, confirm, onAdded, onUnavailable };
}

it('rereads the rule targets before saving the single target and reports its ID', async () => {
  let answer!: (targets: Target[]) => void;
  read.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { onAdded } = await openAndSubmit();
  expect(write).not.toHaveBeenCalled();
  await act(async () => answer([]));
  await waitFor(() => expect(onAdded).toHaveBeenCalledWith('delivery'));
  expect(read).toHaveBeenCalledWith(connection.engineOrigin, 'orders', 'route', expect.any(AbortSignal));
  expect(write).toHaveBeenCalledWith(
    connection.engineOrigin,
    'orders',
    'route',
    [{ Id: 'delivery', Arn: 'arn:topic' }],
    expect.any(AbortSignal),
  );
});

it.each(['accepted', 'refused'])('keeps the chosen function settings when its target entry is %s', async (result) => {
  const lambda = vi.spyOn(LambdaClient.prototype, 'send').mockResolvedValueOnce({
    Functions: [{ FunctionArn: functionArn, FunctionName: 'order-handler' }],
  } as never);
  if (result === 'refused') {
    write.mockRejectedValueOnce(
      new PutTargetsError([
        { TargetId: 'delivery', ErrorCode: 'Denied', ErrorMessage: 'The function target was refused' },
      ]),
    );
  }
  const { dialog, onAdded } = await openAndSubmit(
    async () => {
      const form = screen.getByRole('dialog', { name: 'Add target' });
      const inputKind = createWrapper(form)
        .findAllFormFields()
        .find((field) => field.findLabel()?.getElement().textContent === 'What the target receives')
        ?.findControl()
        ?.findSelect();
      act(() => inputKind?.openDropdown());
      act(() => inputKind?.selectOptionByValue('path'));
      const path = await screen.findByRole('textbox', { name: 'JSON path' });
      fireEvent.change(path, { target: { value: '$.detail' } });
      expect(screen.queryByRole('textbox', { name: 'Message group ID' })).toBeNull();
    },
    { kind: 'lambda', value: functionArn },
  );

  await waitFor(() =>
    expect(write).toHaveBeenCalledExactlyOnceWith(
      connection.engineOrigin,
      'orders',
      'route',
      [{ Id: 'delivery', Arn: functionArn, InputPath: '$.detail' }],
      expect.any(AbortSignal),
    ),
  );
  expect(lambda).toHaveBeenCalledExactlyOnceWith(expect.any(ListFunctionsCommand), {
    abortSignal: expect.any(AbortSignal),
  });
  if (result === 'refused') {
    expect(await screen.findByText(/The function target was refused/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'JSON path' })).toHaveValue('$.detail');
    expect(dialog.findContent().findAllSelects()[1]?.findTrigger().getElement()).toHaveTextContent('order-handler');
    expect(onAdded).not.toHaveBeenCalled();
  } else {
    await waitFor(() => expect(onAdded).toHaveBeenCalledExactlyOnceWith('delivery'));
  }
});

it('refuses an ID already in use, at the ID field', async () => {
  read.mockResolvedValueOnce([{ Id: 'delivery', Arn: 'arn:existing' }]);
  const { dialog, input } = await openAndSubmit();
  await waitFor(
    () =>
      expect(dialog.findContent().findFormField()?.findError()?.getElement()).toHaveTextContent(
        'The rule already holds a target with this ID.',
      ),
    // Cloudscape's scoped wrapper selectors temporarily change an attribute on the field.
    { mutationObserverOptions: { childList: true, characterData: true, subtree: true } },
  );
  expect(input).toHaveValue('delivery');
  expect(write).not.toHaveBeenCalled();
});

it('refuses to write to a rule already at the target limit', async () => {
  read.mockResolvedValueOnce(Array.from({ length: 5 }, (_, i) => ({ Id: String(i), Arn: `arn:target:${String(i)}` })));
  const { dialog } = await openAndSubmit();
  await waitFor(() =>
    expect(dialog.findContent().findAlert()?.getElement()).toHaveTextContent('A rule holds at most 5 targets.'),
  );
  expect(write).not.toHaveBeenCalled();
});

it.each(['request', 'entry'])('keeps the entered fields and the reason after a refused %s', async (kind) => {
  const error =
    kind === 'request'
      ? new RequestError({ kind: 'other', operation: 'PutTargets', code: 'Denied', message: 'Write refused' })
      : new PutTargetsError([{ TargetId: 'delivery', ErrorCode: 'Denied', ErrorMessage: 'Write refused' }]);
  write.mockRejectedValueOnce(error);
  const { dialog, input, onAdded } = await openAndSubmit();
  await waitFor(() => expect(dialog.findContent().findAlert()?.getElement()).toHaveTextContent('Write refused'));
  expect(within(dialog.getElement()).getByRole('group', { name: /PutTargets failed.*Write refused/ })).toHaveFocus();
  expect(dialog.findContent().findAlert()?.getElement()).toHaveTextContent('PutTargets');
  expect(input).toHaveValue('delivery');
  expect(dialog.findContent().findAllSelects()[1]?.findTrigger().getElement()).toHaveTextContent('Orders');
  expect(onAdded).not.toHaveBeenCalled();
});

it('makes the save unavailable after PutTargets answers 501', async () => {
  write.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'PutTargets' }));
  const { dialog, input, confirm, onUnavailable } = await openAndSubmit();
  await waitFor(() =>
    expect(dialog.findContent().findAlert()?.getElement()).toHaveTextContent('Not implemented by the emulator'),
  );
  expect(dialog.findContent().findAlert()?.getElement()).toHaveTextContent('PutTargets');
  expect(onUnavailable).toHaveBeenCalledOnce();
  expect(input).toHaveValue('delivery');
  expect(confirm.getElement()).toBeDisabled();
  act(() => confirm.click());
  expect(write).toHaveBeenCalledOnce();
});

it('keeps the dialog open and skips the write when the save read answers 501', async () => {
  read.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'ListTargetsByRule' }));
  const { dialog, input, onUnavailable } = await openAndSubmit();
  await waitFor(() =>
    expect(dialog.findContent().findAlert()?.getElement()).toHaveTextContent('Not implemented by the emulator'),
  );
  expect(dialog.findContent().findAlert()?.getElement()).toHaveTextContent('ListTargetsByRule');
  expect(
    within(dialog.getElement()).getByRole('group', { name: /Not implemented by the emulator.*ListTargetsByRule/ }),
  ).toHaveFocus();
  expect(input).toHaveValue('delivery');
  expect(write).not.toHaveBeenCalled();
  expect(onUnavailable).not.toHaveBeenCalled();
});

it('adds one transformed target with the chosen queue, retry values and role', async () => {
  const queueArn = 'arn:aws:sqs:us-east-1:123456789012:failed';
  const roleArn = 'arn:aws:iam::123456789012:role/deliver';
  const template = '{"n": 1}';
  vi.spyOn(SQSClient.prototype, 'send')
    .mockResolvedValueOnce({ QueueUrls: ['https://127.0.0.1/123456789012/failed'] } as never)
    .mockResolvedValueOnce({ Attributes: { QueueArn: queueArn } } as never);
  vi.spyOn(IAMClient.prototype, 'send').mockResolvedValueOnce({
    Roles: [{ RoleName: 'deliver', Arn: roleArn }],
  } as never);

  const { onAdded } = await openAndSubmit(async (dialog) => {
    async function choose(label: string, value: string) {
      const field = dialog
        .findContent()
        .findAllFormFields()
        .find((item) => item.findLabel()?.getElement().textContent === label);
      const select = field?.findControl()?.findSelect();
      if (!select) throw new Error(`Expected the ${label} select`);
      act(() => select.openDropdown());
      await waitFor(() => expect(select.findDropdown().findOptionByValue(value)).not.toBeNull());
      act(() => select.selectOptionByValue(value));
    }

    await choose('What the target receives', 'transformed');
    fireEvent.change(screen.getByRole('textbox', { name: 'Input template' }), { target: { value: template } });
    act(() => dialog.findContent().findExpandableSection()?.findHeader().click());
    await choose('Dead-letter queue', queueArn);
    fireEvent.change(screen.getByRole('textbox', { name: 'Maximum retry attempts' }), { target: { value: '0' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Maximum event age (seconds)' }), { target: { value: '60' } });
    await choose('Role', roleArn);
  });

  await waitFor(() => expect(onAdded).toHaveBeenCalledExactlyOnceWith('delivery'));
  expect(write).toHaveBeenCalledExactlyOnceWith(
    connection.engineOrigin,
    'orders',
    'route',
    [
      {
        Id: 'delivery',
        Arn: 'arn:topic',
        InputTransformer: { InputTemplate: template },
        DeadLetterConfig: { Arn: queueArn },
        RetryPolicy: { MaximumRetryAttempts: 0, MaximumEventAgeInSeconds: 60 },
        RoleArn: roleArn,
      },
    ],
    expect.any(AbortSignal),
  );
});
