import {
  EventBridgeClient,
  ListTargetsByRuleCommand,
  PutTargetsCommand,
  type Target,
} from '@aws-sdk/client-eventbridge';
import { LambdaClient } from '@aws-sdk/client-lambda';
import { ListQueuesCommand, SQSClient } from '@aws-sdk/client-sqs';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { EditTargetDialog } from './edit-target-dialog';

const connection = { engineOrigin: 'http://127.0.0.1:8327', result: undefined };
const target: Target = {
  Id: 'delivery',
  Arn: 'arn:aws:sqs:us-east-1:123456789012:orders.fifo',
  InputTransformer: { InputPathsMap: { n: '$.detail.n' }, InputTemplate: '{"n": <n>}' },
  DeadLetterConfig: { Arn: 'arn:aws:sqs:us-east-1:123456789012:failed' },
  RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 90 },
  RoleArn: 'arn:aws:iam::123456789012:role/deliver',
  SqsParameters: { MessageGroupId: 'orders' },
};
const template = '{"next": <n>}';

afterEach(() => vi.restoreAllMocks());

async function open(read = target, operationUnavailable = false) {
  const onSaved = vi.fn();
  const onUnavailable = vi.fn();
  const onDismiss = vi.fn();
  function Root() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext value={root}>
        <div ref={root}>
          {visible && (
            <EditTargetDialog
              connection={connection}
              bus="orders"
              rule="route"
              target={read}
              operationUnavailable={operationUnavailable}
              onSaved={(id) => {
                onSaved(id);
                setVisible(false);
              }}
              onUnavailable={onUnavailable}
              onDismiss={() => {
                onDismiss();
                setVisible(false);
              }}
            />
          )}
        </div>
      </AreaRootContext>
    );
  }

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Root />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: `Edit target ${read.Id ?? ''}` });
  const form = within(dialog);
  const save = form.getByRole('button', { name: 'Save' });
  const cancel = form.getByRole('button', { name: 'Cancel' });
  function changeTemplate(value: string) {
    fireEvent.change(form.getByRole('textbox', { name: 'Input template' }), { target: { value } });
  }
  return { dialog, form, save, cancel, changeTemplate, onSaved, onUnavailable, onDismiss };
}

it('opens with the transformed target and its held delivery settings', async () => {
  const { dialog, form } = await open();
  expect(form.getByText('delivery')).toBeVisible();
  const arn = createWrapper(dialog)
    .findKeyValuePairs()
    ?.findItems()
    .find((item) => item.findLabel()?.getElement().textContent === 'ARN');
  expect(arn?.findValue()?.getElement()).toHaveTextContent(target.Arn ?? '');
  expect(form.getByRole('textbox', { name: 'Message group ID' })).toHaveValue('orders');
  expect(form.getByRole('textbox', { name: 'Input template' })).toHaveValue('{"n": <n>}');
  expect(form.getByRole('textbox', { name: 'Input paths Name' })).toHaveValue('n');
  expect(form.getByRole('textbox', { name: 'Input paths JSON path' })).toHaveValue('$.detail.n');
  expect(form.getByRole('textbox', { name: 'Maximum retry attempts' })).toHaveValue('2');
  expect(form.getByRole('textbox', { name: 'Maximum event age (seconds)' })).toHaveValue('90');
  expect(form.getByRole('button', { name: /^Dead-letter queue/ })).toHaveTextContent('failed');
  expect(form.getByRole('button', { name: /^Role / })).toHaveTextContent(target.RoleArn ?? '');
});

it('edits a saved function’s settings while preserving its ARN and held missing queue', async () => {
  const fn: Target = {
    Id: 'invoke',
    Arn: 'arn:aws:lambda:us-east-1:123456789012:function:order-handler',
    InputPath: '$.detail',
    DeadLetterConfig: { Arn: 'arn:aws:sqs:us-east-1:123456789012:missing' },
    RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 90 },
    RoleArn: target.RoleArn,
  };
  const latest = { ...fn, HttpParameters: { HeaderParameters: { held: 'latest' } } };
  const events = vi
    .spyOn(EventBridgeClient.prototype, 'send')
    .mockResolvedValueOnce({ Targets: [latest] } as never)
    .mockResolvedValueOnce({ FailedEntryCount: 0 } as never);
  const queues = vi.spyOn(SQSClient.prototype, 'send').mockResolvedValueOnce({ QueueUrls: [] } as never);
  const lambda = vi.spyOn(LambdaClient.prototype, 'send');
  const { dialog, form, save, onSaved } = await open(fn);

  expect(form.getByText('invoke')).toBeVisible();
  const arn = createWrapper(dialog)
    .findKeyValuePairs()
    ?.findItems()
    .find((item) => item.findLabel()?.getElement().textContent === 'ARN');
  expect(arn?.findValue()?.getElement()).toHaveTextContent(fn.Arn ?? '');
  expect(form.queryByRole('textbox', { name: 'Target ID' })).toBeNull();
  expect(form.queryByRole('button', { name: /^(Target kind|Function)/ })).toBeNull();
  const path = form.getByRole('textbox', { name: 'JSON path' });
  expect(path).toHaveValue('$.detail');
  const field = createWrapper(dialog)
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === 'Dead-letter queue');
  const queue = field?.findControl()?.findSelect();
  if (!queue) throw new Error('Expected the dead-letter queue select');
  const trigger = queue.findTrigger().getElement();
  expect(trigger).toHaveTextContent('missing');
  act(() => queue.openDropdown());
  await waitFor(() => expect(trigger).toHaveTextContent("Not in the emulator's list"));
  act(() => queue.closeDropdown());

  fireEvent.change(path, { target: { value: '$.detail.order' } });
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith('invoke'));
  expect(queues).toHaveBeenCalledExactlyOnceWith(expect.any(ListQueuesCommand), {
    abortSignal: expect.any(AbortSignal),
  });
  expect(lambda).not.toHaveBeenCalled();
  expect(events).toHaveBeenCalledTimes(2);
  expect(events.mock.calls[0]?.[0]).toBeInstanceOf(ListTargetsByRuleCommand);
  expect(events.mock.calls[1]?.[0]).toBeInstanceOf(PutTargetsCommand);
  expect(events.mock.calls[1]?.[0]).toMatchObject({
    input: { EventBusName: 'orders', Rule: 'route', Targets: [{ ...latest, InputPath: '$.detail.order' }] },
  });
});

it('focuses the name of each added input path and labels the remove buttons by path or row', async () => {
  const { form } = await open();
  const add = form.getByRole('button', { name: 'Add input path' });
  const pathNames = () => form.getAllByRole('textbox', { name: 'Input paths Name' });

  add.focus();
  fireEvent.click(add);
  expect(pathNames()[1]).toHaveFocus();
  add.focus();
  fireEvent.click(add);
  expect(pathNames()[2]).toHaveFocus();

  expect(form.getByRole('button', { name: 'Remove input path n' })).toBeVisible();
  expect(form.getByRole('button', { name: 'Remove input path row 2' })).toBeVisible();
  expect(form.getByRole('button', { name: 'Remove input path row 3' })).toBeVisible();
});

it.each([
  target,
  {
    Id: 'outside',
    Arn: 'arn:aws:kinesis:us-east-1:123456789012:stream/orders',
    InputTransformer: { InputPathsMap: { '': '$' }, InputTemplate: '{}' },
  },
])('closes without a request when target $Id is unchanged', async (read) => {
  const send = vi.spyOn(EventBridgeClient.prototype, 'send');
  const { save, onDismiss } = await open(read);
  fireEvent.click(save);
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

it('reports and focuses the first invalid field before making a request', async () => {
  const send = vi.spyOn(EventBridgeClient.prototype, 'send');
  const { form, changeTemplate, save } = await open();
  changeTemplate('');
  fireEvent.click(save);
  expect(form.getByText('Enter a template of 1 to 8192 characters.')).toBeVisible();
  expect(form.getByRole('textbox', { name: 'Input template' })).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('requires and focuses a cleared FIFO message group before making a request', async () => {
  const send = vi.spyOn(EventBridgeClient.prototype, 'send');
  const { form, save } = await open();
  const group = form.getByRole('textbox', { name: 'Message group ID' });
  fireEvent.change(group, { target: { value: '' } });
  fireEvent.click(save);
  expect(form.getByText('Enter a message group ID.')).toBeVisible();
  expect(group).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('rereads then writes one whole target, preserving focus and preventing dismiss while pending', async () => {
  let answer!: (output: unknown) => void;
  const latest = { ...target, HttpParameters: { HeaderParameters: { held: 'latest' } } };
  const send = vi
    .spyOn(EventBridgeClient.prototype, 'send')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    )
    .mockResolvedValueOnce({ FailedEntryCount: 0 } as never);
  const { form, changeTemplate, save, cancel, onDismiss, onSaved } = await open();
  changeTemplate(template);
  save.focus();
  fireEvent.click(save);
  expect(save).toHaveAttribute('aria-disabled', 'true');
  expect(save).toHaveFocus();
  expect(cancel).toBeDisabled();
  expect(form.getByRole('textbox', { name: 'Input template' })).toBeDisabled();
  fireEvent.click(cancel);
  fireEvent.keyDown(save, { key: 'Escape', keyCode: 27 });
  expect(onDismiss).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0]?.[0]).toBeInstanceOf(ListTargetsByRuleCommand);
  await act(async () => answer({ Targets: [latest] }));
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]?.[0]).toBeInstanceOf(PutTargetsCommand);
  expect(send.mock.calls[1]?.[0]).toMatchObject({
    input: {
      EventBusName: 'orders',
      Rule: 'route',
      Targets: [{ ...latest, InputTransformer: { ...target.InputTransformer, InputTemplate: template } }],
    },
  });
  expect(onSaved).toHaveBeenCalledExactlyOnceWith('delivery');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps the entered values and explains a removed target without adding it again', async () => {
  const send = vi.spyOn(EventBridgeClient.prototype, 'send').mockResolvedValueOnce({ Targets: [] } as never);
  const { changeTemplate, form, save, onSaved } = await open();
  changeTemplate(template);
  fireEvent.click(save);
  expect(
    await form.findByText('Target delivery is no longer on route. Saving would add it again, so nothing was saved.'),
  ).toBeVisible();
  expect(form.getByRole('group', { name: /Target delivery is no longer on route.*nothing was saved/ })).toHaveFocus();
  expect(form.getByRole('textbox', { name: 'Input template' })).toHaveValue(template);
  expect(send).toHaveBeenCalledOnce();
  expect(onSaved).not.toHaveBeenCalled();
});

it('keeps the emulator’s code and reason for a refused placeholder', async () => {
  vi.spyOn(EventBridgeClient.prototype, 'send')
    .mockResolvedValueOnce({ Targets: [target] } as never)
    .mockResolvedValueOnce({
      FailedEntryCount: 1,
      FailedEntries: [
        {
          ErrorCode: 'ValidationException',
          ErrorMessage: 'InputTemplate for target delivery contains invalid placeholder next.',
        },
      ],
    } as never);
  const { changeTemplate, form, save, onSaved } = await open();
  changeTemplate('{"n": <next>}');
  fireEvent.click(save);
  const refusal = await form.findByText(/InputTemplate for target delivery contains invalid placeholder next/);
  expect(refusal).toBeVisible();
  expect(form.getByText('PutTargets failed', { exact: true })).toBeVisible();
  expect(form.getByText('ValidationException', { exact: true })).toBeVisible();
  expect(form.getByRole('group', { name: /PutTargets failed.*invalid placeholder/ })).toHaveFocus();
  expect(onSaved).not.toHaveBeenCalled();
});

it('makes Save unavailable when PutTargets answers 501', async () => {
  vi.spyOn(EventBridgeClient.prototype, 'send')
    .mockResolvedValueOnce({ Targets: [target] } as never)
    .mockRejectedValueOnce({ name: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  const { changeTemplate, form, save, onUnavailable } = await open();
  changeTemplate(template);
  fireEvent.click(save);
  expect(await form.findByText(/Not implemented by the emulator/)).toBeVisible();
  expect(form.getByText(/PutTargets/)).toBeVisible();
  expect(save).toBeDisabled();
  expect(onUnavailable).toHaveBeenCalledOnce();
});

it('starts with Save unavailable when PutTargets is already unavailable', async () => {
  const { form, save } = await open(target, true);
  expect(save).toBeDisabled();
  expect(form.getByText(/Not implemented by the emulator/)).toBeVisible();
  expect(form.getByText(/PutTargets/)).toBeVisible();
});

it.each(['Cancel', 'Escape'])('lets %s close an idle dialog', async (action) => {
  const { cancel, save, onDismiss } = await open();
  if (action === 'Cancel') fireEvent.click(cancel);
  else fireEvent.keyDown(save, { key: 'Escape', keyCode: 27 });
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();
});
