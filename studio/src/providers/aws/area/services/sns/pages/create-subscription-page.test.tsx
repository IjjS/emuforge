import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';

// S4 rendered inside the area's layout, with the calls of `api.ts` answered by the case and the topic page's tabs
// replaced by stand-ins (`api.test.ts` proves the calls against a fake engine; `endpoint-select.test.tsx` the paging).

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return {
    ...real,
    getTopic: vi.fn(),
    subscribe: vi.fn(),
    allowDelivery: vi.fn(),
  };
});

vi.mock('../components/subscriptions-tab', () => ({
  SubscriptionsTab: () => <div data-testid="stand-in-subscriptions" />,
}));

vi.mock('../components/publish-tab', () => ({
  PublishTab: () => <div data-testid="stand-in-publish" />,
}));

const ARN = 'arn:aws:sns:us-east-1:000000000000:orders';
const TOPIC_PATH = `/aws/sns/topics/topic/${encodeURIComponent(ARN)}`;
const SUBSCRIBE_PATH = `${TOPIC_PATH}/subscribe`;

const queueArn = (name: string) => `arn:aws:sqs:us-east-1:000000000000:${name}`;
const queueUrl = (name: string) => `https://127.0.0.1:9314/000000000000/${name}`;
const QUEUE = { name: 'inbox', url: queueUrl('inbox'), arn: queueArn('inbox') };
const FUNCTION = { name: 'worker', arn: 'arn:aws:lambda:us-east-1:000000000000:function:worker' };

// The area's queue and function lists read the emulator through the engine: the test plays it behind `fetch`, SQS in
// its JSON protocol and Lambda's `ListFunctions`.
interface Sent {
  operation: string;
  body: Record<string, unknown>;
}
let sent: Sent[];
let queueNames: string[];
let functionNames: { name: string; runtime?: string; description?: string }[];

async function engine(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(String(input), init);
  const url = new URL(request.url);
  if (url.pathname === '/__emuforge/session') {
    return Response.json({ token: 'token-681-s4' });
  }
  if (/^\/2015-03-31\/functions\/?$/.test(url.pathname)) {
    sent.push({ operation: 'ListFunctions', body: {} });
    return Response.json({
      Functions: functionNames.map(({ name, runtime, description }) => ({
        FunctionName: name,
        FunctionArn: `arn:aws:lambda:us-east-1:000000000000:function:${name}`,
        ...(runtime === undefined ? {} : { Runtime: runtime }),
        ...(description === undefined ? {} : { Description: description }),
      })),
    });
  }
  const operation = request.headers.get('x-amz-target')?.split('.').at(-1) ?? '';
  const body = JSON.parse((await request.text()) || '{}') as Record<string, unknown>;
  sent.push({ operation, body });
  if (operation === 'ListQueues') {
    const prefix = typeof body['QueueNamePrefix'] === 'string' ? body['QueueNamePrefix'] : '';
    return Response.json({ QueueUrls: queueNames.filter((name) => name.startsWith(prefix)).map(queueUrl) });
  }
  if (operation === 'GetQueueAttributes') {
    const name = String(body['QueueUrl']).split('/').at(-1) ?? '';
    return Response.json({ Attributes: { QueueArn: queueArn(name) } });
  }
  return Response.json({ __type: 'UnknownOperation', message: operation }, { status: 400 });
}

const ENGINE = 'http://127.0.0.1:8314';
const EMULATOR = { port: 9314, endpoint: 'https://127.0.0.1:9314' };
const connection: AreaConnection = {
  result: { kind: 'connected', checkedAt: 0, emulator: EMULATOR } satisfies CheckResult,
  engineOrigin: ENGINE,
};

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  let changes = seen.changes;
  if (seen.pathname !== pathname) {
    changes += 1;
    setSeen({ pathname, changes });
  }
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={changes}
      connection={connection}
    />
  );
}

function matchMedia(query: string): MediaQueryList {
  return {
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  } as unknown as MediaQueryList;
}

function open(path = SUBSCRIBE_PATH) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function found(): api.TopicRead {
  return { found: true, topic: { arn: ARN, fifo: false, contentBasedDeduplication: false } };
}

const refused = (operation: string, code: string, message: string) =>
  new RequestError({ kind: 'other', operation, code, message });

async function loaded() {
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Create subscription' })).toBeInTheDocument();
  });
}

function endpointSelect() {
  const select = PAGE.findSelect();
  if (select === null) {
    throw new Error('no endpoint field');
  }
  return select;
}

async function choose(value: string) {
  endpointSelect().openDropdown();
  await waitFor(() => {
    expect(endpointSelect().findDropdown().findOptionByValue(value)).not.toBeNull();
  });
  endpointSelect().selectOptionByValue(value);
}

/** The "Dead-letter queue" field: the second select of the form. */
function deadLetterSelect() {
  const select = PAGE.findAllSelects()[1];
  if (select === undefined) {
    throw new Error('no dead-letter field');
  }
  return select;
}

async function chooseDeadLetter(value: string) {
  deadLetterSelect().openDropdown();
  await waitFor(() => {
    expect(deadLetterSelect().findDropdown().findOptionByValue(value)).not.toBeNull();
  });
  deadLetterSelect().selectOptionByValue(value);
}

const deadLetterValues = () =>
  (deadLetterSelect().findDropdown().findOptions() ?? []).map((option) => option.getElement().dataset['value']);

const operations = () => sent.map(({ operation }) => operation);

function protocolTiles() {
  const tiles = PAGE.findTiles();
  if (tiles === null) {
    throw new Error('no protocol tiles');
  }
  return tiles;
}

function allowCheckbox() {
  const checkbox = PAGE.findCheckbox();
  if (checkbox === null) {
    throw new Error('no checkbox');
  }
  return checkbox;
}

/** The form's own alert, not the local-emulator notice. */
function formAlert() {
  const form = PAGE.findForm();
  return form === null ? null : createWrapper(form.getElement()).findAlert();
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Create subscription' }));
}

async function onTopicPage(router: ReturnType<typeof open>) {
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(TOPIC_PATH);
  });
}

function flashText(): string {
  return text(PAGE.findFlashbar()?.getElement());
}

function flashType(): string | undefined {
  const types = ['success', 'warning', 'info', 'error'] as const;
  return types.find((type) => (PAGE.findFlashbar()?.findItemsByType(type).length ?? 0) > 0);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', matchMedia);
  vi.mocked(api.getTopic).mockResolvedValue(found());
  sent = [];
  queueNames = ['inbox', 'audit'];
  functionNames = [{ name: 'worker', runtime: 'nodejs22.x', description: 'Handles orders' }];
  vi.stubGlobal('fetch', engine);
  vi.mocked(api.subscribe).mockResolvedValue(`${ARN}:sub-1`);
  vi.mocked(api.allowDelivery).mockResolvedValue({ outcome: 'added' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Create subscription', () => {
  it('opens with "Amazon SQS" chosen, no endpoint and the checkbox on; the description names the topic', async () => {
    open();
    await loaded();
    expect(screen.getByRole('heading', { level: 1, name: 'Create subscription' })).toBeInTheDocument();
    expect(screen.getByText('Subscribes a queue or a function to orders.')).toBeInTheDocument();
    expect(protocolTiles().findItemByValue('sqs')?.findNativeInput().getElement()).toBeChecked();
    expect(text(protocolTiles().findItemByValue('sqs')?.findLabel().getElement())).toContain('Amazon SQS');
    expect(endpointSelect().findTrigger().getElement().textContent).toContain('Choose a queue');
    expect(allowCheckbox().findNativeInput().getElement()).toBeChecked();
    expect(
      screen.getByText(/Adds a statement to the queue's policy that lets this topic send messages/),
    ).toBeInTheDocument();
    expect(vi.mocked(api.getTopic).mock.calls[0]?.[1]).toBe(ARN);
  });

  it('"Create subscription" without an endpoint → "Choose a queue." / "Choose a function.", nothing sent', async () => {
    open();
    await loaded();
    submit();
    await waitFor(() => {
      expect(screen.getByText('Choose a queue.')).toBeInTheDocument();
    });
    protocolTiles().findItemByValue('lambda')?.findNativeInput().click();
    await waitFor(() => {
      expect(screen.getByText('Choose a function.')).toBeInTheDocument();
    });
    submit();
    expect(api.subscribe).not.toHaveBeenCalled();
    expect(api.allowDelivery).not.toHaveBeenCalled();
  });

  it('a queue chosen, the checkbox on, no permission yet → subscribe, then the permission; the topic with the result', async () => {
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'sqs',
      endpoint: QUEUE.arn,
    });
    expect(vi.mocked(api.allowDelivery).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'sqs',
      endpoint: QUEUE.arn,
      queueUrl: QUEUE.url,
    });
    expect(vi.mocked(api.subscribe).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.allowDelivery).mock.invocationCallOrder[0] ?? 0,
    );
    await waitFor(() => {
      expect(flashText()).toContain('Subscribed inbox to orders.');
    });
    expect(flashType()).toBe('success');
  });

  it('the checkbox off → subscribe only', async () => {
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    allowCheckbox().findNativeInput().click();
    submit();
    await onTopicPage(router);
    expect(api.subscribe).toHaveBeenCalledTimes(1);
    expect(api.allowDelivery).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(flashText()).toContain('Subscribed inbox to orders.');
    });
  });

  it('the queue already allows the topic → subscribe only, the same result', async () => {
    vi.mocked(api.allowDelivery).mockResolvedValue({ outcome: 'already-allowed' });
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    submit();
    await onTopicPage(router);
    await waitFor(() => {
      expect(flashText()).toContain('Subscribed inbox to orders.');
    });
    expect(flashText()).not.toContain('not changed');
    expect(flashType()).toBe('success');
  });

  it('the policy cannot be told → "Subscribed … Its policy was not changed:" with the reason, as a warning', async () => {
    vi.mocked(api.allowDelivery).mockResolvedValue({
      outcome: 'not-changed',
      reason: 'it has a Deny statement, which Studio does not evaluate',
    });
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    submit();
    await onTopicPage(router);
    await waitFor(() => {
      expect(flashText()).toContain(
        'Subscribed inbox to orders. Its policy was not changed: it has a Deny statement, which Studio does not evaluate.',
      );
    });
    expect(flashType()).toBe('warning');
  });

  it('adding fails → "Subscribed … Its policy was not changed:" with the code and message, as a warning', async () => {
    vi.mocked(api.allowDelivery).mockRejectedValue(
      refused('SetQueueAttributes', 'InvalidAttributeValue', 'Invalid value for the parameter Policy.'),
    );
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    submit();
    await onTopicPage(router);
    await waitFor(() => {
      expect(flashText()).toContain(
        'Subscribed inbox to orders. Its policy was not changed: InvalidAttributeValue: Invalid value for the parameter Policy.',
      );
    });
    expect(flashType()).toBe('warning');
  });

  it('`Subscribe` refused → the form stays with the code and message; no permission is sent', async () => {
    vi.mocked(api.subscribe).mockRejectedValue(
      refused(
        'Subscribe',
        'InvalidParameter',
        'Invalid parameter: Invalid parameter: Endpoint Reason: FIFO SQS Queues can not be subscribed to standard SNS topics',
      ),
    );
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    submit();
    await waitFor(() => {
      expect(formAlert()).not.toBeNull();
    });
    const alert = text(formAlert()?.getElement());
    expect(alert).toContain('InvalidParameter');
    expect(alert).toContain('FIFO SQS Queues can not be subscribed to standard SNS topics');
    expect(api.allowDelivery).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe(SUBSCRIBE_PATH);
    expect(endpointSelect().findTrigger().getElement().textContent).toContain('inbox');
  });

  it('"AWS Lambda" → the field is "Function", the earlier choice is gone; a function chosen → subscribe with its ARN', async () => {
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    protocolTiles().findItemByValue('lambda')?.findNativeInput().click();
    await waitFor(() => {
      expect(PAGE.findAllFormFields().map((field) => text(field.findLabel()?.getElement()))).toContain('Function');
    });
    const labels = PAGE.findAllFormFields().map((field) => text(field.findLabel()?.getElement()));
    expect(labels).toContain('Function');
    expect(labels).not.toContain('Queue');
    expect(endpointSelect().findTrigger().getElement().textContent).toContain('Choose a function');
    expect(screen.getByText(/Adds a permission to the function that lets this topic invoke it/)).toBeInTheDocument();
    await choose(FUNCTION.arn);
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'lambda',
      endpoint: FUNCTION.arn,
    });
    expect(vi.mocked(api.allowDelivery).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'lambda',
      endpoint: FUNCTION.arn,
    });
    await waitFor(() => {
      expect(flashText()).toContain('Subscribed worker to orders.');
    });
  });

  it('a topic the emulator does not hold → "Topic not found"', async () => {
    vi.mocked(api.getTopic).mockResolvedValue({ found: false });
    open();
    await waitFor(() => {
      expect(screen.getByText('Topic not found')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'View topics' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create subscription' })).toBeNull();
  });

  it('a failed read of the topic → its state with "Retry", which reads it again', async () => {
    vi.mocked(api.getTopic)
      .mockRejectedValueOnce(refused('GetTopicAttributes', 'InvalidParameter', 'Invalid parameter: TopicArn'))
      .mockResolvedValueOnce(found());
    open();
    await waitFor(() => {
      expect(screen.getByText('The topic could not be read')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await loaded();
  });

  it('"Cancel" with nothing changed → the topic\'s page at once', async () => {
    const router = open();
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await onTopicPage(router);
  });

  it('"Cancel" after a change → "Discard what you entered?"; "Keep editing" keeps the form, "Discard" leaves', async () => {
    const router = open();
    await loaded();
    allowCheckbox().findNativeInput().click();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).toBeNull();
    });
    expect(router.state.location.pathname).toBe(SUBSCRIBE_PATH);
    expect(allowCheckbox().findNativeInput().getElement()).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const again = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
    fireEvent.click(within(again).getByRole('button', { name: 'Discard' }));
    await onTopicPage(router);
    expect(api.subscribe).not.toHaveBeenCalled();
  });

  it('while subscribing the button reads "Subscribing" and a second press sends nothing', async () => {
    let answer: (arn: string) => void = () => undefined;
    vi.mocked(api.subscribe).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const router = open();
    await loaded();
    await choose(QUEUE.arn);
    submit();
    await waitFor(() => {
      expect(screen.getByText('Subscribing')).toBeInTheDocument();
    });
    fireEvent.submit(
      screen.getByRole('button', { name: /Subscribing|Create subscription/ }).closest('form') as HTMLFormElement,
    );
    expect(api.subscribe).toHaveBeenCalledTimes(1);
    answer(`${ARN}:sub-1`);
    await onTopicPage(router);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 681, T3: the endpoint and the dead-letter queue follow the topic's type.
// ---------------------------------------------------------------------------------------------------------------

const NONE_SENTENCE = 'Nothing is sent. The subscription records no dead-letter queue.';

function fifoTopic(): api.TopicRead {
  return { found: true, topic: { arn: `${ARN}.fifo`, fifo: true, contentBasedDeduplication: false } };
}

describe('Create subscription, the endpoint and dead-letter choices (issue 681, T3)', () => {
  beforeEach(() => {
    queueNames = ['inbox', 'audit', 'jobs.fifo', 'ledger.fifo'];
  });

  it('a standard topic, Amazon SQS → "Queue" offers the standard queues only, with why; the Lambda tile can be chosen', async () => {
    open();
    await loaded();
    expect(screen.getByText('Only standard queues: a standard topic does not deliver to a FIFO queue.')).toBeVisible();
    endpointSelect().openDropdown();
    await waitFor(() => {
      expect(endpointSelect().findDropdown().findOptionByValue(queueArn('audit'))).not.toBeNull();
    });
    expect((endpointSelect().findDropdown().findOptions() ?? []).map((o) => o.getElement().dataset['value'])).toEqual([
      queueArn('inbox'),
      queueArn('audit'),
    ]);
    expect(protocolTiles().findItemByValue('lambda')?.findNativeInput().getElement()).not.toBeDisabled();
  });

  it('a FIFO topic → queues of both kinds and no such description; the Lambda tile cannot be chosen and says why', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(fifoTopic());
    open(`/aws/sns/topics/topic/${encodeURIComponent(`${ARN}.fifo`)}/subscribe`);
    await loaded();
    expect(screen.queryByText(/does not deliver to a FIFO queue/)).toBeNull();
    endpointSelect().openDropdown();
    await waitFor(() => {
      expect(endpointSelect().findDropdown().findOptionByValue(queueArn('jobs.fifo'))).not.toBeNull();
    });
    expect((endpointSelect().findDropdown().findOptions() ?? []).map((o) => o.getElement().dataset['value'])).toEqual([
      queueArn('inbox'),
      queueArn('audit'),
      queueArn('jobs.fifo'),
      queueArn('ledger.fifo'),
    ]);
    expect(protocolTiles().findItemByValue('lambda')?.findNativeInput().getElement()).toBeDisabled();
    expect(screen.getByText('A FIFO topic does not deliver to a Lambda function.')).toBeVisible();
  });

  it('a standard topic, Lambda → "Function" offers the functions by their unqualified ARN with "{runtime} · {description}"', async () => {
    open();
    await loaded();
    protocolTiles().findItemByValue('lambda')?.findNativeInput().click();
    await waitFor(() => {
      expect(PAGE.findAllFormFields().map((field) => text(field.findLabel()?.getElement()))).toContain('Function');
    });
    endpointSelect().openDropdown();
    await waitFor(() => {
      expect(endpointSelect().findDropdown().findOptionByValue(FUNCTION.arn)).not.toBeNull();
    });
    expect(text(endpointSelect().findDropdown().findOptionByValue(FUNCTION.arn)?.findDescription()?.getElement())).toBe(
      'nodejs22.x · Handles orders',
    );
  });

  it("(order) the topic's type not yet read → no queue is read; once it answers FIFO → the lists are the FIFO topic's", async () => {
    let answer: (read: api.TopicRead) => void = () => undefined;
    vi.mocked(api.getTopic).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    open();
    await waitFor(() => {
      expect(screen.getByText('Loading topic')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Create subscription' })).toBeNull();
    expect(operations()).toEqual([]);
    answer(fifoTopic());
    await loaded();
    deadLetterSelect().openDropdown();
    await waitFor(() => {
      expect(deadLetterSelect().findDropdown().findOptionByValue(queueArn('jobs.fifo'))).not.toBeNull();
    });
    expect(deadLetterValues()).toEqual(['', queueArn('jobs.fifo'), queueArn('ledger.fifo')]);
  });

  it('"Dead-letter queue" starts on "None" with its sentence; a standard topic offers standard queues, with the kind named', async () => {
    open();
    await loaded();
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('None');
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain(NONE_SENTENCE);
    expect(
      screen.getByText(
        "The subscription records this queue for messages it cannot deliver. Its policy must let the topic send to it. Only standard queues: a dead-letter queue is of the topic's type.",
      ),
    ).toBeVisible();
    deadLetterSelect().openDropdown();
    await waitFor(() => {
      expect(deadLetterSelect().findDropdown().findOptionByValue(queueArn('audit'))).not.toBeNull();
    });
    expect(deadLetterValues()).toEqual(['', queueArn('inbox'), queueArn('audit')]);
  });

  it("a FIFO topic → the dead-letter queues are FIFO whatever the endpoint's kind, and the description says FIFO", async () => {
    vi.mocked(api.getTopic).mockResolvedValue(fifoTopic());
    open(`/aws/sns/topics/topic/${encodeURIComponent(`${ARN}.fifo`)}/subscribe`);
    await loaded();
    expect(screen.getByText(/Only FIFO queues: a dead-letter queue is of the topic's type\./)).toBeVisible();
    await choose(queueArn('inbox'));
    deadLetterSelect().openDropdown();
    await waitFor(() => {
      expect(deadLetterSelect().findDropdown().findOptionByValue(queueArn('jobs.fifo'))).not.toBeNull();
    });
    expect(deadLetterValues()).toEqual(['', queueArn('jobs.fifo'), queueArn('ledger.fifo')]);
  });

  it('the endpoint queue is not offered as the dead-letter queue', async () => {
    open();
    await loaded();
    await choose(queueArn('inbox'));
    deadLetterSelect().openDropdown();
    await waitFor(() => {
      expect(deadLetterSelect().findDropdown().findOptionByValue(queueArn('audit'))).not.toBeNull();
    });
    expect(deadLetterValues()).toEqual(['', queueArn('audit')]);
  });

  it('a dead-letter queue chosen, then chosen as the endpoint → back to "None"; another endpoint, or the protocol changed → kept', async () => {
    open();
    await loaded();
    await chooseDeadLetter(queueArn('audit'));
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('audit');
    await choose(queueArn('inbox'));
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('audit');
    protocolTiles().findItemByValue('lambda')?.findNativeInput().click();
    await waitFor(() => {
      expect(PAGE.findAllFormFields().map((field) => text(field.findLabel()?.getElement()))).toContain('Function');
    });
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('audit');
    protocolTiles().findItemByValue('sqs')?.findNativeInput().click();
    await waitFor(() => {
      expect(PAGE.findAllFormFields().map((field) => text(field.findLabel()?.getElement()))).toContain('Queue');
    });
    await choose(queueArn('audit'));
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('None');
  });

  it('create with "None" → Subscribe with the endpoint\'s ARN and no dead-letter queue', async () => {
    const router = open();
    await loaded();
    await choose(queueArn('inbox'));
    submit();
    await onTopicPage(router);
    const request = vi.mocked(api.subscribe).mock.calls[0]?.[1];
    expect(request).toEqual({ topicArn: ARN, protocol: 'sqs', endpoint: queueArn('inbox') });
    expect(request).not.toHaveProperty('deadLetterTargetArn');
  });

  it('create with a dead-letter queue → Subscribe naming its ARN', async () => {
    const router = open();
    await loaded();
    await choose(queueArn('inbox'));
    await chooseDeadLetter(queueArn('audit'));
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'sqs',
      endpoint: queueArn('inbox'),
      deadLetterTargetArn: queueArn('audit'),
    });
  });

  it('create with a dead-letter queue and a function endpoint → Subscribe with both ARNs', async () => {
    const router = open();
    await loaded();
    protocolTiles().findItemByValue('lambda')?.findNativeInput().click();
    await waitFor(() => {
      expect(PAGE.findAllFormFields().map((field) => text(field.findLabel()?.getElement()))).toContain('Function');
    });
    await choose(FUNCTION.arn);
    await chooseDeadLetter(queueArn('audit'));
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'lambda',
      endpoint: FUNCTION.arn,
      deadLetterTargetArn: queueArn('audit'),
    });
  });

  it('"Allow this topic to deliver to it" on → a queue\'s policy is written to the URL the list gave', async () => {
    const router = open();
    await loaded();
    await choose(queueArn('inbox'));
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.allowDelivery).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'sqs',
      endpoint: queueArn('inbox'),
      queueUrl: queueUrl('inbox'),
    });
  });

  it('the emulator refuses the create → the form keeps the endpoint and the dead-letter queue', async () => {
    vi.mocked(api.subscribe).mockRejectedValue(
      refused('Subscribe', 'InvalidParameter', 'Invalid parameter: RedrivePolicy'),
    );
    const router = open();
    await loaded();
    await choose(queueArn('inbox'));
    await chooseDeadLetter(queueArn('audit'));
    submit();
    await waitFor(() => {
      expect(formAlert()).not.toBeNull();
    });
    expect(router.state.location.pathname).toBe(SUBSCRIBE_PATH);
    expect(text(endpointSelect().findTrigger().getElement())).toContain('inbox');
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('audit');
  });
});

describe('Create subscription, the checkbox and the field names (issue 681, critique)', () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it('the checkbox follows the endpoint field and the dead-letter queue field follows the checkbox', async () => {
    open();
    await loaded();
    const queue = screen.getByText('Queue', { selector: 'label, label *' });
    const allow = screen.getByText('Allow this topic to deliver to it');
    const deadLetter = screen.getByText('Dead-letter queue', { selector: 'label, label *' });
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(queue.compareDocumentPosition(allow) & after).toBeTruthy();
    expect(allow.compareDocumentPosition(deadLetter) & after).toBeTruthy();
  });

  it('each choice keeps one accessible name from its field label, said once', async () => {
    open();
    await loaded();
    const names = screen
      .getAllByRole('button', { name: /Queue|Dead-letter queue/ })
      .map((button) => button.getAttribute('aria-label') ?? button.textContent ?? '');
    expect(screen.getAllByRole('button', { name: /^Queue/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /^Dead-letter queue/ }).length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name).not.toMatch(/(Queue|Dead-letter queue) \1/);
    }
  });
});
