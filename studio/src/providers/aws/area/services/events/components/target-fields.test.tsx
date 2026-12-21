import type { Target } from '@aws-sdk/client-eventbridge';
import { LambdaClient, ListFunctionsCommand, type ListFunctionsCommandOutput } from '@aws-sdk/client-lambda';
import { SQSClient } from '@aws-sdk/client-sqs';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { createRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import {
  buildTarget,
  emptyTarget,
  targetDraftFrom,
  validateTarget,
  type TargetDraft,
  type TargetErrors,
} from '../target-form';
import { getTargetQueueArn, listTargetLogGroups, listTargetQueues, listTargetTopics } from '../target-sources';
import { TargetFields, type TargetFieldsRef } from './target-fields';

vi.mock('../target-sources', async (original) => {
  const sources = await original<typeof import('../target-sources')>();
  const readers = { sqs: vi.fn(), sns: vi.fn(), logs: vi.fn() };
  return {
    ...sources,
    listTargetQueues: readers.sqs,
    listTargetTopics: readers.sns,
    listTargetLogGroups: readers.logs,
    getTargetQueueArn: vi.fn(),
    targetChoiceSource: (...[kind, endpoint]: Parameters<typeof sources.targetChoiceSource>) => {
      const source = sources.targetChoiceSource(kind, endpoint);
      if (kind === 'lambda') return source;
      return {
        ...source,
        read: (origin: string, _text: string, token: string | undefined, signal: AbortSignal) =>
          readers[kind](origin, token, signal) as ReturnType<typeof listTargetQueues>,
      };
    },
  };
});

const connection = { engineOrigin: 'http://127.0.0.1:8327', result: undefined };
const queueA = { value: 'https://127.0.0.1/a.fifo', label: 'a.fifo', description: 'Queue A' };
const queueB = { value: 'https://127.0.0.1/b', label: 'b', description: 'Queue B' };
const topic = { value: 'arn:topic', label: 'orders', description: 'arn:topic' };
const group = { value: 'arn:log', label: '/orders', description: 'arn:log' };
const functionArn = 'arn:aws:lambda:us-east-1:123456789012:function:orders';
const lambda = { FunctionArn: functionArn, FunctionName: 'orders', Runtime: 'nodejs22.x' } as const;
const arnRead = vi.mocked(getTargetQueueArn);
const queues = vi.mocked(listTargetQueues);
const topics = vi.mocked(listTargetTopics);
const logs = vi.mocked(listTargetLogGroups);
const notImplemented = (operation: string) => new RequestError({ kind: 'not-implemented', operation });

beforeEach(() => {
  queues.mockReset().mockResolvedValue({ items: [queueA, queueB] });
  topics.mockReset().mockResolvedValue({ items: [topic] });
  logs.mockReset().mockResolvedValue({ items: [group] });
  arnRead.mockReset().mockResolvedValue('arn:queue');
});

afterEach(() => vi.restoreAllMocks());

function open({
  target,
  initial = target ? targetDraftFrom(target) : { ...emptyTarget(), id: 'delivery' },
  errors,
}: { initial?: TargetDraft; target?: Target; errors?: TargetErrors } = {}) {
  const ref = createRef<TargetFieldsRef>();
  let draft = initial;
  function Form() {
    const [value, setValue] = useState(draft);
    draft = value;
    return (
      <TargetFields
        connection={connection}
        mode={target ? 'edit' : 'new'}
        {...(target && { target })}
        ref={ref}
        draft={value}
        onChange={setValue}
        errors={errors}
      />
    );
  }
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Form />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const page = createWrapper(container);
  function field(index: number, label: string) {
    const formField = page.findAllFormFields()[index];
    if (!formField) throw new Error(`Expected form field ${index}`);
    expect(formField.findLabel()?.getElement().textContent).toBe(label);
    return formField;
  }
  function select(index: number, label: string) {
    const found = field(index, label).findControl()?.findSelect();
    if (!found) throw new Error(`Expected a select in form field ${index}`);
    return found;
  }
  async function choose(index: number, label: string, value: string) {
    const current = select(index, label);
    act(() => current.openDropdown());
    await waitFor(() => expect(current.findDropdown().findOptionByValue(value)).not.toBeNull());
    act(() => current.selectOptionByValue(value));
  }
  function fieldNamed(label: string) {
    const found = page.findAllFormFields().find((item) => item.findLabel()?.getElement().textContent === label);
    if (!found) throw new Error(`Expected the ${label} field`);
    return found;
  }
  function selectNamed(label: string) {
    const found = fieldNamed(label).findControl()?.findSelect();
    if (!found) throw new Error(`Expected the ${label} select`);
    return found;
  }
  return { page, field, select, choose, fieldNamed, selectNamed, ref, draft: () => draft };
}

it('shows the ID constraint and describes the four target kinds', () => {
  const form = open();
  expect(form.field(0, 'Target ID')?.findConstraint()?.getElement()).toHaveTextContent('1 to 64 characters');
  const select = form.select(1, 'Target kind');
  act(() => select.openDropdown());
  expect(select.findDropdown().findOptions()).toHaveLength(4);
  for (const [kind, description] of [
    ['sqs', 'allows events.amazonaws.com to send messages.'],
    ['sns', 'allows events.amazonaws.com to publish.'],
    ['logs', 'Each event is written to a log stream named after the rule.'],
    ['lambda', 'EventBridge needs permission to invoke this function.'],
  ]) {
    expect(
      select
        .findDropdown()
        .findOptionByValue(kind ?? '')
        ?.getElement(),
    ).toHaveTextContent(description ?? '');
  }
  expect(form.page.findAllInputs()).toHaveLength(1);
  expect(queues).not.toHaveBeenCalled();
  expect(select.findDropdown().findOptionByValue('lambda')?.getElement()).toHaveTextContent('Lambda function');
  act(() => select.selectOptionByValue('lambda'));
  expect(form.fieldNamed('Function').findDescription()?.getElement()).toHaveTextContent(
    "After saving, check EventBridge access on the rule's Targets table.",
  );
  expect(validateTarget(form.draft()).resource).toBe('Choose a function.');
  expect(buildTarget(form.draft())).toBeUndefined();
});

it('lists current unqualified functions on open, follows Marker and selects by ARN', async () => {
  const nextArn = `${functionArn}-next`;
  const send = vi
    .spyOn(LambdaClient.prototype, 'send')
    .mockResolvedValueOnce({
      Functions: [
        lambda,
        ...['$LATEST', '1', 'live'].map((qualifier) => ({
          ...lambda,
          FunctionArn: `${functionArn}:${qualifier}`,
        })),
      ],
      NextMarker: 'next',
    } as never)
    .mockResolvedValueOnce({ Functions: [{ FunctionArn: nextArn, FunctionName: 'later' }] } as never)
    .mockResolvedValueOnce({ Functions: [] } as never);
  const form = open();
  await form.choose(1, 'Target kind', 'lambda');
  const select = form.selectNamed('Function');
  expect(send).not.toHaveBeenCalled();
  act(() => select.openDropdown());
  await waitFor(() =>
    expect(select.findDropdown().findOptionByValue(functionArn)?.getElement()).toHaveTextContent(
      `ordersnodejs22.x · ${functionArn}`,
    ),
  );
  expect(select.findDropdown().findOptions()).toHaveLength(1);
  const client = send.mock.contexts[0] as LambdaClient;
  await expect(client.config.endpoint?.()).resolves.toMatchObject({
    hostname: '127.0.0.1',
    port: 8327,
  });
  act(() => screen.getByRole('button', { name: 'Load more' }).click());
  await waitFor(() =>
    expect(select.findDropdown().findOptionByValue(nextArn)?.getElement()).toHaveTextContent(`later${nextArn}`),
  );
  act(() => select.selectOptionByValue(nextArn));
  expect(buildTarget(form.draft())).toEqual({ Id: 'delivery', Arn: nextArn });
  act(() => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().getElement()).toHaveTextContent('No functions found'));
  expect(send).toHaveBeenCalledTimes(3);
  for (const [index, marker] of [undefined, 'next', undefined].entries()) {
    const [command] = send.mock.calls[index] ?? [];
    expect(command).toBeInstanceOf(ListFunctionsCommand);
    expect((command as ListFunctionsCommand).input.Marker).toBe(marker);
  }
  expect(buildTarget(form.draft())).toEqual({ Id: 'delivery', Arn: nextArn });
});

it('distinguishes loading functions, retryable failure, and an unavailable ListFunctions', async () => {
  const reply = deferred<ListFunctionsCommandOutput>();
  const send = vi
    .spyOn(LambdaClient.prototype, 'send')
    .mockReturnValueOnce(reply.promise as never)
    .mockResolvedValueOnce({ Functions: [lambda] } as never)
    .mockRejectedValueOnce(notImplemented('ListFunctions'));
  const form = open();
  await form.choose(1, 'Target kind', 'lambda');
  const select = form.selectNamed('Function');
  act(() => select.openDropdown());
  await waitFor(() => {
    expect(send).toHaveBeenCalledOnce();
    expect(select.findDropdown().getElement()).toHaveTextContent('Loading functions');
  });
  await act(async () =>
    reply.reject({
      name: 'AccessDeniedException',
      $fault: 'client',
      $metadata: { httpStatusCode: 403 },
      message: 'Function listing refused',
    }),
  );
  await waitFor(() =>
    expect(select.findDropdown().getElement()).toHaveTextContent('ListFunctions was refused: Function listing refused'),
  );
  const retry = select.findErrorRecoveryButton();
  expect(retry?.getElement()).toHaveAccessibleName('Retry');
  act(() => retry?.click());
  await waitFor(() => expect(select.findDropdown().findOptionByValue(functionArn)).not.toBeNull());
  expect(send).toHaveBeenCalledTimes(2);
  act(() => select.closeDropdown());
  act(() => select.openDropdown());
  await waitFor(() =>
    expect(select.findDropdown().getElement()).toHaveTextContent(
      'Not implemented by the emulator. The emulator answered 501 Not Implemented for ListFunctions.',
    ),
  );
  expect(select.findDropdown().findOptions()).toHaveLength(0);
  expect(buildTarget(form.draft())).toBeUndefined();
});

it('clears a FIFO choice and its fields across kind changes, ignoring the late function list', async () => {
  const reply = deferred<ListFunctionsCommandOutput>();
  const send = vi.spyOn(LambdaClient.prototype, 'send').mockReturnValueOnce(reply.promise as never);
  const form = open();
  await form.choose(1, 'Target kind', 'sqs');
  await form.choose(2, 'Queue', queueA.value);
  act(() => form.fieldNamed('Message group ID').findControl()?.findInput()?.setInputValue('orders'));
  await waitFor(() =>
    expect(buildTarget(form.draft())).toEqual({
      Id: 'delivery',
      Arn: 'arn:queue',
      SqsParameters: { MessageGroupId: 'orders' },
    }),
  );
  await form.choose(1, 'Target kind', 'lambda');
  expect(form.draft()).toMatchObject({ resource: undefined, queueArn: undefined, messageGroupId: '' });
  expect(screen.queryByRole('textbox', { name: 'Message group ID' })).toBeNull();
  act(() => form.selectNamed('Function').openDropdown());
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  await form.choose(1, 'Target kind', 'sqs');
  await act(async () => reply.resolve({ $metadata: {}, Functions: [lambda] }));
  expect(form.draft()).toMatchObject({ kind: 'sqs', resource: undefined, queueArn: undefined, messageGroupId: '' });
  expect(form.selectNamed('Queue').findTrigger().getElement()).toHaveTextContent('Choose a queue');
  expect(buildTarget(form.draft())).toBeUndefined();
});

it('lists resources only for the selected kind, clears a choice and shows empty lists', async () => {
  const form = open();
  await form.choose(1, 'Target kind', 'sns');
  await form.choose(2, 'Topic', topic.value);
  expect(form.draft().resource).toEqual(topic);
  await form.choose(1, 'Target kind', 'logs');
  expect(form.draft().resource).toBeUndefined();
  await form.choose(2, 'Log group', group.value);
  expect(form.draft().resource).toEqual(group);
  queues.mockResolvedValueOnce({ items: [] });
  await form.choose(1, 'Target kind', 'sqs');
  const select = form.select(2, 'Queue');
  act(() => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().getElement()).toHaveTextContent('No queues'));
});

it('describes each input choice and opens the corresponding field', async () => {
  const form = open();
  const select = form.select(2, 'What the target receives');
  act(() => select.openDropdown());
  expect(select.findDropdown().findOptionByValue('matched')?.getElement()).toHaveTextContent(
    'The whole event, as JSON.',
  );
  expect(select.findDropdown().findOptionByValue('constant')?.getElement()).toHaveTextContent(
    'The same JSON text for every event.',
  );
  expect(select.findDropdown().findOptionByValue('path')?.getElement()).toHaveTextContent('such as $.detail.');
  act(() => select.selectOptionByValue('constant'));
  const json = form.field(3, 'JSON text');
  expect(json.findConstraint()?.getElement()).toHaveTextContent('Up to 8192 characters.');
  expect(json.findControl()?.findTextarea()?.getElement()).toBeVisible();
  await form.choose(2, 'What the target receives', 'path');
  expect(form.page.findTextarea()).toBeNull();
  const path = form.field(3, 'JSON path');
  expect(path.findConstraint()?.getElement()).toHaveTextContent('Up to 256 characters.');
  expect(path.findControl()?.findInput()?.getElement()).toBeVisible();
});

function deferred<T = string>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((answer, refuse) => {
    resolve = answer;
    reject = refuse;
  });
  return { resolve, reject, promise };
}

it('waits for the queue ARN and keeps its Retry at the field after a read fails', async () => {
  const pending = deferred();
  arnRead.mockReturnValueOnce(pending.promise);
  const form = open();
  await form.choose(1, 'Target kind', 'sqs');
  await form.choose(2, 'Queue', queueB.value);
  await waitFor(() => expect(form.page.findStatusIndicator()?.getElement()).toHaveTextContent('Reading queue ARN'));
  expect(arnRead).toHaveBeenCalledWith(connection.engineOrigin, queueB.value, expect.any(AbortSignal));
  expect(buildTarget(form.draft())).toBeUndefined();
  await act(async () =>
    pending.reject(
      new RequestError({
        kind: 'other',
        operation: 'GetQueueAttributes',
        code: 'Denied',
        message: 'Queue read refused',
      }),
    ),
  );
  const retry = await waitFor(() => {
    expect(form.page.findStatusIndicator()?.getElement()).toHaveTextContent('The queue ARN could not be read');
    expect(form.page.getElement()).toHaveTextContent('Queue read refused');
    const button = form.page.findButton();
    expect(button?.getElement()).toHaveAccessibleName('Retry');
    return button;
  });
  act(() => retry?.click());
  await waitFor(() => expect(buildTarget(form.draft())?.Arn).toBe('arn:queue'));
  expect(arnRead).toHaveBeenCalledTimes(2);
});

it('requires a message group ID only when the chosen queue is FIFO', async () => {
  const form = open();
  await form.choose(1, 'Target kind', 'sqs');
  await form.choose(2, 'Queue', queueA.value);
  expect(form.field(3, 'Message group ID')?.findDescription()?.getElement()).toHaveTextContent(
    'Required for a FIFO queue.',
  );
  expect(validateTarget(form.draft()).messageGroupId).toBeDefined();
  await form.choose(2, 'Queue', queueB.value);
  expect(form.field(3, 'What the target receives').findControl()?.findSelect()?.getElement()).toBeVisible();
  expect(form.page.findAllFormFields()).toHaveLength(4);
  expect(validateTarget(form.draft()).messageGroupId).toBeUndefined();
});

it.each(['before', 'after'])('drops the old queue ARN arriving %s the selected queue ARN', async (order) => {
  const a = deferred();
  const b = deferred();
  arnRead.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
  const form = open();
  await form.choose(1, 'Target kind', 'sqs');
  await form.choose(2, 'Queue', queueA.value);
  await waitFor(() => expect(arnRead).toHaveBeenCalledTimes(1));
  await form.choose(2, 'Queue', queueB.value);
  await waitFor(() => expect(arnRead).toHaveBeenCalledTimes(2));
  expect(arnRead.mock.calls[0]?.[2].aborted).toBe(true);
  if (order === 'before') await act(async () => a.resolve('arn:old'));
  expect(buildTarget(form.draft())).toBeUndefined();
  await act(async () => b.resolve('arn:selected'));
  await waitFor(() => expect(buildTarget(form.draft())?.Arn).toBe('arn:selected'));
  if (order === 'after') await act(async () => a.resolve('arn:old'));
  expect(buildTarget(form.draft())?.Arn).toBe('arn:selected');
});

it('drops the old queue answer after changing kind', async () => {
  const a = deferred();
  arnRead.mockReturnValueOnce(a.promise);
  const form = open();
  await form.choose(1, 'Target kind', 'sqs');
  await form.choose(2, 'Queue', queueA.value);
  await waitFor(() => expect(arnRead).toHaveBeenCalledTimes(1));
  await form.choose(1, 'Target kind', 'sns');
  await act(async () => a.resolve('arn:old'));
  expect(form.draft()).toMatchObject({ kind: 'sns', resource: undefined, queueArn: undefined });
  expect(arnRead.mock.calls[0]?.[2].aborted).toBe(true);
});

it('shows a failed choice read with Retry and reads that choice again', async () => {
  topics.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'ListTopics',
      code: 'Denied',
      message: 'Topic read refused',
    }),
  );
  const form = open();
  await form.choose(1, 'Target kind', 'sns');
  const select = form.select(2, 'Topic');
  act(() => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().getElement()).toHaveTextContent('Topic read refused'));
  const retry = select.findErrorRecoveryButton();
  expect(retry?.getElement()).toHaveAccessibleName('Retry');
  act(() => retry?.click());
  await waitFor(() => expect(select.findDropdown().findOptionByValue(topic.value)).not.toBeNull());
  expect(topics).toHaveBeenCalledTimes(2);
});

it.each([
  ['sqs', 'Queue', 'ListQueues', queues],
  ['sns', 'Topic', 'ListTopics', topics],
  ['logs', 'Log group', 'DescribeLogGroups', logs],
] as const)(
  'shows the unavailable %s list, offers no resource and keeps the row unsendable',
  async (kind, label, operation, reader) => {
    reader.mockRejectedValueOnce(notImplemented(operation));
    const form = open();
    await form.choose(1, 'Target kind', kind);
    const select = form.select(2, label);
    act(() => select.openDropdown());
    await waitFor(() =>
      expect(select.findDropdown().getElement()).toHaveTextContent('Not implemented by the emulator'),
    );
    expect(select.findDropdown().getElement()).toHaveTextContent(operation);
    expect(select.findDropdown().findOptions()).toHaveLength(0);
    expect(buildTarget(form.draft())).toBeUndefined();
  },
);

it('shows a GetQueueAttributes 501 at the queue and keeps the selected row unsendable', async () => {
  arnRead.mockRejectedValueOnce(notImplemented('GetQueueAttributes'));
  const form = open();
  await form.choose(1, 'Target kind', 'sqs');
  await form.choose(2, 'Queue', queueB.value);
  await waitFor(() =>
    expect(form.page.findStatusIndicator()?.getElement()).toHaveTextContent('Not implemented by the emulator'),
  );
  expect(form.page.getElement()).toHaveTextContent('GetQueueAttributes');
  expect(buildTarget(form.draft())).toBeUndefined();
});

it('offers transformed input and lets the developer add and remove named path rows', () => {
  const form = open();
  const select = form.selectNamed('What the target receives');
  act(() => select.openDropdown());
  const dropdown = select.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(4);
  expect(dropdown.findOptions()[3]?.getElement()).toHaveTextContent(
    'TransformedText built from a template, with values of the event put in its placeholders.',
  );
  act(() => select.selectOptionByValue('transformed'));
  const paths = form.fieldNamed('Input paths');
  expect(paths.findConstraint()?.getElement()).toHaveTextContent('Up to 100. A path starts with $.');
  const editor = paths.findControl()?.findAttributeEditor();
  expect(editor?.findRows()).toHaveLength(0);
  act(() => editor?.findAddButton().click());
  const row = editor?.findRows()[0];
  expect(row?.findField(1)?.findLabel()?.getElement()).toHaveTextContent('Name');
  expect(row?.findField(2)?.findLabel()?.getElement()).toHaveTextContent('JSON path');
  expect(form.draft().paths).toEqual([{ key: 0, name: '', path: '' }]);
  act(() => row?.findRemoveButton()?.click());
  expect(editor?.findRows()).toHaveLength(0);
  const template = form.fieldNamed('Input template');
  expect(template.findConstraint()?.getElement()).toHaveTextContent('1 to 8192 characters.');
  expect(template.findDescription()?.getElement()).toHaveTextContent('angle brackets');
});

it('disables adding a path when there are 100 rows', () => {
  const form = open({
    initial: {
      ...emptyTarget(),
      inputKind: 'transformed',
      paths: Array.from({ length: 100 }, (_, key) => ({ key, name: String(key), path: '$' })),
    },
  });
  const editor = form.page.findAttributeEditor();
  expect(editor?.findAddButton().getElement()).toHaveAttribute('aria-disabled', 'true');
  act(() => editor?.findAddButton().click());
  expect(form.draft().paths).toHaveLength(100);
});

const standardArn = 'arn:aws:sqs:us-east-1:123456789012:failed';
const fifoArn = 'arn:aws:sqs:us-east-1:123456789012:failed.fifo';

function mockQueueChoices() {
  let list!: (answer: unknown) => void;
  const send = vi
    .spyOn(SQSClient.prototype, 'send')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          list = resolve;
        }),
    )
    .mockResolvedValueOnce({ Attributes: { QueueArn: standardArn } } as never)
    .mockResolvedValueOnce({ Attributes: { QueueArn: fifoArn, FifoQueue: 'true' } } as never);
  return { send, answer: () => list({ QueueUrls: [queueB.value, queueA.value] }) };
}

it('opens collapsed and offers standard dead-letter queues, optional retries and a role', async () => {
  const { send, answer } = mockQueueChoices();
  const form = open();
  const delivery = form.page.findExpandableSection();
  expect(delivery?.findExpandedContent()).toBeNull();
  act(() => delivery?.findHeader().click());
  const queue = form.selectNamed('Dead-letter queue');
  expect(queue.findTrigger().getElement()).toHaveTextContent('NoneThe target has no dead-letter queue.');
  act(() => queue.openDropdown());
  await waitFor(() => {
    expect(send).toHaveBeenCalledOnce();
    expect(queue.findDropdown().getElement()).toHaveTextContent('Loading queues');
  });
  await act(async () => answer());
  await waitFor(() =>
    expect(queue.findDropdown().findOptionByValue(standardArn)?.getElement()).toHaveTextContent(`failed${standardArn}`),
  );
  expect(queue.findDropdown().findOptionByValue(fifoArn)).toBeNull();
  act(() => queue.selectOptionByValue(standardArn));
  expect(form.fieldNamed('Dead-letter queue').findDescription()?.getElement()).toHaveTextContent(
    'Events the emulator cannot deliver to the target are sent to this queue, with the reason in its message attributes.',
  );
  const attempts = form.fieldNamed('Maximum retry attempts');
  expect(attempts.findConstraint()?.getElement()).toHaveTextContent('Optional. 0 to 185.');
  expect(attempts.findDescription()?.getElement()).toHaveTextContent('What it does with them was not observed.');
  expect(form.fieldNamed('Maximum event age (seconds)').findConstraint()?.getElement()).toHaveTextContent(
    'Optional. 60 to 86400.',
  );
  expect(form.selectNamed('Role').findTrigger().getElement()).toHaveTextContent('NoneThe target has no role.');
});

it.each([standardArn, fifoArn])('shows held queue %s and identifies a queue outside the list', async (arn) => {
  const { send, answer } = mockQueueChoices();
  const form = open({
    target: {
      Id: 'delivery',
      Arn: arn,
      DeadLetterConfig: { Arn: arn },
      ...(arn === fifoArn && {
        SqsParameters: { MessageGroupId: 'orders' },
      }),
    },
  });
  expect(screen.getByText('Target ID')).toBeVisible();
  expect(screen.getByText('delivery')).toBeVisible();
  expect(screen.getByText('ARN')).toBeVisible();
  expect(screen.queryByText('Target kind')).toBeNull();
  expect(screen.queryByText('Queue', { exact: true })).toBeNull();
  const group = screen.queryByRole('textbox', { name: 'Message group ID' });
  if (arn === fifoArn) expect(group).toBeRequired();
  else expect(group).toBeNull();
  expect(form.page.findExpandableSection()?.findExpandedContent()).not.toBeNull();
  const select = form.selectNamed('Dead-letter queue');
  const trigger = select.findTrigger().getElement();
  expect(trigger).toHaveTextContent(arn === fifoArn ? 'failed.fifo' : 'failed');
  act(() => select.openDropdown());
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  await act(async () => answer());
  await waitFor(() => expect(select.findDropdown().findOptionByValue(standardArn)).not.toBeNull());
  if (arn === fifoArn) {
    expect(trigger).toHaveTextContent("Not in the emulator's list");
    expect(select.findDropdown().findOptionByValue(fifoArn)).toBeNull();
  } else {
    expect(trigger).toHaveTextContent(standardArn);
    expect(trigger).not.toHaveTextContent("Not in the emulator's list");
  }
});

it.each([{ RetryPolicy: { MaximumRetryAttempts: 0 } }, { RoleArn: 'arn:aws:iam::123456789012:role/deliver' }])(
  'expands delivery settings for a held %j',
  (settings) => {
    const form = open({ target: { Id: 'delivery', Arn: standardArn, ...settings } });
    expect(form.page.findExpandableSection()?.findExpandedContent()).not.toBeNull();
  },
);

it('shows field and row errors and can focus each added control, including a collapsed setting', () => {
  const initial = {
    ...emptyTarget(),
    inputKind: 'transformed',
    retryAttempts: '186',
    eventAge: '1',
    paths: [
      { key: 0, name: 'n', path: 'detail.n' },
      { key: 1, name: '', path: '$' },
    ],
  } as const;
  const draft: TargetDraft = { ...initial, paths: [...initial.paths] };
  const form = open({ initial: draft, errors: validateTarget(draft) });
  const editor = form.page.findAttributeEditor();
  const firstPath = editor?.findRows()[0]?.findField(2);
  expect(firstPath?.findError()?.getElement()).toHaveTextContent('Enter a path that starts with $.');
  expect(editor?.findRows()[1]?.findField(1)?.findError()?.getElement()).toHaveTextContent('Enter a name.');
  act(() => form.ref.current?.focus('paths'));
  expect(firstPath?.findControl()?.findInput()?.findNativeInput().getElement()).toHaveFocus();
  expect(form.fieldNamed('Input template').findError()?.getElement()).toHaveTextContent(
    'Enter a template of 1 to 8192 characters.',
  );
  act(() => form.ref.current?.focus('template'));
  expect(screen.getByRole('textbox', { name: 'Input template' })).toHaveFocus();
  act(() => form.ref.current?.focus('retryAttempts'));
  expect(screen.getByRole('textbox', { name: 'Maximum retry attempts' })).toHaveFocus();
  expect(form.fieldNamed('Maximum retry attempts').findError()?.getElement()).toHaveTextContent(
    'Enter a whole number from 0 to 185.',
  );
  act(() => form.ref.current?.focus('eventAge'));
  expect(screen.getByRole('textbox', { name: 'Maximum event age (seconds)' })).toHaveFocus();
  expect(form.fieldNamed('Maximum event age (seconds)').findError()?.getElement()).toHaveTextContent(
    'Enter a whole number from 60 to 86400.',
  );
  for (const [field, label] of [
    ['deadLetter', 'Dead-letter queue'],
    ['role', 'Role'],
  ] as const) {
    act(() => form.ref.current?.focus(field));
    expect(form.selectNamed(label).findTrigger().getElement()).toHaveFocus();
  }
});
