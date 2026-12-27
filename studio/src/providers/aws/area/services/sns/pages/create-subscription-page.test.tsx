import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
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

/** The result's cases show the topic page's own "Subscriptions" tab; the others its stand-in. */
const tab = vi.hoisted(() => ({ real: false }));

vi.mock('../components/subscriptions-tab', async (importOriginal) => {
  const { SubscriptionsTab, ...rest } = await importOriginal<typeof import('../components/subscriptions-tab')>();
  return {
    ...rest,
    SubscriptionsTab: (props: ComponentProps<typeof SubscriptionsTab>) =>
      tab.real ? <SubscriptionsTab {...props} /> : <div data-testid="stand-in-subscriptions" />,
  };
});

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
/** The answers of the other operations, by operation: SNS and IAM get their form, Firehose its JSON. */
let answers: Map<string, (request: Record<string, unknown>) => Response | Promise<Response>>;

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
  const target = request.headers.get('x-amz-target');
  const payload = await request.text();
  const body: Record<string, unknown> =
    target === null
      ? Object.fromEntries(new URLSearchParams(payload))
      : (JSON.parse(payload || '{}') as Record<string, unknown>);
  const operation = target?.split('.').at(-1) ?? String(body['Action']);
  sent.push({ operation, body });
  const answer = answers.get(operation);
  if (answer !== undefined) {
    return answer(body);
  }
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

/** The form's field `label`. */
function fieldOf(label: string) {
  const field = PAGE.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label);
  if (field === undefined) {
    throw new Error(`no field "${label}"`);
  }
  return field;
}

/**
 * The error of the field `label`; `undefined` for none. A submit shows it at once, so it is read outside `waitFor`:
 * `findError` marks the field's element while it looks, a change of the page that makes `waitFor` check again for ever.
 */
const errorOf = (label: string) => fieldOf(label).findError()?.getElement();
const descriptionOf = (label: string) => fieldOf(label).findDescription()?.getElement();

/** What the page's header says below its title; `undefined` when nothing. */
function pageDescription() {
  const header = PAGE.findAllHeaders().find(
    (each) => text(each.findHeadingText().getElement()) === 'Create subscription',
  );
  if (header === undefined) {
    throw new Error('no page header');
  }
  return header.findDescription()?.getElement();
}

/** Waits for a status of the page that reads `words`. */
async function statusShown(words: string) {
  await waitFor(() => {
    expect(PAGE.findAllStatusIndicators().map((status) => text(status.getElement()))).toContain(words);
  });
}

/** "Discard what you entered?" while it asks. */
const discardDialog = () =>
  PAGE.findAllModals().find((modal) => text(modal.findHeader().getElement()) === 'Discard what you entered?');

/** Waits for the dialog and presses its button `name`. */
async function answerDiscard(name: 'Keep editing' | 'Discard') {
  await waitFor(() => {
    expect(discardDialog()?.isVisible()).toBe(true);
  });
  const button = discardDialog()
    ?.findFooter()
    ?.findAllButtons()
    .find((each) => text(each.getElement()) === name);
  expect(button).toBeDefined();
  button?.click();
}

/** What stands in the form's place while there is no form: a state of the topic's read, or "Topic not found". */
const formPlace = () => PAGE.findAppLayout()?.findContentRegion()?.findContainer()?.findContent();
const formPlaceText = () => text(formPlace()?.getElement());

/** What the page last said in its own live region, the element it was said in; `undefined` for nothing yet. */
const topicAnnouncement = () =>
  PAGE.findAppLayout()
    ?.findContentRegion()
    ?.findAll('[aria-live="polite"][aria-atomic="true"] > span')
    .map((said) => said.getElement())
    .find((said) => text(said) === 'The topic could not be read');

/** The form place's one control, "Retry" of the topic's read. */
function topicRetry() {
  const button = formPlace()?.findButton();
  expect(text(button?.findTextRegion()?.getElement())).toBe('Retry');
  if (button === undefined || button === null) {
    throw new Error('no "Retry"');
  }
  return button;
}

/** "Cancel", the first of the form's actions. */
function cancel() {
  const button = PAGE.findForm()?.findActions()?.findButton();
  expect(text(button?.getElement())).toBe('Cancel');
  button?.click();
}

/** The form's button that submits. */
function submitButton() {
  const button = PAGE.findForm()
    ?.findActions()
    ?.findAllButtons()
    .find((each) => each.getElement().type === 'submit');
  if (button === undefined) {
    throw new Error('no submit button');
  }
  return button;
}

/** Waits for the submit button to load, with "Subscribing" in the live region Cloudscape puts beside it. */
async function subscribingShown() {
  await waitFor(() => {
    expect(submitButton().findLoadingIndicator()).not.toBeNull();
  });
  const regions = PAGE.findForm()?.findActions()?.findAllLiveRegions() ?? [];
  expect(regions.map((region) => text(region.getElement()))).toContain('Subscribing');
}

/** The form's own alert, not the local-emulator notice. */
function formAlert() {
  const form = PAGE.findForm();
  return form === null ? null : createWrapper(form.getElement()).findAlert();
}

function submit() {
  expect(text(submitButton().getElement())).toBe('Create subscription');
  submitButton().click();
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
  answers = new Map();
  tab.real = false;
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
    expect(text(pageDescription())).toBe('Choose an endpoint for orders.');
    expect(protocolTiles().findItemByValue('sqs')?.findNativeInput().getElement()).toBeChecked();
    expect(text(protocolTiles().findItemByValue('sqs')?.findLabel().getElement())).toContain('Amazon SQS');
    expect(endpointSelect().findTrigger().getElement().textContent).toContain('Choose a queue');
    expect(allowCheckbox().findNativeInput().getElement()).toBeChecked();
    expect(text(allowCheckbox().findDescription()?.getElement())).toMatch(
      /Adds a statement to the queue's policy that lets this topic send messages/,
    );
    expect(vi.mocked(api.getTopic).mock.calls[0]?.[1]).toBe(ARN);
  });

  it('"Create subscription" without an endpoint → "Choose a queue." / "Choose a function.", nothing sent', async () => {
    open();
    await loaded();
    submit();
    expect(text(errorOf('Queue'))).toBe('Choose a queue.');
    protocolTiles().findItemByValue('lambda')?.findNativeInput().click();
    expect(text(errorOf('Function'))).toBe('Choose a function.');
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
    expect(text(allowCheckbox().findDescription()?.getElement())).toMatch(
      /Adds a permission to the function that lets this topic invoke it/,
    );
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
    await statusShown('The topic could not be read');
    topicRetry().click();
    await loaded();
  });

  it('a failed read of the topic is announced, and announced again when "Retry" fails the same way', async () => {
    vi.mocked(api.getTopic).mockRejectedValue(refused('GetTopicAttributes', 'InternalError', 'went wrong'));
    open();
    await statusShown('The topic could not be read');
    const first = topicAnnouncement();
    expect(text(first)).toBe('The topic could not be read');

    topicRetry().click();
    await waitFor(() => {
      expect(api.getTopic).toHaveBeenCalledTimes(2);
    });
    await statusShown('The topic could not be read');
    // Another element with the same words: a live region says what is added to it.
    const second = topicAnnouncement();
    expect(text(second)).toBe('The topic could not be read');
    expect(second).not.toBe(first);

    vi.mocked(api.getTopic).mockResolvedValue(found());
    topicRetry().click();
    await loaded();
    expect(topicAnnouncement()).toBe(second);
  });

  it.each(['the first read', '"Retry" of a failed read'])(
    '%s of the topic answered 501 → "Retry" shown, unavailable with the operation, the topic not read again',
    async (when) => {
      const again = when !== 'the first read';
      if (again) {
        vi.mocked(api.getTopic).mockRejectedValueOnce(refused('GetTopicAttributes', 'InternalError', 'went wrong'));
      }
      vi.mocked(api.getTopic).mockRejectedValue(
        new RequestError({ kind: 'not-implemented', operation: 'GetTopicAttributes' }),
      );
      open();
      if (again) {
        await statusShown('The topic could not be read');
        expect(topicRetry().isDisabled()).toBe(false);
        topicRetry().click();
      }
      await statusShown('Not implemented by the emulator');
      expect(formPlaceText()).toContain(
        'The emulator answered 501 Not Implemented for GetTopicAttributes, so Studio cannot show the topic.',
      );
      expect(formPlace()?.getElement()).toBeVisible();
      expect(topicRetry().isDisabled()).toBe(true);
      expect(topicRetry().getElement()).toHaveAccessibleDescription(
        'Not implemented by the emulator: GetTopicAttributes.',
      );
      topicRetry().focus();
      expect(text(topicRetry().findDisabledReason()?.getElement())).toBe(
        'Not implemented by the emulator: GetTopicAttributes.',
      );
      topicRetry().click();
      // The browser is online again, which reads what may be read again.
      act(() => {
        onlineManager.setOnline(false);
        onlineManager.setOnline(true);
      });
      await statusShown('Not implemented by the emulator');
      expect(topicRetry().isDisabled()).toBe(true);
      expect(PAGE.findForm()).toBeNull();
      expect(api.getTopic).toHaveBeenCalledTimes(again ? 2 : 1);
    },
  );

  it('"Cancel" with nothing changed → the topic\'s page at once', async () => {
    const router = open();
    await loaded();
    cancel();
    await onTopicPage(router);
  });

  it('"Cancel" after a change → "Discard what you entered?"; "Keep editing" keeps the form, "Discard" leaves', async () => {
    const router = open();
    await loaded();
    allowCheckbox().findNativeInput().click();
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => {
      expect(discardDialog()).toBeUndefined();
    });
    expect(router.state.location.pathname).toBe(SUBSCRIBE_PATH);
    expect(allowCheckbox().findNativeInput().getElement()).not.toBeChecked();
    cancel();
    await answerDiscard('Discard');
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
    await subscribingShown();
    fireEvent.submit(submitButton().getElement().closest('form') as HTMLFormElement);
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
    expect(text(descriptionOf('Queue'))).toBe(
      'Only standard queues: a standard topic does not deliver to a FIFO queue.',
    );
    expect(descriptionOf('Queue')).toBeVisible();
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
    expect(descriptionOf('Queue')).toBeUndefined();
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
    const why = protocolTiles().findItemByValue('lambda')?.findDescription()?.getElement();
    expect(text(why)).toBe('A FIFO topic does not deliver to a Lambda function.');
    expect(why).toBeVisible();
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
    await statusShown('Loading topic');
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
    expect(text(descriptionOf('Dead-letter queue'))).toBe(
      "The subscription records this queue for messages it cannot deliver. Its policy must let the topic send to it. Only standard queues: a dead-letter queue is of the topic's type.",
    );
    expect(descriptionOf('Dead-letter queue')).toBeVisible();
    deadLetterSelect().openDropdown();
    await waitFor(() => {
      expect(deadLetterSelect().findDropdown().findOptionByValue(queueArn('audit'))).not.toBeNull();
    });
    expect(deadLetterValues()).toEqual(['', queueArn('inbox'), queueArn('audit')]);
  });

  const openFifo = async () => {
    vi.mocked(api.getTopic).mockResolvedValue(fifoTopic());
    const router = open(`/aws/sns/topics/topic/${encodeURIComponent(`${ARN}.fifo`)}/subscribe`);
    await loaded();
    return router;
  };
  const deadLetterTrigger = () => text(deadLetterSelect().findTrigger().getElement());
  const deadLetterWarning = () => fieldOf('Dead-letter queue').findWarning()?.getElement();

  it('a FIFO topic, no endpoint yet → the dead-letter queues are FIFO, and the description says FIFO', async () => {
    await openFifo();
    expect(text(descriptionOf('Dead-letter queue'))).toMatch(
      /Only FIFO queues: a dead-letter queue is of the topic's type\./,
    );
    expect(descriptionOf('Dead-letter queue')).toBeVisible();
    deadLetterSelect().openDropdown();
    await waitFor(() => {
      expect(deadLetterSelect().findDropdown().findOptionByValue(queueArn('jobs.fifo'))).not.toBeNull();
    });
    expect(deadLetterValues()).toEqual(['', queueArn('jobs.fifo'), queueArn('ledger.fifo')]);
  });

  it.each([
    { kind: 'standard', endpoint: 'inbox', target: 'audit' },
    { kind: 'FIFO', endpoint: 'jobs.fifo', target: 'ledger.fifo' },
  ])(
    "a FIFO topic, a $kind queue as the endpoint → the other queues of the endpoint's kind, described so; the one chosen is sent",
    async ({ kind, endpoint, target }) => {
      await openFifo();
      await choose(queueArn(endpoint));
      expect(text(descriptionOf('Dead-letter queue'))).toContain(
        `Only ${kind} queues: a dead-letter queue is of the endpoint queue's type.`,
      );
      expect(descriptionOf('Dead-letter queue')).toBeVisible();
      deadLetterSelect().openDropdown();
      await waitFor(() => {
        expect(deadLetterSelect().findDropdown().findOptionByValue(queueArn(target))).not.toBeNull();
      });
      expect(deadLetterValues()).toEqual(['', queueArn(target)]);
      deadLetterSelect().selectOptionByValue(queueArn(target));
      submit();
      await waitFor(() => {
        expect(api.subscribe).toHaveBeenCalledOnce();
      });
      expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toEqual({
        topicArn: `${ARN}.fifo`,
        protocol: 'sqs',
        endpoint: queueArn(endpoint),
        deadLetterTargetArn: queueArn(target),
      });
    },
  );

  it.each([
    { kind: 'standard', endpoint: 'inbox', held: ['inbox', 'jobs.fifo'], empty: 'No standard queues in the emulator' },
    { kind: 'FIFO', endpoint: 'jobs.fifo', held: ['inbox', 'jobs.fifo'], empty: 'No FIFO queues in the emulator' },
  ])(
    'a FIFO topic, the one $kind queue as the endpoint → the empty dead-letter list names that kind',
    async ({ endpoint, held, empty }) => {
      queueNames = held;
      await openFifo();
      await choose(queueArn(endpoint));
      deadLetterSelect().openDropdown();
      await waitFor(() => {
        expect(text(deadLetterSelect().findDropdown().getElement())).toContain(empty);
      });
      expect(deadLetterValues()).toEqual(['']);
    },
  );

  it('a FIFO topic, a FIFO dead-letter queue, then a standard endpoint → cleared, the field says why until another is chosen; not sent', async () => {
    await openFifo();
    await chooseDeadLetter(queueArn('ledger.fifo'));
    expect(deadLetterWarning()).toBeUndefined();
    await choose(queueArn('inbox'));
    const why =
      'ledger.fifo was cleared: the endpoint is a standard queue, so its dead-letter queue must be standard too.';
    expect(deadLetterTrigger()).toContain('None');
    expect(text(deadLetterWarning())).toBe(why);
    expect(deadLetterWarning()).toBeVisible();
    // Another endpoint of the same kind: the reason still holds.
    await choose(queueArn('audit'));
    expect(text(deadLetterWarning())).toBe(why);
    await chooseDeadLetter(queueArn('inbox'));
    expect(deadLetterWarning()).toBeUndefined();
    submit();
    await waitFor(() => {
      expect(api.subscribe).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toMatchObject({ deadLetterTargetArn: queueArn('inbox') });
  });

  it('a FIFO topic, the endpoint changed from a standard queue to a FIFO one → the standard choice cleared with why, and the subscription created without it', async () => {
    await openFifo();
    await choose(queueArn('inbox'));
    await chooseDeadLetter(queueArn('audit'));
    await choose(queueArn('jobs.fifo'));
    expect(deadLetterTrigger()).toContain('None');
    expect(text(deadLetterWarning())).toBe(
      'audit was cleared: the endpoint is a FIFO queue, so its dead-letter queue must be FIFO too.',
    );
    submit();
    await waitFor(() => {
      expect(api.subscribe).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toEqual({
      topicArn: `${ARN}.fifo`,
      protocol: 'sqs',
      endpoint: queueArn('jobs.fifo'),
    });
  });

  it('a FIFO topic, a dead-letter queue with an 80-character unbroken name cleared → the warning holds the whole name as a name, and why', async () => {
    const long = `${'q'.repeat(75)}.fifo`;
    expect(long).toHaveLength(80);
    queueNames = ['inbox', long];
    await openFifo();
    await chooseDeadLetter(queueArn(long));
    await choose(queueArn('inbox'));
    // The area's class of `ValueText kind="name"`, the one that lets a name longer than its line break.
    expect(deadLetterWarning()?.querySelector('.aws-area-value-name')?.textContent).toBe(long);
    expect(text(deadLetterWarning())).toBe(
      `${long} was cleared: the endpoint is a standard queue, so its dead-letter queue must be standard too.`,
    );
  });

  it('a FIFO topic, the endpoint back on a queue of the cleared choice\'s kind → the reason goes, the field stays on "None"', async () => {
    await openFifo();
    await chooseDeadLetter(queueArn('ledger.fifo'));
    await choose(queueArn('inbox'));
    expect(deadLetterWarning()).toBeDefined();
    await choose(queueArn('jobs.fifo'));
    expect(deadLetterWarning()).toBeUndefined();
    expect(deadLetterTrigger()).toContain('None');
  });

  it('a FIFO topic, a FIFO dead-letter queue, then a FIFO endpoint → kept, nothing said', async () => {
    await openFifo();
    await chooseDeadLetter(queueArn('ledger.fifo'));
    await choose(queueArn('jobs.fifo'));
    expect(deadLetterTrigger()).toContain('ledger.fifo');
    expect(deadLetterWarning()).toBeUndefined();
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

// ---------------------------------------------------------------------------------------------------------------
// Issue 546, R2 and R4: the other protocols, the missing topic and the result
// ---------------------------------------------------------------------------------------------------------------

const xml = (action: string, result: string) =>
  new Response(`<${action}Response><${action}Result>${result}</${action}Result></${action}Response>`, {
    headers: { 'content-type': 'text/xml' },
  });

const APPLICATION_ARN = 'arn:aws:sns:us-east-1:000000000000:app/GCM/mobile';
const PLATFORM_ENDPOINT_ARN = 'arn:aws:sns:us-east-1:000000000000:endpoint/GCM/mobile/1';
const STREAM_ARN = 'arn:aws:firehose:us-east-1:000000000000:deliverystream/held';
const ROLE_ARN = 'arn:aws:iam::000000000000:role/deliver';

/** A platform application with one endpoint, a delivery stream and a role, held by the emulator. */
function holdDestinations() {
  answers.set('ListPlatformApplications', () =>
    xml(
      'ListPlatformApplications',
      `<PlatformApplications><member><PlatformApplicationArn>${APPLICATION_ARN}</PlatformApplicationArn></member></PlatformApplications>`,
    ),
  );
  answers.set('ListEndpointsByPlatformApplication', () =>
    xml(
      'ListEndpointsByPlatformApplication',
      `<Endpoints><member><EndpointArn>${PLATFORM_ENDPOINT_ARN}</EndpointArn></member></Endpoints>`,
    ),
  );
  answers.set('ListDeliveryStreams', () =>
    Response.json({ DeliveryStreamNames: ['held'], HasMoreDeliveryStreams: false }),
  );
  answers.set('DescribeDeliveryStream', () =>
    Response.json({ DeliveryStreamDescription: { DeliveryStreamName: 'held', DeliveryStreamARN: STREAM_ARN } }),
  );
  answers.set('ListRoles', () =>
    xml(
      'ListRoles',
      `<Roles><member><RoleName>deliver</RoleName><Arn>${ROLE_ARN}</Arn></member></Roles><IsTruncated>false</IsTruncated>`,
    ),
  );
}

type Protocol = api.SubscriptionProtocol;

/** An answer the case gives when it chooses. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((onValue, onError) => {
    resolve = onValue;
    reject = onError;
  });
  return { promise, resolve, reject };
}

function chooseProtocol(protocol: Protocol) {
  protocolTiles().findItemByValue(protocol)?.findNativeInput().click();
}

/** The select of the field `label`. */
function selectOf(label: string) {
  const select = fieldOf(label).findControl()?.findSelect();
  if (select === undefined || select === null) {
    throw new Error(`no select "${label}"`);
  }
  return select;
}

async function chooseIn(label: string, value: string) {
  selectOf(label).openDropdown();
  await waitFor(() => {
    expect(selectOf(label).findDropdown().findOptionByValue(value)).not.toBeNull();
  });
  selectOf(label).selectOptionByValue(value);
}

function addressInput(): HTMLInputElement {
  const input = fieldOf('Endpoint').findControl()?.findInput()?.findNativeInput().getElement();
  expect(input).toHaveAccessibleName('Endpoint');
  return input as HTMLInputElement;
}

function typeAddress(value: string) {
  fireEvent.change(addressInput(), { target: { value } });
}

const typed = (address: string) => () => {
  typeAddress(address);
  return Promise.resolve();
};

interface Added {
  protocol: Exclude<Protocol, 'sqs' | 'lambda'>;
  /** Fills the protocol's fields. */
  fill: () => Promise<void>;
  /** What `Subscribe` is sent besides the topic and the protocol. */
  sends: { endpoint: string; subscriptionRoleArn?: string };
  /** The error of each field after a submit with nothing filled, by the field's label. */
  missing: [label: string, message: string][];
}

const ADDED: Added[] = [
  {
    protocol: 'email',
    fill: typed('dev@example.invalid'),
    sends: { endpoint: 'dev@example.invalid' },
    missing: [['Endpoint', 'Enter an email address.']],
  },
  {
    protocol: 'email-json',
    fill: typed('dev@example.invalid'),
    sends: { endpoint: 'dev@example.invalid' },
    missing: [['Endpoint', 'Enter an email address.']],
  },
  {
    protocol: 'http',
    fill: typed('http://127.0.0.1:1/hook'),
    sends: { endpoint: 'http://127.0.0.1:1/hook' },
    missing: [['Endpoint', 'Enter an HTTP URL.']],
  },
  {
    protocol: 'https',
    fill: typed('https://127.0.0.1:1/hook'),
    sends: { endpoint: 'https://127.0.0.1:1/hook' },
    missing: [['Endpoint', 'Enter an HTTPS URL.']],
  },
  {
    protocol: 'sms',
    fill: typed('+15555550100'),
    sends: { endpoint: '+15555550100' },
    missing: [['Endpoint', 'Enter a phone number.']],
  },
  {
    protocol: 'application',
    fill: async () => {
      await chooseIn('Platform application', APPLICATION_ARN);
      await chooseIn('Platform endpoint', PLATFORM_ENDPOINT_ARN);
    },
    sends: { endpoint: PLATFORM_ENDPOINT_ARN },
    missing: [['Platform application', 'Choose a platform application.']],
  },
  {
    protocol: 'firehose',
    fill: async () => {
      await chooseIn('Delivery stream', STREAM_ARN);
      await chooseIn('Subscription role', ROLE_ARN);
    },
    sends: { endpoint: STREAM_ARN, subscriptionRoleArn: ROLE_ARN },
    missing: [
      ['Delivery stream', 'Choose a delivery stream.'],
      ['Subscription role', 'Choose a subscription role.'],
    ],
  },
];

describe('Create subscription, the topic of the address (issue 546, R4)', () => {
  /** Neither a sentence naming the topic nor a form that could subscribe to it. */
  function expectNoForm() {
    expect(screen.getByRole('heading', { level: 1, name: 'Create subscription' })).toBeInTheDocument();
    expect(pageDescription()).toBeUndefined();
    expect(text(PAGE.findAppLayout()?.findContentRegion()?.getElement())).not.toContain('Choose an endpoint for');
    expect(PAGE.findForm()).toBeNull();
    expect(
      formPlace()
        ?.findAllButtons()
        .map((button) => text(button.getElement())),
    ).not.toContain('Create subscription');
  }

  it('while it is read, after a failed read and when it is not found the page neither names it nor offers a form', async () => {
    let answer: (read: api.TopicRead) => void = () => undefined;
    vi.mocked(api.getTopic)
      .mockRejectedValueOnce(refused('GetTopicAttributes', 'InvalidParameter', 'Invalid parameter: TopicArn'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
    open();
    await statusShown('The topic could not be read');
    expect(vi.mocked(api.getTopic).mock.calls[0]?.[1]).toBe(ARN);
    expectNoForm();
    topicRetry().click();
    await statusShown('Loading topic');
    expectNoForm();
    answer({ found: false });
    await waitFor(() => {
      expect(formPlaceText()).toContain('Topic not found');
    });
    expectNoForm();
  });

  it('found → "Choose an endpoint for orders.", with the queue and its permission as the first choice', async () => {
    open();
    await loaded();
    expect(text(pageDescription())).toBe('Choose an endpoint for orders.');
    expect(pageDescription()).toBeVisible();
    expect(protocolTiles().findItemByValue('sqs')?.findNativeInput().getElement()).toBeChecked();
    expect(text(selectOf('Queue').findTrigger().getElement())).toContain('Choose a queue');
    expect(allowCheckbox().findNativeInput().getElement()).toBeChecked();
  });
});

describe('Create subscription, the protocols (issue 546, R2)', () => {
  const OPTIONS: [Protocol, string, string][] = [
    ['sqs', 'Amazon SQS', 'Notifications arrive in a queue as messages.'],
    ['lambda', 'AWS Lambda', 'A function is invoked with each notification.'],
    ['email', 'Email', 'Subscribe an email address for plain notifications.'],
    ['email-json', 'Email-JSON', 'Subscribe an email address for JSON notifications.'],
    ['http', 'HTTP', 'Subscribe an HTTP URL.'],
    ['https', 'HTTPS', 'Subscribe an HTTPS URL.'],
    ['sms', 'SMS', 'Subscribe a phone number.'],
    ['application', 'Platform application endpoint', 'Subscribe an endpoint of a platform application.'],
    ['firehose', 'Amazon Data Firehose', 'Subscribe a delivery stream with an IAM role.'],
  ];
  const GUIDANCE = 'FIFO topics support Amazon SQS subscriptions only.';

  it('a standard topic → the nine protocols, each described and each to be chosen', async () => {
    open();
    await loaded();
    expect(
      protocolTiles()
        .findItems()
        // A tile's label element holds its description too.
        .map((item) => [
          (item.findNativeInput().getElement() as HTMLInputElement).value,
          text(item.findLabel().getElement()).replace(text(item.findDescription()?.getElement()), ''),
          text(item.findDescription()?.getElement()),
        ]),
    ).toEqual(OPTIONS);
    for (const [protocol] of OPTIONS) {
      expect(protocolTiles().findItemByValue(protocol)?.findNativeInput().getElement()).not.toBeDisabled();
    }
    expect(descriptionOf('Protocol')).toBeUndefined();
    expect(text(PAGE.findForm()?.getElement())).not.toContain(GUIDANCE);
  });

  it('a FIFO topic → Amazon SQS alone can be chosen, and the field says so', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(fifoTopic());
    open(`/aws/sns/topics/topic/${encodeURIComponent(`${ARN}.fifo`)}/subscribe`);
    await loaded();
    expect(text(descriptionOf('Protocol'))).toBe(GUIDANCE);
    expect(descriptionOf('Protocol')).toBeVisible();
    for (const [protocol] of OPTIONS) {
      const input = protocolTiles().findItemByValue(protocol)?.findNativeInput().getElement() as HTMLInputElement;
      expect([protocol, input.disabled]).toEqual([protocol, protocol !== 'sqs']);
    }
  });
});

describe.each(ADDED)('Create subscription with $protocol (issue 546, R2)', ({ protocol, fill, sends, missing }) => {
  it.each([
    ['no dead-letter queue', false],
    ['a dead-letter queue', true],
  ])("%s → Subscribe with this protocol's values alone, and no permission offered or written", async (_, dead) => {
    holdDestinations();
    const router = open();
    await loaded();
    chooseProtocol(protocol);
    expect(PAGE.findCheckbox()).toBeNull();
    await fill();
    if (dead) {
      await chooseIn('Dead-letter queue', queueArn('audit'));
    }
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls.map((call) => call[1])).toEqual([
      { topicArn: ARN, protocol, ...sends, ...(dead ? { deadLetterTargetArn: queueArn('audit') } : {}) },
    ]);
    expect(api.allowDelivery).not.toHaveBeenCalled();
    expect(operations().filter((operation) => /^(Set|Add|Put|Create|Update)/.test(operation))).toEqual([]);
    await waitFor(() => {
      expect(flashType()).toBe('success');
    });
  });

  it('nothing filled → each missing field says so and nothing is sent', async () => {
    open();
    await loaded();
    chooseProtocol(protocol);
    submit();
    for (const [label, message] of missing) {
      expect(text(errorOf(label))).toBe(message);
      expect(errorOf(label)).toBeVisible();
    }
    expect(api.subscribe).not.toHaveBeenCalled();
  });
});

describe('Create subscription, a destination with a part missing (issue 546, R2)', () => {
  it('an application without its endpoint, and a stream without its role → that field alone says so, nothing sent', async () => {
    holdDestinations();
    open();
    await loaded();
    chooseProtocol('application');
    await chooseIn('Platform application', APPLICATION_ARN);
    submit();
    expect(text(errorOf('Platform endpoint'))).toBe('Choose a platform endpoint.');
    expect(errorOf('Platform endpoint')).toBeVisible();
    expect(errorOf('Platform application')).toBeUndefined();
    chooseProtocol('firehose');
    await chooseIn('Delivery stream', STREAM_ARN);
    submit();
    expect(text(errorOf('Subscription role'))).toBe('Choose a subscription role.');
    expect(errorOf('Subscription role')).toBeVisible();
    expect(errorOf('Delivery stream')).toBeUndefined();
    expect(api.subscribe).not.toHaveBeenCalled();
  });

  it('the chosen stream gone when its list is opened again → it is not sent; after "Retry" the stream chosen in its place is', async () => {
    holdDestinations();
    const router = open();
    await loaded();
    chooseProtocol('firehose');
    await chooseIn('Delivery stream', STREAM_ARN);
    await chooseIn('Subscription role', ROLE_ARN);
    await chooseIn('Dead-letter queue', queueArn('audit'));

    // The list still names the stream, and its description finds it gone.
    const gone = 'Firehose held under account 000000000000 not found.';
    answers.set('DescribeDeliveryStream', () =>
      Response.json({ __type: 'ResourceNotFoundException', message: gone }, { status: 400 }),
    );
    const refusalShown = () =>
      waitFor(() => {
        expect(text(selectOf('Delivery stream').findStatusIndicator()?.getElement())).toContain(
          `ResourceNotFoundException: ${gone}`,
        );
      });
    selectOf('Delivery stream').openDropdown();
    await refusalShown();
    selectOf('Delivery stream').closeDropdown();
    submit();
    expect(text(errorOf('Delivery stream'))).toBe('Choose a delivery stream.');
    expect(errorOf('Subscription role')).toBeUndefined();
    expect(text(selectOf('Subscription role').findTrigger().getElement())).toContain('deliver');
    expect(api.subscribe).not.toHaveBeenCalled();

    selectOf('Delivery stream').openDropdown();
    await refusalShown();
    const next = STREAM_ARN.replace(/held$/, 'next');
    answers.set('ListDeliveryStreams', () =>
      Response.json({ DeliveryStreamNames: ['next'], HasMoreDeliveryStreams: false }),
    );
    answers.set('DescribeDeliveryStream', () =>
      Response.json({ DeliveryStreamDescription: { DeliveryStreamName: 'next', DeliveryStreamARN: next } }),
    );
    selectOf('Delivery stream').findErrorRecoveryButton()?.click();
    await waitFor(() => {
      expect(selectOf('Delivery stream').findDropdown().findOptionByValue(next)).not.toBeNull();
    });
    expect(selectOf('Delivery stream').findDropdown().findOptionByValue(STREAM_ARN)).toBeNull();
    selectOf('Delivery stream').selectOptionByValue(next);
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls.map((call) => call[1])).toEqual([
      {
        topicArn: ARN,
        protocol: 'firehose',
        endpoint: next,
        subscriptionRoleArn: ROLE_ARN,
        deadLetterTargetArn: queueArn('audit'),
      },
    ]);
  });

  it.each([
    ['cannot be read for now', 'EmulatorUnavailable', 'no emulator', 'The emulator did not answer'],
    [
      'is denied',
      'AccessDeniedException',
      'not for you',
      'Access denied. DescribeDeliveryStream was refused: not for you',
    ],
  ])(
    'the chosen stream %s when its list is opened again → kept and not sent; after "Retry" it is sent as it was chosen',
    async (_name, code, message, shownFailure) => {
      holdDestinations();
      const described = answers.get('DescribeDeliveryStream');
      if (described === undefined) {
        throw new Error('no description held');
      }
      const router = open();
      await loaded();
      chooseProtocol('firehose');
      await chooseIn('Delivery stream', STREAM_ARN);
      await chooseIn('Subscription role', ROLE_ARN);
      await chooseIn('Dead-letter queue', queueArn('audit'));
      const triggers = () =>
        ['Delivery stream', 'Subscription role', 'Dead-letter queue'].map((label) =>
          text(selectOf(label).findTrigger().getElement()),
        );
      const before = triggers();

      answers.set('DescribeDeliveryStream', () => Response.json({ __type: code, message }, { status: 400 }));
      const refusalShown = () =>
        waitFor(() => {
          expect(text(selectOf('Delivery stream').findStatusIndicator()?.getElement())).toContain(shownFailure);
        });
      selectOf('Delivery stream').openDropdown();
      await refusalShown();
      selectOf('Delivery stream').closeDropdown();
      submit();
      expect(text(errorOf('Delivery stream'))).toBe(
        'This delivery stream could not be read again. Open the list to read it again, or choose another one.',
      );
      expect(errorOf('Subscription role')).toBeUndefined();
      expect(selectOf('Delivery stream').findTrigger().getElement()).toHaveFocus();
      expect(triggers()).toEqual(before);
      expect(api.subscribe).not.toHaveBeenCalled();

      selectOf('Delivery stream').openDropdown();
      await refusalShown();
      answers.set('DescribeDeliveryStream', described);
      selectOf('Delivery stream').findErrorRecoveryButton()?.click();
      await waitFor(() => {
        expect(selectOf('Delivery stream').findDropdown().findOptionByValue(STREAM_ARN)).not.toBeNull();
      });
      selectOf('Delivery stream').closeDropdown();
      expect(errorOf('Delivery stream')).toBeUndefined();
      expect(triggers()).toEqual(before);
      submit();
      await onTopicPage(router);
      expect(vi.mocked(api.subscribe).mock.calls.map((call) => call[1])).toEqual([
        {
          topicArn: ARN,
          protocol: 'firehose',
          endpoint: STREAM_ARN,
          subscriptionRoleArn: ROLE_ARN,
          deadLetterTargetArn: queueArn('audit'),
        },
      ]);
    },
  );
});

describe('Create subscription, a chosen stream read again (issue 546, critique r10)', () => {
  const UNVERIFIED =
    'This delivery stream could not be read again. Open the list to read it again, or choose another one.';
  const streamField = () => fieldOf('Delivery stream');
  const triggerOf = (label: string) => text(selectOf(label).findTrigger().getElement());
  const streamStatus = () => text(selectOf('Delivery stream').findStatusIndicator()?.getElement());

  /** The form with a stream, its role and a dead-letter queue chosen. */
  async function filled() {
    holdDestinations();
    const router = open();
    await loaded();
    chooseProtocol('firehose');
    await chooseIn('Delivery stream', STREAM_ARN);
    await chooseIn('Subscription role', ROLE_ARN);
    await chooseIn('Dead-letter queue', queueArn('audit'));
    expect(streamField().findWarning()).toBeNull();
    return router;
  }

  function expectDraftKept() {
    expect(triggerOf('Subscription role')).toContain('deliver');
    expect(triggerOf('Dead-letter queue')).toContain('audit');
  }

  it('no page of the whole list names it → not sent, the role and the dead-letter queue kept; another one is sent', async () => {
    const router = await filled();
    const arnOf = (name: string) => STREAM_ARN.replace(/held$/, name);
    answers.set('ListDeliveryStreams', ({ ExclusiveStartDeliveryStreamName: start }) =>
      start === undefined
        ? Response.json({ DeliveryStreamNames: ['first'], HasMoreDeliveryStreams: true })
        : Response.json({ DeliveryStreamNames: ['last'], HasMoreDeliveryStreams: false }),
    );
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) => {
      const name = String(DeliveryStreamName);
      return Response.json({ DeliveryStreamDescription: { DeliveryStreamName: name, DeliveryStreamARN: arnOf(name) } });
    });
    const optionShown = (name: string) =>
      waitFor(() => {
        expect(selectOf('Delivery stream').findDropdown().findOptionByValue(arnOf(name))).not.toBeNull();
      });
    selectOf('Delivery stream').openDropdown();
    await optionShown('first');
    expect(triggerOf('Delivery stream')).toContain('held');
    selectOf('Delivery stream').findDropdownFooter()?.findButton()?.click();
    await optionShown('last');
    selectOf('Delivery stream').closeDropdown();
    // The closed list is retired before it is opened again.
    await waitFor(() => {
      expect(selectOf('Delivery stream').findDropdown().findOptionByValue(arnOf('first'))).toBeNull();
    });
    expect(triggerOf('Delivery stream')).toContain('Choose a delivery stream');
    submit();
    expect(text(errorOf('Delivery stream'))).toBe('Choose a delivery stream.');
    expect(errorOf('Subscription role')).toBeUndefined();
    expectDraftKept();
    expect(api.subscribe).not.toHaveBeenCalled();

    await chooseIn('Delivery stream', arnOf('first'));
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls.map((call) => call[1])).toEqual([
      {
        topicArn: ARN,
        protocol: 'firehose',
        endpoint: arnOf('first'),
        subscriptionRoleArn: ROLE_ARN,
        deadLetterTargetArn: queueArn('audit'),
      },
    ]);
  });

  it('unread for now → the field warns before any submit, the error takes its place, and a good read clears both', async () => {
    await filled();
    const described = answers.get('DescribeDeliveryStream');
    answers.set('DescribeDeliveryStream', () =>
      Response.json({ __type: 'InvalidArgumentException', message: 'not now' }, { status: 400 }),
    );
    selectOf('Delivery stream').openDropdown();
    await waitFor(() => {
      expect(streamStatus()).toContain('InvalidArgumentException: not now');
    });
    selectOf('Delivery stream').closeDropdown();
    expect(text(streamField().findWarning()?.getElement())).toBe(UNVERIFIED);
    expect(streamField().findWarning()?.getElement()).toBeVisible();
    expect(errorOf('Delivery stream')).toBeUndefined();
    expect(triggerOf('Delivery stream')).toContain('held');

    submit();
    expect(text(errorOf('Delivery stream'))).toBe(UNVERIFIED);
    expect(streamField().findWarning()).toBeNull();
    expect(api.subscribe).not.toHaveBeenCalled();

    if (described !== undefined) {
      answers.set('DescribeDeliveryStream', described);
    }
    selectOf('Delivery stream').openDropdown();
    await waitFor(() => {
      expect(selectOf('Delivery stream').findDropdown().findOptionByValue(STREAM_ARN)).not.toBeNull();
    });
    selectOf('Delivery stream').closeDropdown();
    expect(streamField().findWarning()).toBeNull();
    expect(errorOf('Delivery stream')).toBeUndefined();
    expectDraftKept();
  });

  it('an empty page that says more follow → not sent, everything kept; after "Retry" it is sent as it was chosen', async () => {
    const router = await filled();
    const listed = answers.get('ListDeliveryStreams');
    answers.set('ListDeliveryStreams', () => Response.json({ DeliveryStreamNames: [], HasMoreDeliveryStreams: true }));
    const refusalShown = () =>
      waitFor(() => {
        expect(streamStatus()).toContain("the emulator's list was incomplete.");
      });
    selectOf('Delivery stream').openDropdown();
    await refusalShown();
    selectOf('Delivery stream').closeDropdown();
    submit();
    expect(text(errorOf('Delivery stream'))).toBe(UNVERIFIED);
    expect(triggerOf('Delivery stream')).toContain('held');
    expectDraftKept();
    expect(api.subscribe).not.toHaveBeenCalled();

    selectOf('Delivery stream').openDropdown();
    await refusalShown();
    if (listed !== undefined) {
      answers.set('ListDeliveryStreams', listed);
    }
    selectOf('Delivery stream').findErrorRecoveryButton()?.click();
    await waitFor(() => {
      expect(selectOf('Delivery stream').findDropdown().findOptionByValue(STREAM_ARN)).not.toBeNull();
    });
    selectOf('Delivery stream').closeDropdown();
    expect(errorOf('Delivery stream')).toBeUndefined();
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls.map((call) => call[1])).toEqual([
      {
        topicArn: ARN,
        protocol: 'firehose',
        endpoint: STREAM_ARN,
        subscriptionRoleArn: ROLE_ARN,
        deadLetterTargetArn: queueArn('audit'),
      },
    ]);
  });

  it.each(['ListDeliveryStreams', 'DescribeDeliveryStream'])(
    '%s answers 501 → the field names it, before and after a submit, and asks for nothing that cannot be done',
    async (operation) => {
      await filled();
      answers.set(operation, () => Response.json({ __type: 'NotImplemented', message: '' }, { status: 501 }));
      selectOf('Delivery stream').openDropdown();
      await waitFor(() => {
        expect(text(streamField().findControl()?.getElement())).toContain(
          `Not implemented by the emulator. The emulator answered 501 Not Implemented for ${operation}.`,
        );
      });
      expect(streamField().findControl()?.getElement()).toBeVisible();
      expect(selectOf('Delivery stream').isDisabled()).toBe(true);
      expect(triggerOf('Delivery stream')).toContain('held');
      expect(streamField().findWarning()).toBeNull();
      submit();
      expect(text(errorOf('Delivery stream'))).toBe(`Not implemented by the emulator: ${operation}.`);
      expect(text(PAGE.findForm()?.getElement())).not.toMatch(/Open the list|choose another one/);
      expectDraftKept();
      expect(api.subscribe).not.toHaveBeenCalled();
    },
  );

  it('ListDeliveryStreams answers 501 before a stream is chosen → the submit names it too', async () => {
    holdDestinations();
    answers.set('ListDeliveryStreams', () => Response.json({ __type: 'NotImplemented', message: '' }, { status: 501 }));
    open();
    await loaded();
    chooseProtocol('firehose');
    selectOf('Delivery stream').openDropdown();
    await waitFor(() => {
      expect(text(streamField().findControl()?.getElement())).toContain('501 Not Implemented for ListDeliveryStreams');
    });
    submit();
    expect(text(errorOf('Delivery stream'))).toBe('Not implemented by the emulator: ListDeliveryStreams.');
    expect(text(errorOf('Subscription role'))).toBe('Choose a subscription role.');
    expect(api.subscribe).not.toHaveBeenCalled();
  });
});

describe('Create subscription, the ARN of a choice made (issue 546, critique P3 8)', () => {
  /** What stands below the select of the field `label`; `undefined` when nothing does. */
  function belowSelect(label: string) {
    return fieldOf(label).findConstraint()?.getElement().textContent;
  }

  it('an application, its endpoint and a role → each whole below its closed field once chosen, none before', async () => {
    holdDestinations();
    open();
    await loaded();
    chooseProtocol('application');
    expect(belowSelect('Platform application')).toBeUndefined();
    await chooseIn('Platform application', APPLICATION_ARN);
    expect(belowSelect('Platform application')).toBe(APPLICATION_ARN);
    expect(belowSelect('Platform endpoint')).toBeUndefined();
    await chooseIn('Platform endpoint', PLATFORM_ENDPOINT_ARN);
    expect(belowSelect('Platform endpoint')).toBe(PLATFORM_ENDPOINT_ARN);
    chooseProtocol('firehose');
    expect(belowSelect('Subscription role')).toBeUndefined();
    await chooseIn('Subscription role', ROLE_ARN);
    expect(belowSelect('Subscription role')).toBe(ROLE_ARN);
    expect(selectOf('Subscription role').findDropdown().findOpenDropdown()).toBeNull();
  });
});

describe('Create subscription, changes and Cancel (issue 546, R2)', () => {
  it('a stream, its role and a permission choice left for an address → only the address is sent, the dead-letter queue kept', async () => {
    holdDestinations();
    const router = open();
    await loaded();
    await choose(queueArn('inbox'));
    chooseProtocol('firehose');
    await chooseIn('Delivery stream', STREAM_ARN);
    await chooseIn('Subscription role', ROLE_ARN);
    await chooseIn('Dead-letter queue', queueArn('audit'));
    chooseProtocol('https');
    expect(addressInput()).toHaveValue('');
    typeAddress('https://127.0.0.1:1/hook');
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      protocol: 'https',
      endpoint: 'https://127.0.0.1:1/hook',
      deadLetterTargetArn: queueArn('audit'),
    });
    expect(api.allowDelivery).not.toHaveBeenCalled();
  });

  it('an email address is kept between the two email protocols and dropped by any other', async () => {
    open();
    await loaded();
    chooseProtocol('email');
    typeAddress('dev@example.invalid');
    chooseProtocol('email-json');
    expect(addressInput()).toHaveValue('dev@example.invalid');
    chooseProtocol('sms');
    expect(addressInput()).toHaveValue('');
    chooseProtocol('email');
    expect(addressInput()).toHaveValue('');
  });

  it('a protocol chosen and chosen back → "Cancel" leaves at once', async () => {
    const router = open();
    await loaded();
    chooseProtocol('email');
    typeAddress('dev@example.invalid');
    chooseProtocol('sqs');
    cancel();
    await onTopicPage(router);
    expect(discardDialog()).toBeUndefined();
  });

  it('an address typed → "Cancel" asks; "Keep editing" keeps it, "Discard" leaves and nothing is written', async () => {
    const router = open();
    await loaded();
    chooseProtocol('sms');
    typeAddress('+15555550100');
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => {
      expect(discardDialog()).toBeUndefined();
    });
    expect(addressInput()).toHaveValue('+15555550100');
    expect(protocolTiles().findItemByValue('sms')?.findNativeInput().getElement()).toBeChecked();
    cancel();
    await answerDiscard('Discard');
    await onTopicPage(router);
    expect(api.subscribe).not.toHaveBeenCalled();
    expect(api.allowDelivery).not.toHaveBeenCalled();
  });
});

describe('Create subscription, what comes after Subscribe (issue 546, R2)', () => {
  const EMAIL = 'dev@example.invalid';
  const PHONE = '+15555550100';

  /** `Subscribe` answered an ARN for `address`; the topic page's reads of the counts and of the list wait for the case. */
  async function subscribed(protocol: 'email' | 'sms', address: string) {
    tab.real = true;
    const router = open();
    await loaded();
    chooseProtocol(protocol);
    typeAddress(address);
    const counts = deferred<api.TopicRead>();
    const list = deferred<() => Response>();
    vi.mocked(api.getTopic).mockClear();
    vi.mocked(api.getTopic).mockReturnValue(counts.promise);
    answers.set('ListSubscriptionsByTopic', () => list.promise.then((response) => response()));
    submit();
    await onTopicPage(router);
    const stillSubscribed = async () => {
      await waitFor(() => {
        expect(flashText()).toContain(`Subscribed ${address} to orders.`);
      });
      expect(flashType()).toBe('success');
    };
    await stillSubscribed();
    return {
      stillSubscribed,
      failCounts: () => counts.reject(refused('GetTopicAttributes', 'InternalError', 'counts went wrong')),
      counts: (confirmed: number, pending: number) =>
        counts.resolve({
          found: true,
          topic: { arn: ARN, fifo: false, contentBasedDeduplication: false, confirmed, pending },
        }),
      list: list.resolve,
    };
  }

  /** Both reads were asked for this topic. */
  function expectReadForTopic() {
    expect(vi.mocked(api.getTopic).mock.calls.every((call) => call[1] === ARN)).toBe(true);
    const lists = sent.filter(({ operation }) => operation === 'ListSubscriptionsByTopic');
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.every(({ body }) => body['TopicArn'] === ARN)).toBe(true);
  }

  const row = (protocol: string, address: string, arn: string) => () =>
    xml(
      'ListSubscriptionsByTopic',
      `<Subscriptions><member><SubscriptionArn>${arn}</SubscriptionArn><Protocol>${protocol}</Protocol><Endpoint>${address}</Endpoint></member></Subscriptions>`,
    );

  /** "Subscriptions" of the topic's details. */
  const shownCounts = () =>
    text(
      PAGE.findKeyValuePairs()
        ?.findItems()
        .find((item) => text(item.findLabel()?.getElement()) === 'Subscriptions')
        ?.findValue()
        ?.getElement(),
    );

  const cells = () => {
    const table = PAGE.findTable();
    return (table?.findRows() ?? []).map((each) =>
      each
        .findAll('td, th')
        .map((cell) => text(cell.getElement()))
        .filter((cell) => cell !== ''),
    );
  };

  it('the counts, then the list → "Pending confirmation" as the list says, whatever ARN Subscribe gave', async () => {
    const reads = await subscribed('email', EMAIL);
    reads.counts(0, 1);
    await waitFor(() => {
      expect(shownCounts()).toBe('0 confirmed, 1 pending');
    });
    await reads.stillSubscribed();
    expect(cells()).toEqual([]);
    reads.list(row('email', EMAIL, 'PendingConfirmation'));
    await waitFor(() => {
      expect(cells()[0]?.slice(-4)).toEqual(['email', EMAIL, 'Pending confirmation', '-']);
    });
    await reads.stillSubscribed();
    expectReadForTopic();
  });

  it('the list ready before the counts → "Confirmed" from the list once both are shown, its delivery not checked', async () => {
    const reads = await subscribed('sms', PHONE);
    reads.list(row('sms', PHONE, `${ARN}:sub-1`));
    await reads.stillSubscribed();
    reads.counts(1, 0);
    await waitFor(() => {
      expect(cells()[0]?.slice(-4)).toEqual(['sms', PHONE, 'Confirmed', '-']);
    });
    expect(shownCounts()).toBe('1 confirmed, 0 pending');
    await reads.stillSubscribed();
    expectReadForTopic();
    expect(operations().filter((operation) => /^Get/.test(operation))).toEqual([]);
  });

  it('the counts fail to be read again → the result stays', async () => {
    const reads = await subscribed('sms', PHONE);
    reads.failCounts();
    await waitFor(() => {
      expect(text(PAGE.findContentLayout()?.findContent()?.getElement())).toContain('counts went wrong');
    });
    await reads.stillSubscribed();
  });

  it('the list fails to be read again → the result stays', async () => {
    const reads = await subscribed('sms', PHONE);
    reads.counts(1, 0);
    reads.list(
      () =>
        new Response(
          '<ErrorResponse><Error><Code>InternalError</Code><Message>list went wrong</Message></Error></ErrorResponse>',
          { status: 400, headers: { 'content-type': 'text/xml' } },
        ),
    );
    await waitFor(() => {
      expect(text(PAGE.findTable()?.findEmptySlot()?.getElement())).toContain('list went wrong');
    });
    await reads.stillSubscribed();
  });

  it('a refused address → the code and message as text, the address kept to correct and sent again', async () => {
    const message = 'Invalid parameter: Email address <b>noat</b>';
    vi.mocked(api.subscribe).mockRejectedValueOnce(refused('Subscribe', 'InvalidParameter', message));
    const router = open();
    await loaded();
    chooseProtocol('email');
    typeAddress('noat');
    submit();
    await waitFor(() => {
      expect(text(formAlert()?.getElement())).toContain(`InvalidParameter: ${message}`);
    });
    expect(formAlert()?.findContent().find('b')).toBeNull();
    expect(router.state.location.pathname).toBe(SUBSCRIBE_PATH);
    expect(addressInput()).toHaveValue('noat');
    typeAddress(EMAIL);
    submit();
    await onTopicPage(router);
    expect(vi.mocked(api.subscribe).mock.calls.map((call) => call[1].endpoint)).toEqual(['noat', EMAIL]);
  });

  it('while an address is being subscribed a second submit sends nothing', async () => {
    let answer: (arn: string) => void = () => undefined;
    vi.mocked(api.subscribe).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const router = open();
    await loaded();
    chooseProtocol('http');
    typeAddress('http://127.0.0.1:1/hook');
    submit();
    await subscribingShown();
    fireEvent.submit(addressInput().form as HTMLFormElement);
    expect(api.subscribe).toHaveBeenCalledTimes(1);
    answer(`${ARN}:sub-1`);
    await onTopicPage(router);
  });

  it('Subscribe answered 501 → the action stays, unavailable, described by the operation and the reason', async () => {
    vi.mocked(api.subscribe).mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'Subscribe' }));
    open();
    await loaded();
    chooseProtocol('email');
    typeAddress(EMAIL);
    submit();
    await waitFor(() => {
      expect(text(formAlert()?.getElement())).toContain('Not implemented by the emulator');
    });
    const button = submitButton().getElement();
    expect(text(button)).toBe('Create subscription');
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('The emulator answered 501 Not Implemented for Subscribe.');
    fireEvent.submit(addressInput().form as HTMLFormElement);
    expect(api.subscribe).toHaveBeenCalledTimes(1);
    expect(addressInput()).toHaveValue(EMAIL);
  });
});
