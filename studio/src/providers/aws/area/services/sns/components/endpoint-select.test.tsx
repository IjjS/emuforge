import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../../components/emulator-line';
import type { DeliveryProtocol } from '../api';
import { EndpointSelect, type EndpointChoice } from './endpoint-select';

// S4's endpoint field (issue 681, T3) over the area's own queue and function sources. The test plays the engine behind
// the page's `fetch`: SQS in its JSON protocol and Lambda's `ListFunctions`, as the emulator answers them.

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
  const operation = request.headers.get('x-amz-target')?.split('.').at(-1) ?? '';
  const body = JSON.parse((await request.text()) || '{}') as Record<string, unknown>;
  sent.push({ operation, body });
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

function Field({ protocol, fifo }: { protocol: DeliveryProtocol; fifo: boolean | undefined }) {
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

function tree(protocol: DeliveryProtocol, fifo: boolean | undefined) {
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
    expect(screen.getByText('Only standard queues: a standard topic does not deliver to a FIFO queue.')).toBeVisible();
    await openList(2);
    expect(shown()).toEqual(['inbox', 'audit']);
    expect(descriptions()).toEqual([`Standard · ${queueArn('inbox')}`, `Standard · ${queueArn('audit')}`]);
  });

  it('a FIFO topic → queues of both kinds and no such description', async () => {
    render(tree('sqs', true));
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
    fireEvent.click(screen.getByText('Retry'));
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
