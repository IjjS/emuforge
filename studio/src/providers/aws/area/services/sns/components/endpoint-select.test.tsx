import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../../components/emulator-line';
import type { SubscriptionProtocol } from '../api';
import type { EndpointChoice } from '../endpoint-choices';
import { EndpointSelect } from './endpoint-select';

// S4's endpoint field (issue 681, T3) over the area's own queue and function sources. The test plays the engine behind
// the page's `fetch`: SQS in its JSON protocol and Lambda's `ListFunctions`, as the emulator answers them, and for the
// other protocols (issue 546, R2) SNS's and IAM's Query protocol and Firehose's JSON.

const ENGINE = 'http://127.0.0.1:8314';
const CONNECTION: AreaConnection = {
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9314, endpoint: 'https://127.0.0.1:9314' } },
  engineOrigin: ENGINE,
};

const queueArn = (name: string) => `arn:aws:sqs:us-east-1:000000000000:${name}`;
const queueUrl = (name: string) => `https://127.0.0.1:9314/000000000000/${name}`;
const functionArn = (name: string) => `arn:aws:lambda:us-east-1:000000000000:function:${name}`;

interface Sent {
  operation: string;
  body: Record<string, unknown>;
}

let sent: Sent[];
let queues: string[];
let functions: { name: string; runtime?: string; description?: string }[];
let refuseQueues: boolean;

type Reply = Response | Promise<Response>;
/** The answers of the operations of issue 546's lists, by operation: SNS and IAM get their form, Firehose its JSON. */
let answers: Map<string, (request: Record<string, unknown>) => Reply>;

function xml(action: string, result: string, status = 200): Response {
  return new Response(
    status === 200 ? `<${action}Response><${action}Result>${result}</${action}Result></${action}Response>` : result,
    { status, headers: { 'content-type': 'text/xml' } },
  );
}

async function engine(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(String(input), init);
  const url = new URL(request.url);
  if (url.pathname === '/__emuforge/session') {
    return Response.json({ token: 'token-681-s4' });
  }
  if (/^\/2015-03-31\/functions\/?$/.test(url.pathname)) {
    sent.push({ operation: 'ListFunctions', body: Object.fromEntries(url.searchParams) });
    return Response.json({
      Functions: functions.map(({ name, runtime, description }) => ({
        FunctionName: name,
        FunctionArn: functionArn(name),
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
    if (refuseQueues) {
      return Response.json({ __type: 'InternalError', message: 'went wrong' }, { status: 500 });
    }
    const prefix = typeof body['QueueNamePrefix'] === 'string' ? body['QueueNamePrefix'] : '';
    return Response.json({ QueueUrls: queues.filter((name) => name.startsWith(prefix)).map(queueUrl) });
  }
  if (operation === 'GetQueueAttributes') {
    const name = String(body['QueueUrl']).split('/').at(-1) ?? '';
    return Response.json({ Attributes: { QueueArn: queueArn(name) } });
  }
  return Response.json({ __type: 'UnknownOperation', message: operation }, { status: 400 });
}

let chosen: EndpointChoice | undefined;

function Field({ protocol, fifo }: { protocol: SubscriptionProtocol; fifo: boolean | undefined }) {
  const [value, setValue] = useState<EndpointChoice>();
  return (
    <EndpointSelect
      engineOrigin={ENGINE}
      connection={CONNECTION}
      protocol={protocol}
      topicFifo={fifo}
      value={value}
      onChange={(choice) => {
        chosen = choice;
        setValue(choice);
      }}
    />
  );
}

let client: QueryClient;

let router: ReturnType<typeof createMemoryRouter>;

function tree(protocol: SubscriptionProtocol, fifo: boolean | undefined) {
  router = createMemoryRouter([{ path: '*', element: <Field protocol={protocol} fifo={fifo} /> }]);
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function select() {
  const found = PAGE.findSelect();
  if (found === null) {
    throw new Error('no select');
  }
  return found;
}

function shown(): string[] {
  return (select().findDropdown().findOptions() ?? []).map((option) => text(option.findLabel().getElement()));
}

function descriptions(): string[] {
  return (select().findDropdown().findOptions() ?? []).map((option) => text(option.findDescription()?.getElement()));
}

/** The field `label`. */
function fieldOf(label: string) {
  const field = PAGE.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label);
  if (field === undefined) {
    throw new Error(`no field "${label}"`);
  }
  return field;
}

/** Presses "Retry" of the open list `field`. */
function retry(field: ReturnType<typeof select>) {
  const button = field.findErrorRecoveryButton();
  expect(text(button?.getElement())).toBe('Retry');
  button?.click();
}

/** Presses "Load more" at the end of the open list `field`. */
function loadMore(field: ReturnType<typeof select>) {
  const button = field.findDropdownFooter()?.findButton();
  expect(text(button?.getElement())).toBe('Load more');
  button?.click();
}

/** Opens the list and waits for the first read to show. */
async function openList(expected: number) {
  select().openDropdown();
  await waitFor(() => {
    expect(shown()).toHaveLength(expected);
  });
}

const operations = () => sent.map(({ operation }) => operation);

beforeEach(() => {
  sent = [];
  queues = [];
  functions = [];
  refuseQueues = false;
  answers = new Map();
  chosen = undefined;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal('fetch', engine);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the queues', () => {
  beforeEach(() => {
    queues = ['inbox', 'orders.fifo', 'audit'];
  });

  it('a standard topic → only the standard queues, described with their kind and ARN; the field says why', async () => {
    render(tree('sqs', false));
    const description = fieldOf('Queue').findDescription()?.getElement();
    expect(text(description)).toBe('Only standard queues: a standard topic does not deliver to a FIFO queue.');
    expect(description).toBeVisible();
    await openList(2);
    expect(shown()).toEqual(['inbox', 'audit']);
    expect(descriptions()).toEqual([`Standard · ${queueArn('inbox')}`, `Standard · ${queueArn('audit')}`]);
  });

  it('a FIFO topic → queues of both kinds and no such description', async () => {
    render(tree('sqs', true));
    expect(fieldOf('Queue').findDescription()).toBeNull();
    expect(screen.queryByText(/does not deliver to a FIFO queue/)).toBeNull();
    await openList(3);
    expect(shown()).toEqual(['inbox', 'orders.fifo', 'audit']);
    expect(descriptions()[1]).toBe(`FIFO · ${queueArn('orders.fifo')}`);
  });

  it('a queue chosen → the choice holds its ARN and the URL the list gave it', async () => {
    render(tree('sqs', false));
    await openList(2);
    select().selectOptionByValue(queueArn('inbox'));
    expect(chosen).toMatchObject({ protocol: 'sqs', arn: queueArn('inbox'), name: 'inbox', url: queueUrl('inbox') });
    expect(text(select().findTrigger().getElement())).toContain('inbox');
  });

  it("(order) the topic's type not yet read → nothing is read; once it answers FIFO → the lists are the FIFO topic's", async () => {
    const { rerender } = render(tree('sqs', undefined));
    select().openDropdown();
    await waitFor(() => {
      expect(text(select().findDropdown().getElement())).toContain('Loading queues');
    });
    expect(operations()).toEqual([]);

    rerender(tree('sqs', true));
    await waitFor(() => {
      expect(shown()).toEqual(['inbox', 'orders.fifo', 'audit']);
    });
    // A standard topic's list would have left the FIFO queue out without a read; the FIFO one reads all three.
    expect(operations().filter((operation) => operation === 'GetQueueAttributes')).toHaveLength(3);
  });

  it('none of the topic\'s kind → "No standard queues in the emulator"', async () => {
    queues = ['orders.fifo'];
    render(tree('sqs', false));
    select().openDropdown();
    await waitFor(() => {
      expect(text(select().findDropdown().getElement())).toContain('No standard queues in the emulator');
    });
  });

  it('none → "Create queue" stays under the field and opens SQS\'s create form in a new tab', async () => {
    queues = [];
    render(tree('sqs', false));
    select().openDropdown();
    await waitFor(() => {
      expect(text(select().findDropdown().getElement())).toContain('No standard queues in the emulator');
    });
    const link = screen.getByRole('link', { name: /^Create queue/ });
    expect(link).toHaveAttribute('href', '/aws/sqs/queues/create');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByLabelText('Opens in a new tab')).toBeTruthy();
    expect(screen.getByText(/Not in the list\?/)).toBeTruthy();
    fireEvent.click(link);
    expect(router.state.location.pathname).toBe('/');
  });

  it('text typed → the choices start again with that prefix', async () => {
    render(tree('sqs', false));
    await openList(2);
    const input = select().findFilteringInput();
    fireEvent.change(input?.findNativeInput().getElement() as HTMLElement, { target: { value: 'au' } });
    await waitFor(() => {
      expect(shown()).toEqual(['audit']);
    });
    expect(sent.some(({ body }) => body['QueueNamePrefix'] === 'au')).toBe(true);
  });

  it('a failed read → "The queues could not be loaded" with "Retry", which reads again', async () => {
    refuseQueues = true;
    render(tree('sqs', false));
    select().openDropdown();
    await waitFor(() => {
      expect(text(select().findDropdown().getElement())).toContain('The queues could not be loaded');
    });
    expect(text(select().findDropdown().getElement())).toContain('InternalError');
    refuseQueues = false;
    retry(select());
    await waitFor(() => {
      expect(shown()).toEqual(['inbox', 'audit']);
    });
  });
});

describe('the functions', () => {
  beforeEach(() => {
    functions = [{ name: 'worker', runtime: 'nodejs22.x', description: 'Handles orders' }, { name: 'bare' }];
  });

  it('each function by its unqualified ARN, its name and "{runtime} · {description}"', async () => {
    render(tree('lambda', false));
    await openList(2);
    expect(shown()).toEqual(['worker', 'bare']);
    expect(descriptions()[0]).toBe('nodejs22.x · Handles orders');
    select().selectOptionByValue(functionArn('worker'));
    expect(chosen).toMatchObject({ protocol: 'lambda', arn: functionArn('worker'), name: 'worker' });
  });

  it('none → "No functions in the emulator", and "Create function" opens Lambda\'s create form in a new tab', async () => {
    render(tree('lambda', false));
    functions = [];
    select().openDropdown();
    await waitFor(() => {
      expect(text(select().findDropdown().getElement())).toContain('No functions in the emulator');
    });
    const link = screen.getByRole('link', { name: /^Create function/ });
    expect(link).toHaveAttribute('href', '/aws/lambda/functions/create');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByLabelText('Opens in a new tab')).toBeTruthy();
    expect(screen.getByText(/Not in the list\?/)).toBeTruthy();
    fireEvent.click(link);
    expect(router.state.location.pathname).toBe('/');
  });

  it('none → "No functions in the emulator"', async () => {
    functions = [];
    render(tree('lambda', false));
    select().openDropdown();
    await waitFor(() => {
      expect(text(select().findDropdown().getElement())).toContain('No functions in the emulator');
    });
  });

  it('read again on each opening: a function made meanwhile is offered', async () => {
    render(tree('lambda', false));
    await openList(2);
    select().closeDropdown();
    functions = [...functions, { name: 'late' }];
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toContain('late');
    });
    expect(operations().filter((operation) => operation === 'ListFunctions')).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 546, R2: the endpoints of the other protocols
// ---------------------------------------------------------------------------------------------------------------

const applicationArn = (name: string) => `arn:aws:sns:us-east-1:000000000000:app/GCM/${name}`;
const platformEndpointArn = (application: string, id: string) =>
  `arn:aws:sns:us-east-1:000000000000:endpoint/GCM/${application}/${id}`;
const streamArn = (name: string) => `arn:aws:firehose:us-east-1:000000000000:deliverystream/${name}`;
const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;

const token = (next: string | undefined) => (next === undefined ? '' : `<NextToken>${next}</NextToken>`);
const enabledOf = (enabled: string | undefined) =>
  enabled === undefined ? '' : `<Attributes><entry><key>Enabled</key><value>${enabled}</value></entry></Attributes>`;

function applicationsPage(items: { name: string; enabled?: string }[], next?: string): Response {
  const members = items.map(
    ({ name, enabled }) =>
      `<member><PlatformApplicationArn>${applicationArn(name)}</PlatformApplicationArn>${enabledOf(enabled)}</member>`,
  );
  return xml(
    'ListPlatformApplications',
    `<PlatformApplications>${members.join('')}</PlatformApplications>${token(next)}`,
  );
}

function endpointsPage(items: { arn: string; enabled?: string }[], next?: string): Response {
  const members = items.map(
    ({ arn, enabled }) => `<member><EndpointArn>${arn}</EndpointArn>${enabledOf(enabled)}</member>`,
  );
  return xml('ListEndpointsByPlatformApplication', `<Endpoints>${members.join('')}</Endpoints>${token(next)}`);
}

function rolesPage(roles: { name: string; description?: string; trusts: string }[], marker?: string): Response {
  const members = roles.map(({ name, description, trusts }) => {
    const policy = encodeURIComponent(
      JSON.stringify({
        Statement: [{ Effect: 'Allow', Principal: { Service: trusts }, Action: 'sts:AssumeRole' }],
      }),
    );
    return `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn><Path>/</Path>${
      description === undefined ? '' : `<Description>${description}</Description>`
    }<AssumeRolePolicyDocument>${policy}</AssumeRolePolicyDocument></member>`;
  });
  return xml(
    'ListRoles',
    `<Roles>${members.join('')}</Roles><IsTruncated>${String(marker !== undefined)}</IsTruncated>${
      marker === undefined ? '' : `<Marker>${marker}</Marker>`
    }`,
  );
}

function streamDescribed(name: string, type = 'DirectPut', status = 'ACTIVE'): Response {
  return Response.json({
    DeliveryStreamDescription: {
      DeliveryStreamName: name,
      DeliveryStreamARN: streamArn(name),
      DeliveryStreamType: type,
      DeliveryStreamStatus: status,
    },
  });
}

const streamsPage = (names: string[], more = false) =>
  Response.json({ DeliveryStreamNames: names, HasMoreDeliveryStreams: more });

const requestsOf = (operation: string) => sent.filter((each) => each.operation === operation).map(({ body }) => body);

/** The select of the field `label`. */
function fieldSelect(label: string) {
  const found = fieldOf(label).findControl()?.findSelect();
  if (found === undefined || found === null) {
    throw new Error(`no select "${label}"`);
  }
  return found;
}

const dropdownText = (label: string) => text(fieldSelect(label).findDropdown().getElement());
const valuesOf = (label: string) =>
  (fieldSelect(label).findDropdown().findOptions() ?? []).map((option) => option.getElement().dataset['value']);
const descriptionOf = (label: string, value: string) =>
  text(fieldSelect(label).findDropdown().findOptionByValue(value)?.findDescription()?.getElement());
const triggerText = (label: string) => text(fieldSelect(label).findTrigger().getElement());

async function openField(label: string, values: string[]) {
  fieldSelect(label).openDropdown();
  await waitFor(() => {
    expect(valuesOf(label)).toEqual(values);
  });
}

async function pick(label: string, value: string) {
  fieldSelect(label).openDropdown();
  await waitFor(() => {
    expect(valuesOf(label)).toContain(value);
  });
  fieldSelect(label).selectOptionByValue(value);
}

const APPLICATION = 'Platform application';
const PLATFORM_ENDPOINT = 'Platform endpoint';
const STREAM = 'Delivery stream';
const ROLE = 'Subscription role';

describe('the typed endpoints', () => {
  const cases: [SubscriptionProtocol, string, string][] = [
    ['email', 'An email address, such as orders@example.com.', 'dev@example.invalid'],
    ['email-json', 'An email address, such as orders@example.com.', 'dev@example.invalid'],
    ['http', 'A URL that starts with http://. Studio does not open it.', 'http://127.0.0.1:1/hook'],
    ['https', 'A URL that starts with https://. Studio does not open it.', 'https://127.0.0.1:1/hook'],
    ['sms', 'A phone number with its country code, such as +15555550100.', '+15555550100'],
  ];

  it.each(cases)(
    '%s → "Endpoint" is typed under its guidance, nothing is listed or requested',
    (protocol, rule, address) => {
      render(tree(protocol, false));
      expect(PAGE.findSelect()).toBeNull();
      const constraint = fieldOf('Endpoint').findConstraint()?.getElement();
      expect(text(constraint)).toBe(rule);
      expect(constraint).toBeVisible();
      const input = fieldOf('Endpoint').findControl()?.findInput()?.findNativeInput().getElement() as HTMLInputElement;
      expect(input).toHaveAccessibleName('Endpoint');
      fireEvent.change(input, { target: { value: address } });
      expect(chosen).toEqual({ protocol, address });
      expect(input).toHaveValue(address);
      expect(screen.queryByRole('link')).toBeNull();
      expect(sent).toEqual([]);
    },
  );
});

describe('a platform endpoint', () => {
  it("the endpoint waits for its application, then lists that application's, each page by its token, fresh on reopening", async () => {
    answers.set('ListPlatformApplications', () =>
      applicationsPage([{ name: 'mobile', enabled: 'true' }, { name: 'plain' }]),
    );
    const first = platformEndpointArn('mobile', '1');
    const second = platformEndpointArn('mobile', '2');
    answers.set('ListEndpointsByPlatformApplication', ({ NextToken }) =>
      NextToken === undefined
        ? endpointsPage([{ arn: first, enabled: 'false' }], '100')
        : endpointsPage([{ arn: second }]),
    );
    render(tree('application', false));
    expect(triggerText(PLATFORM_ENDPOINT)).toContain('Choose a platform application first');
    expect(fieldSelect(PLATFORM_ENDPOINT).findTrigger().getElement()).toBeDisabled();
    expect(sent).toEqual([]);

    await openField(APPLICATION, [applicationArn('mobile'), applicationArn('plain')]);
    expect(descriptionOf(APPLICATION, applicationArn('mobile'))).toBe(`Enabled: true · ${applicationArn('mobile')}`);
    expect(descriptionOf(APPLICATION, applicationArn('plain'))).toBe(applicationArn('plain'));
    fieldSelect(APPLICATION).selectOptionByValue(applicationArn('mobile'));

    await openField(PLATFORM_ENDPOINT, [first]);
    expect(descriptionOf(PLATFORM_ENDPOINT, first)).toBe(`Enabled: false · ${first}`);
    loadMore(fieldSelect(PLATFORM_ENDPOINT));
    await waitFor(() => {
      expect(valuesOf(PLATFORM_ENDPOINT)).toEqual([first, second]);
    });
    fieldSelect(PLATFORM_ENDPOINT).selectOptionByValue(second);
    expect(chosen).toMatchObject({
      protocol: 'application',
      application: { arn: applicationArn('mobile') },
      endpoint: { arn: second },
    });
    const reads = requestsOf('ListEndpointsByPlatformApplication');
    expect(reads.map((body) => [body['PlatformApplicationArn'], body['NextToken']])).toEqual([
      [applicationArn('mobile'), undefined],
      [applicationArn('mobile'), '100'],
    ]);

    const late = platformEndpointArn('mobile', 'late');
    answers.set('ListEndpointsByPlatformApplication', () => endpointsPage([{ arn: late }]));
    await openField(PLATFORM_ENDPOINT, [late]);
    fieldSelect(PLATFORM_ENDPOINT).closeDropdown();
    answers.set('ListPlatformApplications', () => applicationsPage([{ name: 'new' }]));
    await openField(APPLICATION, [applicationArn('new')]);
  });

  it('another application → the endpoint is cleared, and a late page of the first one is not shown; the same one → kept', async () => {
    answers.set('ListPlatformApplications', () => applicationsPage([{ name: 'one' }, { name: 'two' }]));
    const ofOne = platformEndpointArn('one', '1');
    const ofTwo = platformEndpointArn('two', '1');
    answers.set('ListEndpointsByPlatformApplication', () => endpointsPage([{ arn: ofOne }]));
    render(tree('application', false));
    await pick(APPLICATION, applicationArn('one'));
    await pick(PLATFORM_ENDPOINT, ofOne);
    await pick(APPLICATION, applicationArn('one'));
    expect(triggerText(PLATFORM_ENDPOINT)).toContain(ofOne);

    let answerLate: (response: Response) => void = () => undefined;
    answers.set('ListEndpointsByPlatformApplication', ({ PlatformApplicationArn }) =>
      PlatformApplicationArn === applicationArn('one')
        ? new Promise((resolve) => {
            answerLate = resolve;
          })
        : endpointsPage([{ arn: ofTwo }]),
    );
    fieldSelect(PLATFORM_ENDPOINT).openDropdown();
    await waitFor(() => {
      expect(requestsOf('ListEndpointsByPlatformApplication')).toHaveLength(2);
    });
    fieldSelect(PLATFORM_ENDPOINT).closeDropdown();
    await pick(APPLICATION, applicationArn('two'));
    expect(chosen).toMatchObject({ application: { arn: applicationArn('two') }, endpoint: undefined });
    expect(triggerText(PLATFORM_ENDPOINT)).toContain('Choose a platform endpoint');
    await openField(PLATFORM_ENDPOINT, [ofTwo]);
    answerLate(endpointsPage([{ arn: ofOne }]));
    await Promise.resolve();
    await waitFor(() => {
      expect(valuesOf(PLATFORM_ENDPOINT)).toEqual([ofTwo]);
    });
  });

  it("an application of the second page, by the list's own token → its endpoints are read from their first page", async () => {
    answers.set('ListPlatformApplications', ({ NextToken }) =>
      NextToken === undefined
        ? applicationsPage([{ name: 'first', enabled: 'true' }], 'apps-2')
        : applicationsPage([{ name: 'second', enabled: 'false' }]),
    );
    const held = platformEndpointArn('second', '1');
    answers.set('ListEndpointsByPlatformApplication', () => endpointsPage([{ arn: held }]));
    render(tree('application', false));
    await openField(APPLICATION, [applicationArn('first')]);
    loadMore(fieldSelect(APPLICATION));
    await waitFor(() => {
      expect(valuesOf(APPLICATION)).toEqual([applicationArn('first'), applicationArn('second')]);
    });
    expect(requestsOf('ListPlatformApplications').map((body) => body['NextToken'])).toEqual([undefined, 'apps-2']);
    expect(descriptionOf(APPLICATION, applicationArn('second'))).toBe(`Enabled: false · ${applicationArn('second')}`);
    fieldSelect(APPLICATION).selectOptionByValue(applicationArn('second'));
    expect(chosen).toMatchObject({ application: { arn: applicationArn('second'), enabled: 'false' } });
    await openField(PLATFORM_ENDPOINT, [held]);
    const [first] = requestsOf('ListEndpointsByPlatformApplication');
    expect(first?.['PlatformApplicationArn']).toBe(applicationArn('second'));
    expect(first).not.toHaveProperty('NextToken');
  });
});

describe('a delivery stream and its role', () => {
  it('the streams by name with their type and status, continued from the last name, fresh on reopening', async () => {
    answers.set('ListDeliveryStreams', ({ ExclusiveStartDeliveryStreamName }) =>
      ExclusiveStartDeliveryStreamName === undefined ? streamsPage(['alpha', 'beta'], true) : streamsPage(['gamma']),
    );
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) =>
      DeliveryStreamName === 'beta'
        ? streamDescribed('beta', 'KinesisStreamAsSource', 'CREATING')
        : streamDescribed(String(DeliveryStreamName)),
    );
    render(tree('firehose', false));
    await openField(STREAM, [streamArn('alpha'), streamArn('beta')]);
    expect(descriptionOf(STREAM, streamArn('alpha'))).toBe('DirectPut · ACTIVE');
    expect(descriptionOf(STREAM, streamArn('beta'))).toBe('KinesisStreamAsSource · CREATING');
    loadMore(fieldSelect(STREAM));
    await waitFor(() => {
      expect(valuesOf(STREAM)).toEqual([streamArn('alpha'), streamArn('beta'), streamArn('gamma')]);
    });
    expect(requestsOf('ListDeliveryStreams')).toEqual([{}, { ExclusiveStartDeliveryStreamName: 'beta' }]);
    fieldSelect(STREAM).selectOptionByValue(streamArn('gamma'));
    expect(chosen).toMatchObject({ protocol: 'firehose', stream: { arn: streamArn('gamma'), name: 'gamma' } });

    answers.set('ListDeliveryStreams', () => streamsPage(['late']));
    await openField(STREAM, [streamArn('late')]);
  });

  it('every role by name with its ARN and description, whatever it trusts, continued by the marker', async () => {
    answers.set('ListRoles', ({ Marker }) =>
      Marker === undefined
        ? rolesPage([{ name: 'deliver', description: 'For streams', trusts: 'sns.amazonaws.com' }], 'm-2')
        : rolesPage([{ name: 'other', trusts: 'firehose.amazonaws.com' }]),
    );
    render(tree('firehose', false));
    await openField(ROLE, [roleArn('deliver')]);
    expect(descriptionOf(ROLE, roleArn('deliver'))).toBe(`${roleArn('deliver')} · For streams`);
    loadMore(fieldSelect(ROLE));
    await waitFor(() => {
      expect(valuesOf(ROLE)).toEqual([roleArn('deliver'), roleArn('other')]);
    });
    expect(descriptionOf(ROLE, roleArn('other'))).toBe(roleArn('other'));
    expect(requestsOf('ListRoles').map((body) => body['Marker'])).toEqual([undefined, 'm-2']);
    fieldSelect(ROLE).selectOptionByValue(roleArn('other'));
    expect(chosen).toMatchObject({ protocol: 'firehose', stream: undefined, role: { arn: roleArn('other') } });

    answers.set('ListRoles', () => rolesPage([{ name: 'late', trusts: 'sns.amazonaws.com' }]));
    await openField(ROLE, [roleArn('late')]);
  });

  it('a listed stream gone before its description → the refusal, nothing to choose; "Retry" reads the list again', async () => {
    answers.set('ListDeliveryStreams', () => streamsPage(['gone', 'held']));
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) =>
      DeliveryStreamName === 'gone'
        ? Response.json(
            { __type: 'ResourceNotFoundException', message: 'Firehose gone under account 000000000000 not found.' },
            { status: 400 },
          )
        : streamDescribed('held'),
    );
    render(tree('firehose', false));
    fieldSelect(STREAM).openDropdown();
    await waitFor(() => {
      expect(dropdownText(STREAM)).toContain(
        'ResourceNotFoundException: Firehose gone under account 000000000000 not found.',
      );
    });
    expect(valuesOf(STREAM)).toEqual([]);
    expect(chosen).toBeUndefined();

    answers.set('ListDeliveryStreams', () => streamsPage(['held']));
    retry(fieldSelect(STREAM));
    await waitFor(() => {
      expect(valuesOf(STREAM)).toEqual([streamArn('held')]);
    });
    expect(requestsOf('ListDeliveryStreams')).toHaveLength(2);
    fieldSelect(STREAM).selectOptionByValue(streamArn('held'));
    expect(chosen).toMatchObject({ stream: { arn: streamArn('held') } });
  });

  it("the chosen stream's description finds it gone on reopening → the stream is dropped, the role kept", async () => {
    answers.set('ListDeliveryStreams', () => streamsPage(['other', 'held']));
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) => streamDescribed(String(DeliveryStreamName)));
    answers.set('ListRoles', () => rolesPage([{ name: 'deliver', trusts: 'sns.amazonaws.com' }]));
    render(tree('firehose', false));
    await pick(ROLE, roleArn('deliver'));
    await pick(STREAM, streamArn('held'));

    // Both are gone, and the chosen one's refusal comes last: the list says nothing until it has come.
    let refuseHeld: () => void = () => undefined;
    const gone = (name: string) =>
      refusal('DescribeDeliveryStream', 400, 'ResourceNotFoundException', `Firehose ${name} not found.`);
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) =>
      DeliveryStreamName === 'held'
        ? new Promise((resolve) => {
            refuseHeld = () => {
              resolve(gone('held'));
            };
          })
        : gone('other'),
    );
    sent = [];
    fieldSelect(STREAM).openDropdown();
    await waitFor(() => {
      expect(requestsOf('DescribeDeliveryStream')).toHaveLength(2);
    });
    expect(chosen).toMatchObject({ stream: { arn: streamArn('held') } });
    refuseHeld();
    await waitFor(() => {
      expect(dropdownText(STREAM)).toContain('ResourceNotFoundException: Firehose other not found.');
    });
    expect(chosen).toMatchObject({ protocol: 'firehose', stream: undefined, role: { arn: roleArn('deliver') } });
    fieldSelect(STREAM).closeDropdown();
    expect(triggerText(STREAM)).toContain('Choose a delivery stream');
    expect(triggerText(ROLE)).toContain('deliver');
  });

  it("another stream's description fails on reopening, or the list is closed before it answers → the choice is kept", async () => {
    answers.set('ListDeliveryStreams', () => streamsPage(['other', 'held']));
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) => streamDescribed(String(DeliveryStreamName)));
    answers.set('ListRoles', () => rolesPage([{ name: 'deliver', trusts: 'sns.amazonaws.com' }]));
    render(tree('firehose', false));
    await pick(ROLE, roleArn('deliver'));
    await pick(STREAM, streamArn('held'));
    const both = { stream: { arn: streamArn('held') }, role: { arn: roleArn('deliver') } };

    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) =>
      DeliveryStreamName === 'other'
        ? refusal('DescribeDeliveryStream', 400, 'ResourceNotFoundException', 'Firehose other not found.')
        : streamDescribed('held'),
    );
    fieldSelect(STREAM).openDropdown();
    await waitFor(() => {
      expect(dropdownText(STREAM)).toContain('ResourceNotFoundException: Firehose other not found.');
    });
    expect(chosen).toMatchObject(both);
    fieldSelect(STREAM).closeDropdown();

    answers.set('DescribeDeliveryStream', () => new Promise(() => undefined));
    sent = [];
    fieldSelect(STREAM).openDropdown();
    await waitFor(() => {
      expect(requestsOf('DescribeDeliveryStream')).toHaveLength(2);
    });
    fieldSelect(STREAM).closeDropdown();
    // The next opening reads anew, after the reads of the closed list have ended.
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) => streamDescribed(String(DeliveryStreamName)));
    await openField(STREAM, [streamArn('other'), streamArn('held')]);
    expect(chosen).toMatchObject(both);
    expect(triggerText(STREAM)).toContain('held');
  });

  /** The failures of a renewed read that do not say the stream is gone, by the operation that gave them. */
  const UNREAD: [name: string, operation: string, reply: () => Reply, shown: string][] = [
    [
      'the emulator silent',
      'DescribeDeliveryStream',
      () => refusal('DescribeDeliveryStream', 400, 'EmulatorUnavailable', 'no emulator'),
      'The emulator did not answer',
    ],
    [
      'the engine silent',
      'DescribeDeliveryStream',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'did not answer',
    ],
    [
      'a denied description',
      'DescribeDeliveryStream',
      () => refusal('DescribeDeliveryStream', 400, 'AccessDeniedException', 'not for you'),
      'Access denied. DescribeDeliveryStream was refused: not for you',
    ],
    [
      'another refusal',
      'DescribeDeliveryStream',
      () => refusal('DescribeDeliveryStream', 400, 'LimitExceededException', 'slow down'),
      'LimitExceededException: slow down',
    ],
    [
      'a list that fails before any description',
      'ListDeliveryStreams',
      () => refusal('ListDeliveryStreams', 400, 'EmulatorUnavailable', 'no emulator'),
      'The emulator did not answer',
    ],
  ];

  it.each(UNREAD)(
    'reopened, %s → the stream and the role are kept, unverified; "Retry" that reads the stream verifies it',
    async (_name, operation, reply, shownFailure) => {
      answers.set('ListDeliveryStreams', () => streamsPage(['held']));
      answers.set('DescribeDeliveryStream', () => streamDescribed('held'));
      answers.set('ListRoles', () =>
        rolesPage([
          { name: 'deliver', trusts: 'sns.amazonaws.com' },
          { name: 'other', trusts: 'sns.amazonaws.com' },
        ]),
      );
      render(tree('firehose', false));
      await pick(ROLE, roleArn('deliver'));
      await pick(STREAM, streamArn('held'));
      expect(chosen).not.toHaveProperty('unverified');

      const answered = answers.get(operation);
      answers.set(operation, reply);
      fieldSelect(STREAM).openDropdown();
      await waitFor(() => {
        expect(dropdownText(STREAM)).toContain(shownFailure);
      });
      expect(chosen).toMatchObject({
        stream: { arn: streamArn('held') },
        role: { arn: roleArn('deliver') },
        unverified: true,
      });
      expect(triggerText(STREAM)).toContain('held');
      fieldSelect(STREAM).closeDropdown();
      // Another role says nothing of the stream.
      await pick(ROLE, roleArn('other'));
      expect(chosen).toMatchObject({ role: { arn: roleArn('other') }, unverified: true });

      fieldSelect(STREAM).openDropdown();
      await waitFor(() => {
        expect(dropdownText(STREAM)).toContain(shownFailure);
      });
      answers.set(operation, answered ?? reply);
      retry(fieldSelect(STREAM));
      await waitFor(() => {
        expect(valuesOf(STREAM)).toEqual([streamArn('held')]);
      });
      expect(chosen).toMatchObject({ stream: { arn: streamArn('held') }, role: { arn: roleArn('other') } });
      expect(chosen).not.toHaveProperty('unverified');
      fieldSelect(STREAM).closeDropdown();
      expect(triggerText(STREAM)).toContain('held');
    },
  );

  it('a refusal that comes after the list is closed → the choice stays as it was', async () => {
    answers.set('ListDeliveryStreams', () => streamsPage(['held']));
    answers.set('DescribeDeliveryStream', () => streamDescribed('held'));
    render(tree('firehose', false));
    await pick(STREAM, streamArn('held'));
    const before = chosen;

    const late: (() => void)[] = [];
    for (const code of ['LimitExceededException', 'ResourceNotFoundException']) {
      answers.set(
        'DescribeDeliveryStream',
        () =>
          new Promise((resolve) => {
            late.push(() => {
              resolve(refusal('DescribeDeliveryStream', 400, code, 'too late'));
            });
          }),
      );
      sent = [];
      fieldSelect(STREAM).openDropdown();
      await waitFor(() => {
        expect(requestsOf('DescribeDeliveryStream')).toHaveLength(1);
      });
      fieldSelect(STREAM).closeDropdown();
    }
    for (const answer of late) {
      answer();
    }
    // A whole reading of another list comes after them.
    answers.set('ListRoles', () => rolesPage([{ name: 'deliver', trusts: 'sns.amazonaws.com' }]));
    await openField(ROLE, [roleArn('deliver')]);
    expect(late).toHaveLength(2);
    expect(chosen).toBe(before);
  });

  describe('the list read again without the chosen stream (critique r10, P3 1)', () => {
    /** The streams by page, each page by the name it starts after; `''` for the first. */
    let pages: Map<string, () => Reply>;

    /** "deliver" and "held" chosen, "held" from the only page; the pages are then the case's. */
    async function chooseBoth() {
      pages = new Map([['', () => streamsPage(['held'])]]);
      answers.set('ListDeliveryStreams', ({ ExclusiveStartDeliveryStreamName: start }) => {
        const page = pages.get(typeof start === 'string' ? start : '');
        return page === undefined ? refusal('ListDeliveryStreams', 400, 'NoSuchPage', String(start)) : page();
      });
      answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) => streamDescribed(String(DeliveryStreamName)));
      answers.set('ListRoles', () => rolesPage([{ name: 'deliver', trusts: 'sns.amazonaws.com' }]));
      render(tree('firehose', false));
      await pick(ROLE, roleArn('deliver'));
      await pick(STREAM, streamArn('held'));
      sent = [];
    }

    const kept = { stream: { arn: streamArn('held') }, role: { arn: roleArn('deliver') } };

    it('kept while pages remain or one fails; dropped once "Retry" reads the last page, the role kept', async () => {
      await chooseBoth();
      pages.set('', () => streamsPage(['alpha', 'beta'], true));
      pages.set('beta', () => refusal('ListDeliveryStreams', 400, 'InvalidArgumentException', 'not now'));
      await openField(STREAM, [streamArn('alpha'), streamArn('beta')]);
      expect(chosen).toMatchObject(kept);
      loadMore(fieldSelect(STREAM));
      await waitFor(() => {
        expect(dropdownText(STREAM)).toContain('InvalidArgumentException: not now');
      });
      expect(chosen).toMatchObject(kept);
      expect(triggerText(STREAM)).toContain('held');

      pages.set('beta', () => streamsPage(['gamma']));
      retry(fieldSelect(STREAM));
      await waitFor(() => {
        expect(valuesOf(STREAM)).toEqual([streamArn('alpha'), streamArn('beta'), streamArn('gamma')]);
      });
      expect(chosen).toEqual({ protocol: 'firehose', stream: undefined, role: expect.objectContaining(kept.role) });
      expect(requestsOf('ListDeliveryStreams')).toEqual([
        {},
        { ExclusiveStartDeliveryStreamName: 'beta' },
        { ExclusiveStartDeliveryStreamName: 'beta' },
      ]);
      fieldSelect(STREAM).closeDropdown();
      expect(triggerText(STREAM)).toContain('Choose a delivery stream');
      expect(triggerText(ROLE)).toContain('deliver');
    });

    it('named by the first page → kept at the end of the last', async () => {
      await chooseBoth();
      const before = chosen;
      pages.set('', () => streamsPage(['held'], true));
      pages.set('held', () => streamsPage(['later']));
      await openField(STREAM, [streamArn('held')]);
      loadMore(fieldSelect(STREAM));
      await waitFor(() => {
        expect(valuesOf(STREAM)).toEqual([streamArn('held'), streamArn('later')]);
      });
      expect(chosen).toBe(before);
    });

    it('no stream left → dropped', async () => {
      await chooseBoth();
      pages.set('', () => streamsPage([]));
      fieldSelect(STREAM).openDropdown();
      await waitFor(() => {
        expect(dropdownText(STREAM)).toContain('No delivery streams found');
      });
      expect(chosen).toEqual({ protocol: 'firehose', stream: undefined, role: expect.objectContaining(kept.role) });
    });

    it('an only page with a stream that cannot be described → kept', async () => {
      await chooseBoth();
      const before = chosen;
      pages.set('', () => streamsPage(['other']));
      answers.set('DescribeDeliveryStream', () =>
        refusal('DescribeDeliveryStream', 400, 'InvalidArgumentException', 'not now'),
      );
      fieldSelect(STREAM).openDropdown();
      await waitFor(() => {
        expect(dropdownText(STREAM)).toContain('InvalidArgumentException: not now');
      });
      expect(chosen).toBe(before);
    });

    /** What the field says of a page that names no stream and says that more follow. */
    const INCOMPLETE =
      'The delivery streams could not be loaded: The emulator named no stream and said that more follow';

    it('an empty page that says more follow → a failed read; both choices kept, unverified until "Retry" reads it', async () => {
      await chooseBoth();
      pages.set('', () => streamsPage([], true));
      fieldSelect(STREAM).openDropdown();
      await waitFor(() => {
        expect(text(fieldSelect(STREAM).findStatusIndicator()?.getElement())).toContain(INCOMPLETE);
      });
      expect(dropdownText(STREAM)).not.toContain('No delivery streams found');
      expect(chosen).toMatchObject({ ...kept, unverified: true });
      expect(triggerText(STREAM)).toContain('held');
      expect(triggerText(ROLE)).toContain('deliver');

      pages.set('', () => streamsPage(['held']));
      retry(fieldSelect(STREAM));
      await waitFor(() => {
        expect(valuesOf(STREAM)).toEqual([streamArn('held')]);
      });
      expect(chosen).toMatchObject(kept);
      expect(chosen).not.toHaveProperty('unverified');
      expect(requestsOf('ListDeliveryStreams')).toEqual([{}, {}]);
    });

    it.each([
      ['named before it → kept as it was', 'held', false],
      ['not named before it → kept, unverified', 'alpha', true],
    ])('a further page empty that says more follow, the chosen stream %s', async (_, first, unverified) => {
      await chooseBoth();
      pages.set('', () => streamsPage([first], true));
      pages.set(first, () => streamsPage([], true));
      await openField(STREAM, [streamArn(first)]);
      loadMore(fieldSelect(STREAM));
      await waitFor(() => {
        expect(text(fieldSelect(STREAM).findStatusIndicator()?.getElement())).toContain(INCOMPLETE);
      });
      expect(valuesOf(STREAM)).toEqual([streamArn(first)]);
      expect(chosen).toMatchObject(kept);
      expect(chosen !== undefined && 'unverified' in chosen).toBe(unverified);

      pages.set(first, () => streamsPage(first === 'held' ? ['later'] : ['held']));
      retry(fieldSelect(STREAM));
      await waitFor(() => {
        expect(valuesOf(STREAM)).toHaveLength(2);
      });
      expect(chosen).toMatchObject(kept);
      expect(chosen).not.toHaveProperty('unverified');
    });

    it('the list closed before its last page answers → kept', async () => {
      await chooseBoth();
      const before = chosen;
      let answer: () => void = () => undefined;
      pages.set(
        '',
        () =>
          new Promise((resolve) => {
            answer = () => {
              resolve(streamsPage([]));
            };
          }),
      );
      fieldSelect(STREAM).openDropdown();
      await waitFor(() => {
        expect(requestsOf('ListDeliveryStreams')).toHaveLength(1);
      });
      fieldSelect(STREAM).closeDropdown();
      answer();
      // A whole reading of another list comes after it.
      await openField(ROLE, [roleArn('deliver')]);
      expect(chosen).toBe(before);
    });
  });
});

interface HeldSource {
  label: string;
  protocol: SubscriptionProtocol;
  things: string;
  operation: string;
  /** The page that holds nothing, and the page that holds `value`. */
  empty: () => Response;
  held: () => Response;
  value: string;
}

const SOURCES: HeldSource[] = [
  {
    label: APPLICATION,
    protocol: 'application',
    things: 'platform applications',
    operation: 'ListPlatformApplications',
    empty: () => applicationsPage([]),
    held: () => applicationsPage([{ name: 'mobile' }]),
    value: applicationArn('mobile'),
  },
  {
    label: PLATFORM_ENDPOINT,
    protocol: 'application',
    things: 'platform endpoints',
    operation: 'ListEndpointsByPlatformApplication',
    empty: () => endpointsPage([]),
    held: () => endpointsPage([{ arn: platformEndpointArn('mobile', '1') }]),
    value: platformEndpointArn('mobile', '1'),
  },
  {
    label: STREAM,
    protocol: 'firehose',
    things: 'delivery streams',
    operation: 'ListDeliveryStreams',
    empty: () => streamsPage([]),
    held: () => streamsPage(['held']),
    value: streamArn('held'),
  },
  {
    label: ROLE,
    protocol: 'firehose',
    things: 'roles',
    operation: 'ListRoles',
    empty: () => rolesPage([]),
    held: () => rolesPage([{ name: 'deliver', trusts: 'sns.amazonaws.com' }]),
    value: roleArn('deliver'),
  },
];

/** A refusal in the protocol of `operation`. */
function refusal(operation: string, status: number, code: string, message: string): Response {
  return operation === 'ListDeliveryStreams' || operation === 'DescribeDeliveryStream'
    ? Response.json({ __type: code, message }, { status })
    : xml(
        operation,
        `<ErrorResponse><Error><Type>Sender</Type><Code>${code}</Code><Message>${message}</Message></Error></ErrorResponse>`,
        status,
      );
}

describe.each(SOURCES)('the states of "$label"', ({ label, protocol, things, operation, empty, held, value }) => {
  /** The field with its parent chosen, not opened yet. */
  async function show() {
    if (label === PLATFORM_ENDPOINT) {
      answers.set('ListPlatformApplications', () => applicationsPage([{ name: 'mobile' }]));
    }
    answers.set('DescribeDeliveryStream', ({ DeliveryStreamName }) => streamDescribed(String(DeliveryStreamName)));
    render(tree(protocol, false));
    if (label === PLATFORM_ENDPOINT) {
      await pick(APPLICATION, applicationArn('mobile'));
      chosen = undefined;
    }
  }

  it('loading, then empty', async () => {
    let answer: (response: Response) => void = () => undefined;
    answers.set(
      operation,
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await show();
    fieldSelect(label).openDropdown();
    await waitFor(() => {
      expect(requestsOf(operation)).toHaveLength(1);
    });
    expect(dropdownText(label)).toContain(`Loading ${things}`);
    answer(empty());
    await waitFor(() => {
      expect(dropdownText(label)).toContain(`No ${things} found`);
    });
  });

  it('a failure → its code and message, nothing to choose; "Retry" reads again', async () => {
    answers.set(operation, () => refusal(operation, 400, 'ValidationError', 'went wrong'));
    await show();
    fieldSelect(label).openDropdown();
    await waitFor(() => {
      expect(dropdownText(label)).toContain(`The ${things} could not be loaded: ValidationError: went wrong`);
    });
    expect(valuesOf(label)).toEqual([]);
    expect(chosen).toBeUndefined();
    answers.set(operation, held);
    retry(fieldSelect(label));
    await waitFor(() => {
      expect(valuesOf(label)).toEqual([value]);
    });
  });

  it('a denial gives its reason', async () => {
    answers.set(operation, () => refusal(operation, 403, 'AccessDenied', 'not for you'));
    await show();
    fieldSelect(label).openDropdown();
    await waitFor(() => {
      expect(dropdownText(label)).toContain(`Access denied. ${operation} was refused: not for you`);
    });
  });

  it('the emulator silent and the engine silent say different things', async () => {
    answers.set(operation, () => refusal(operation, 400, 'EmulatorUnavailable', 'no emulator'));
    await show();
    fieldSelect(label).openDropdown();
    await waitFor(() => {
      expect(dropdownText(label)).toContain('The emulator did not answer');
    });
    answers.set(operation, () => Promise.reject(new TypeError('Failed to fetch')));
    retry(fieldSelect(label));
    await waitFor(() => {
      expect(dropdownText(label)).toMatch(/EmuForge engine .*did not answer/);
    });
    expect(dropdownText(label)).not.toContain('The emulator did not answer');
  });

  it('a 501 → the field is unavailable and names the operation', async () => {
    answers.set(operation, () => refusal(operation, 501, 'NotImplemented', ''));
    await show();
    fieldSelect(label).openDropdown();
    const reason = () => fieldOf(label).findControl()?.getElement();
    await waitFor(() => {
      expect(text(reason())).toContain(
        `Not implemented by the emulator. The emulator answered 501 Not Implemented for ${operation}.`,
      );
    });
    expect(reason()).toBeVisible();
    expect(fieldSelect(label).findTrigger().getElement()).toBeDisabled();
    expect(chosen).toBeUndefined();
    expect(requestsOf(operation)).toHaveLength(1);
  });
});
