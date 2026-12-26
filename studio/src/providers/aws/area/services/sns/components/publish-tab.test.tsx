import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import * as api from '../api';
import { EMPTY_FORM, type PublishForm } from '../publish-form';
import { usePublishSession } from '../queries';
import { PublishTab } from './publish-tab';

// The "Publish" tab alone, its state held by a stand-in of the topic's page as `topic-page.tsx` holds it, with the calls of `api.ts` answered by the case (`api.test.ts` proves the calls against a fake engine).

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, publish: vi.fn(), publishBatch: vi.fn(), listSubscriptions: vi.fn(), readDelivery: vi.fn() };
});

const ARN = 'arn:aws:sns:us-east-1:000000000000:orders';
const FIFO_ARN = 'arn:aws:sns:us-east-1:000000000000:jobs.fifo';
const ENGINE = 'http://127.0.0.1:8309';
const EMULATOR = { port: 9309, endpoint: 'https://127.0.0.1:9309' };
const connection: AreaConnection = {
  result: { kind: 'connected', checkedAt: Date.now(), emulator: EMULATOR } as CheckResult,
  engineOrigin: ENGINE,
};

const ONE_SUBSCRIPTION: api.SubscriptionPage = {
  subscriptions: [
    {
      protocol: 'sqs',
      endpoint: 'arn:aws:sqs:us-east-1:000000000000:inbox',
      arn: `${ARN}:1`,
      pending: false,
    },
  ],
};

let router: ReturnType<typeof createMemoryRouter>;
const where = () => router.state.location.pathname + router.state.location.search;

interface Topic {
  arn?: string;
  fifo?: boolean;
  contentBasedDeduplication?: boolean;
  form?: PublishForm;
}

function Page({ topic }: { topic: Topic }) {
  const [form, setForm] = useState<PublishForm>(topic.form ?? EMPTY_FORM);
  const session = usePublishSession(ENGINE, topic.arn ?? ARN);
  // The page's other tab: the publish tab is unmounted while it is shown, its form and result kept here.
  const [away, setAway] = useState(false);
  const toggle = (
    <button
      type="button"
      onClick={() => {
        setAway((current) => !current);
      }}
    >
      Other tab
    </button>
  );
  if (away) {
    return toggle;
  }
  return (
    <>
      {toggle}
      <PublishTab
        topicArn={topic.arn ?? ARN}
        fifo={topic.fifo ?? false}
        contentBasedDeduplication={topic.contentBasedDeduplication ?? false}
        connection={connection}
        {...session}
        form={form}
        onFormChange={setForm}
      />
    </>
  );
}

function open(topic: Topic = {}) {
  const path = `/aws/sns/topics/topic/${encodeURIComponent(topic.arn ?? ARN)}?tab=publish`;
  router = createMemoryRouter([{ path: '*', element: <Page topic={topic} /> }], { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function fieldByLabel(label: string) {
  return PAGE.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label);
}

function labels(): string[] {
  return PAGE.findAllFormFields().map((each) => text(each.findLabel()?.getElement()));
}

function typeInto(label: string, value: string) {
  const control = fieldByLabel(label)?.getElement().querySelector('textarea, input');
  if (control === null || control === undefined) {
    throw new Error(`no control in ${label}`);
  }
  fireEvent.change(control, { target: { value } });
}

function press() {
  fireEvent.click(screen.getByRole('button', { name: /^Publish(ing)?$/ }));
}

function result(): string {
  const heading = (element: Element) => text(createWrapper(element).findHeader()?.findHeadingText().getElement());
  return text(
    PAGE.findAllContainers()
      .find((each) => heading(each.getElement()) === 'Result')
      ?.getElement(),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listSubscriptions).mockResolvedValue(ONE_SUBSCRIPTION);
  vi.mocked(api.readDelivery).mockResolvedValue({ kind: 'allowed' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the Publish tab', () => {
  it('a standard topic → message, subject and attributes, no FIFO field', () => {
    open();
    expect(labels()).toEqual([
      'Messages to send',
      'Message body',
      'Message',
      'Subject - optional',
      'Message attributes - optional',
    ]);
    expect(screen.getByText("The message body sent to the topic's subscriptions.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add attribute' })).toBeInTheDocument();
  });

  it("an attribute's Type → each type shows its sentence", () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Add attribute' }));
    PAGE.findSelect()?.openDropdown();
    const options = PAGE.findSelect()?.findDropdown().findOptions() ?? [];
    expect(
      options.map((option) => [
        option.findLabel()?.getElement().textContent,
        option.findDescription()?.getElement().textContent,
      ]),
    ).toEqual([
      ['String', 'The value is sent as text.'],
      ['Number', 'The value is sent as text and must be a number.'],
      ['String.Array', 'Enter a JSON array. The text is sent as entered.'],
      ['Binary', 'Enter the bytes in base64.'],
    ]);
  });

  it('a FIFO topic → both ID fields; with content-based deduplication on, the deduplication one optional with its description', () => {
    open({ arn: FIFO_ARN, fifo: true });
    expect(labels()).toContain('Message group ID');
    expect(labels()).toContain('Message deduplication ID');
    expect(screen.queryByText('Leave empty to deduplicate by the body.')).not.toBeInTheDocument();
  });

  it('a FIFO topic with content-based deduplication → "Message deduplication ID - optional" and its description', () => {
    open({ arn: FIFO_ARN, fifo: true, contentBasedDeduplication: true });
    expect(labels()).toContain('Message group ID');
    expect(labels()).toContain('Message deduplication ID - optional');
    expect(screen.getByText('Leave empty to deduplicate by the body.')).toBeInTheDocument();
  });

  it('before a publish → "Nothing published yet"', () => {
    open();
    expect(result()).toContain('Nothing published yet');
  });

  it('a fault → its message, nothing sent, the focus on the first field at fault', () => {
    open();
    press();
    expect(text(fieldByLabel('Message')?.findError()?.getElement())).toBe('Enter a message.');
    expect(document.activeElement).toBe(fieldByLabel('Message')?.getElement().querySelector('textarea'));
    typeInto('Message', 'hello');
    fireEvent.click(screen.getByRole('button', { name: 'Add attribute' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add attribute' }));
    fireEvent.change(screen.getByLabelText('Name of attribute 1'), { target: { value: 'color' } });
    fireEvent.change(screen.getByLabelText('Value of attribute 1'), { target: { value: 'red' } });
    fireEvent.change(screen.getByLabelText('Name of attribute 2'), { target: { value: 'color' } });
    press();
    expect(screen.getByText('This name is already used.')).toBeInTheDocument();
    expect(screen.getByText('Enter a value.')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText('Name of attribute 2'));
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('a FIFO topic without its IDs → both messages at their fields, nothing sent', () => {
    open({ arn: FIFO_ARN, fifo: true });
    typeInto('Message', 'f');
    press();
    expect(text(fieldByLabel('Message group ID')?.findError()?.getElement())).toBe('Enter a message group ID.');
    expect(text(fieldByLabel('Message deduplication ID')?.findError()?.getElement())).toBe(
      'Enter a message deduplication ID.',
    );
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('published → "Published" with the message ID and its copy control, the sentence and the link to the topic', async () => {
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-123' });
    open();
    typeInto('Message', 'hello');
    typeInto('Subject - optional', 'Hi');
    fireEvent.click(screen.getByRole('button', { name: 'Add attribute' }));
    fireEvent.change(screen.getByLabelText('Name of attribute 1'), { target: { value: 'price' } });
    fireEvent.change(screen.getByLabelText('Value of attribute 1'), { target: { value: '12.5' } });
    PAGE.findSelect()?.openDropdown();
    PAGE.findSelect()?.selectOptionByValue('Number');
    press();
    await waitFor(() => {
      expect(result()).toContain('Published');
    });
    expect(vi.mocked(api.publish).mock.calls[0]?.[1]).toEqual({
      topicArn: ARN,
      message: 'hello',
      subject: 'Hi',
      attributes: [{ name: 'price', type: 'Number', value: '12.5' }],
    });
    expect(result()).toContain('Message ID');
    expect(result()).toContain('m-123');
    expect(result()).not.toContain('Sequence number');
    expect(screen.getByRole('button', { name: 'Copy Message ID' })).toBeInTheDocument();
    expect(
      await screen.findByText(
        'The emulator accepted the message. A subscription receives it only if the policy of its queue or function allows this topic; Delivery on the Subscriptions tab says which do.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: "See this topic's subscriptions" }));
    await waitFor(() => {
      expect(where()).toBe(`/aws/sns/topics/topic/${encodeURIComponent(ARN)}`);
    });
  });

  it('published to a FIFO topic → the sequence number; the IDs were sent', async () => {
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-9', sequenceNumber: '10000000000000000001' });
    open({ arn: FIFO_ARN, fifo: true });
    typeInto('Message', 'f');
    typeInto('Message group ID', 'g1');
    typeInto('Message deduplication ID', 'd1');
    press();
    await waitFor(() => {
      expect(result()).toContain('Sequence number');
    });
    expect(result()).toContain('10000000000000000001');
    expect(vi.mocked(api.publish).mock.calls[0]?.[1]).toEqual({
      topicArn: FIFO_ARN,
      message: 'f',
      groupId: 'g1',
      deduplicationId: 'd1',
    });
  });

  it('published to a topic without subscriptions → the sentence that it has none', async () => {
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    typeInto('Message', 'hello');
    press();
    expect(
      await screen.findByText('This topic has no subscriptions, so the message was delivered nowhere.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "See this topic's subscriptions" })).toBeInTheDocument();
  });

  it('published while the subscriptions could not be read → "The emulator accepted the message." alone, with the link', async () => {
    vi.mocked(api.listSubscriptions).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'ListSubscriptionsByTopic', code: 'InternalError' }),
    );
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    typeInto('Message', 'hello');
    press();
    expect(await screen.findByText('The emulator accepted the message.')).toBeInTheDocument();
    expect(result()).not.toContain('Delivery on the Subscriptions tab');
    expect(result()).not.toContain('no subscriptions');
    expect(screen.getByRole('link', { name: "See this topic's subscriptions" })).toBeInTheDocument();
  });

  it('the subscriptions are read once, when the publish is answered, not when the tab opens', async () => {
    let answer: (published: api.Published) => void = () => undefined;
    vi.mocked(api.publish).mockImplementation(
      () =>
        new Promise<api.Published>((resolve) => {
          answer = resolve;
        }),
    );
    open();
    typeInto('Message', 'hello');
    press();
    await waitFor(() => {
      expect(api.publish).toHaveBeenCalledTimes(1);
    });
    expect(api.listSubscriptions).not.toHaveBeenCalled();
    act(() => {
      answer({ messageId: 'm-1' });
    });
    await waitFor(() => {
      expect(result()).toContain('Delivery on the Subscriptions tab says which do.');
    });
    expect(api.listSubscriptions).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.listSubscriptions).mock.calls[0]?.slice(1, 3)).toEqual([ARN, undefined]);
  });

  it('a refused publish reads no subscriptions', async () => {
    vi.mocked(api.publish).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'Publish', code: 'NotFound', message: 'Topic does not exist' }),
    );
    open();
    typeInto('Message', 'x');
    press();
    await waitFor(() => {
      expect(result()).toContain('The message was not published');
    });
    expect(api.listSubscriptions).not.toHaveBeenCalled();
  });

  it('the sentence is kept with the result: subscriptions deleted afterwards do not change it', async () => {
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    typeInto('Message', 'hello');
    press();
    await waitFor(() => {
      expect(result()).toContain('Delivery on the Subscriptions tab says which do.');
    });
    // The last subscription deleted on the other tab, then back on "Publish".
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Other tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Other tab' }));
    expect(result()).toContain('m-1');
    expect(result()).toContain('Delivery on the Subscriptions tab says which do.');
    expect(result()).not.toContain('no subscriptions');
    expect(api.listSubscriptions).toHaveBeenCalledTimes(1);
  });

  it('the sentence is kept with the result: a subscription made afterwards does not change it', async () => {
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    typeInto('Message', 'hello');
    press();
    expect(
      await screen.findByText('This topic has no subscriptions, so the message was delivered nowhere.'),
    ).toBeInTheDocument();
    vi.mocked(api.listSubscriptions).mockResolvedValue(ONE_SUBSCRIPTION);
    fireEvent.click(screen.getByRole('button', { name: 'Other tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Other tab' }));
    expect(
      screen.getByText('This topic has no subscriptions, so the message was delivered nowhere.'),
    ).toBeInTheDocument();
    expect(api.listSubscriptions).toHaveBeenCalledTimes(1);
  });

  it('the Message field says it is the body sent to the subscriptions', () => {
    open();
    expect(text(fieldByLabel('Message')?.findDescription()?.getElement())).toBe(
      "The message body sent to the topic's subscriptions.",
    );
  });

  it('refused → "The message was not published" with the code and message; the form is kept', async () => {
    vi.mocked(api.publish).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'Publish',
        code: 'ParameterValueInvalid',
        message: 'Could not cast message attribute n value to number.',
      }),
    );
    open();
    typeInto('Message', 'x');
    fireEvent.click(screen.getByRole('button', { name: 'Add attribute' }));
    fireEvent.change(screen.getByLabelText('Name of attribute 1'), { target: { value: 'n' } });
    fireEvent.change(screen.getByLabelText('Value of attribute 1'), { target: { value: 'abc' } });
    press();
    await waitFor(() => {
      expect(result()).toContain('The message was not published');
    });
    expect(result()).toContain('ParameterValueInvalid: Could not cast message attribute n value to number.');
    expect(fieldByLabel('Message')?.getElement().querySelector('textarea')?.value).toBe('x');
    expect((screen.getByLabelText('Name of attribute 1') as HTMLInputElement).value).toBe('n');
    expect((screen.getByLabelText('Value of attribute 1') as HTMLInputElement).value).toBe('abc');
  });

  it('no answer → the same heading with what did not answer; the form is kept', async () => {
    vi.mocked(api.publish).mockRejectedValue(new RequestError({ kind: 'engine-did-not-answer', operation: 'Publish' }));
    open();
    typeInto('Message', 'x');
    press();
    await waitFor(() => {
      expect(result()).toContain('The message was not published');
    });
    expect(result()).toContain(`The EmuForge engine at ${ENGINE} did not answer`);
    expect(fieldByLabel('Message')?.getElement().querySelector('textarea')?.value).toBe('x');
  });

  it('the emulator not answering → the same heading with its words', async () => {
    vi.mocked(api.publish).mockRejectedValue(
      new RequestError({ kind: 'emulator-did-not-answer', operation: 'Publish', message: 'connection refused' }),
    );
    open();
    typeInto('Message', 'x');
    press();
    await waitFor(() => {
      expect(result()).toContain('The message was not published');
    });
    expect(result()).toContain('The emulator did not answer');
    expect(result()).toContain('connection refused');
  });

  it('while publishing, the button reads "Publishing" and a second press sends nothing; the outcome is announced once', async () => {
    let finish: (published: api.Published) => void = () => undefined;
    vi.mocked(api.publish).mockImplementation(
      () =>
        new Promise<api.Published>((resolve) => {
          finish = resolve;
        }),
    );
    open();
    typeInto('Message', 'hello');
    press();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Publishing/ })).toBeInTheDocument();
    });
    press();
    fireEvent.submit(screen.getByRole('button', { name: /Publishing/ }).closest('form') as HTMLFormElement);
    expect(api.publish).toHaveBeenCalledTimes(1);
    const announcer = document.querySelector('.aws-area-announcer');
    expect(text(announcer)).toBe('');
    act(() => {
      finish({ messageId: 'm-1' });
    });
    await waitFor(() => {
      expect(text(announcer)).toBe('Published');
    });
    expect(announcer?.children).toHaveLength(1);
    typeInto('Message', 'hello again');
    expect(text(announcer)).toBe('Published');
    expect(announcer?.children).toHaveLength(1);
  });

  it('a message that holds markup is shown as text in the form and nowhere as markup', async () => {
    const markup = '<img src=x onerror="alert(1)"><b>bold</b>';
    vi.mocked(api.publish).mockResolvedValue({ messageId: '<i>id</i>' });
    open({ form: { ...EMPTY_FORM, message: markup, subject: '<script>s</script>' } });
    expect(fieldByLabel('Message')?.getElement().querySelector('textarea')?.value).toBe(markup);
    press();
    await waitFor(() => {
      expect(result()).toContain('Published');
    });
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('b')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('i')).toBeNull();
    expect(result()).toContain('<i>id</i>');
  });
});

function hold<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const choose = (name: RegExp) => {
  fireEvent.click(screen.getByRole('radio', { name }));
};
const change = (element: HTMLElement, value: string) => {
  fireEvent.change(element, { target: { value } });
};
const type = (label: string, value: string) => {
  const wrapper = PAGE.findAllSelects().find((select) => text(select.getElement()).includes(label));
  if (wrapper === undefined) {
    throw new Error(`no select ${label}`);
  }
  wrapper.openDropdown();
  wrapper.selectOptionByValue(value);
};

/** The group of the batch's entry `n`, from 1. */
const entry = (n: number) => within(screen.getByRole('group', { name: `Entry ${String(n)}` }));
const box = (n: number, name: string) => entry(n).getByRole('textbox', { name });
const pressBatch = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Publish(ing)? batch$/ }));
};
/** Opens the batch with an entry per ID, each with its ID as its message. */
function openBatch(ids: string[], topic: Topic = {}) {
  open(topic);
  choose(/^Batch of messages/);
  ids.forEach((id, index) => {
    if (index > 0) {
      fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
    }
    change(box(index + 1, 'Entry ID'), id);
    change(box(index + 1, 'Message'), id);
  });
}
/** The label → value pairs of the result of the entry submitted as `id`. */
function outcome(id: string): Record<string, string> {
  const group = createWrapper(screen.getByRole('group', { name: `Result of entry ${id}` }));
  return Object.fromEntries(
    group
      .findAllKeyValuePairs()
      .flatMap((pairs) => pairs.findItems())
      .map((item) => [text(item.findLabel()?.getElement()), text(item.findValue()?.getElement())]),
  );
}

describe('protocol bodies and attribute types (issue 546, R3)', () => {
  it.each([
    ['One message for all protocols', undefined, 'hello'],
    ['JSON by protocol', 'json', '{"default": "d", "sqs": '],
  ] as const)('"%s" with an attribute of every type → the exact fields', async (label, structure, message) => {
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    expect(screen.getByText('Send the same body for every protocol.')).toBeInTheDocument();
    expect(screen.getByText('Include a default body and use protocol names for overrides.')).toBeInTheDocument();
    choose(/^JSON by protocol/);
    choose(new RegExp(`^${label}`));
    typeInto('Message', message);
    const rows = [
      ['s', 'String', 'text'],
      ['n', 'Number', '12.5'],
      ['l', 'String.Array', '["a",\n 1'],
      ['b', 'Binary', 'AP8Q'],
    ] as const;
    rows.forEach(([name, kind, value], index) => {
      const n = String(index + 1);
      fireEvent.click(screen.getByRole('button', { name: 'Add attribute' }));
      change(screen.getByLabelText(`Name of attribute ${n}`), name);
      type(`Type of attribute ${n}`, kind);
      change(screen.getByLabelText(`Value of attribute ${n}`), value);
    });
    press();
    await waitFor(() => {
      expect(api.publish).toHaveBeenCalledTimes(1);
    });
    const sent = vi.mocked(api.publish).mock.calls[0]?.[1];
    expect(sent).toEqual({
      topicArn: ARN,
      message,
      ...(structure === undefined ? {} : { structure }),
      attributes: [
        { name: 's', type: 'String', value: 'text' },
        { name: 'n', type: 'Number', value: '12.5' },
        { name: 'l', type: 'String.Array', value: '["a",\n 1' },
        { name: 'b', type: 'Binary', value: new Uint8Array([0, 255, 16]) },
      ],
    });
    expect(Object.keys(sent ?? {}).includes('structure')).toBe(structure !== undefined);
    await waitFor(() => {
      expect(result()).toContain('Published');
    });
  });
});

describe('a batch (issue 546, R3)', () => {
  it('entries added and removed keep their own input and messages; a fault anywhere sends nothing', () => {
    openBatch(['a', 'b', 'c']);
    expect(document.activeElement).not.toBe(document.body);
    fireEvent.click(entry(2).getByRole('button', { name: 'Remove entry 2' }));
    expect(screen.queryByRole('group', { name: 'Entry 3' })).toBeNull();
    expect(box(1, 'Message')).toHaveValue('a');
    expect(box(2, 'Entry ID')).toHaveValue('c');
    expect(document.activeElement).toBe(box(2, 'Entry ID'));

    change(box(2, 'Entry ID'), 'a');
    change(box(2, 'Message'), '');
    fireEvent.click(entry(2).getByRole('button', { name: 'Add attribute' }));
    change(entry(2).getByLabelText('Name of attribute 1 of entry 2'), 'raw');
    type('Type of attribute 1 of entry 2', 'Binary');
    change(entry(2).getByLabelText('Value of attribute 1 of entry 2'), 'no!');
    pressBatch();
    for (const message of ['This ID is already used.', 'Enter a message.', 'Enter a valid base64 value.']) {
      expect(entry(2).getByText(message)).toBeInTheDocument();
      expect(entry(1).queryByText(message)).toBeNull();
    }
    expect(document.activeElement).toBe(box(2, 'Entry ID'));

    fireEvent.click(entry(2).getByRole('button', { name: 'Remove entry 2' }));
    fireEvent.click(entry(1).getByRole('button', { name: 'Remove entry 1' }));
    pressBatch();
    expect(screen.getByText('Add at least one entry.')).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent('Add entry');
    expect(api.publishBatch).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('an entry at fault removed, another added in its place → no message of the removed one until the next submit', () => {
    const wrapped = (n: number) => createWrapper(screen.getByRole('group', { name: `Entry ${String(n)}` }));
    const errors = (n: number) =>
      wrapped(n)
        .findAllFormFields()
        .flatMap((field) => {
          const error = field.findError();
          return error === null ? [] : [[text(field.findLabel()?.getElement()), text(error.getElement())]];
        });
    const empty = [
      ['Entry ID', 'Enter an entry ID.'],
      ['Message', 'Enter a message.'],
    ];
    openBatch(['', '']);
    pressBatch();
    expect(errors(1)).toEqual(empty);
    expect(errors(2)).toEqual(empty);

    wrapped(2).findContainer()?.findHeader()?.findButton()?.click();
    expect(screen.queryByRole('group', { name: 'Entry 2' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
    expect(errors(1)).toEqual(empty);
    expect(errors(2)).toEqual([]);

    pressBatch();
    expect(errors(2)).toEqual(empty);
    expect(api.publishBatch).not.toHaveBeenCalled();
  });

  it('submitted → one request with the entries in order, each with its own body, subject and attributes', async () => {
    vi.mocked(api.publishBatch).mockResolvedValue({ successful: [], failed: [] });
    openBatch(['b', 'a']);
    fireEvent.click(entry(1).getByRole('radio', { name: /^JSON by protocol/ }));
    change(box(1, 'Message'), '{"default":"d"}');
    change(box(2, 'Subject - optional'), 'Hi');
    for (const [n, kind, value] of [
      [1, 'Binary', 'AP8Q'],
      [2, 'String.Array', '[1]'],
    ] as const) {
      const of = `attribute 1 of entry ${String(n)}`;
      fireEvent.click(entry(n).getByRole('button', { name: 'Add attribute' }));
      change(entry(n).getByLabelText(`Name of ${of}`), 'x');
      type(`Type of ${of}`, kind);
      change(entry(n).getByLabelText(`Value of ${of}`), value);
    }
    expect(entry(1).queryByRole('textbox', { name: 'Message group ID' })).toBeNull();
    pressBatch();
    await waitFor(() => {
      expect(result()).toContain('0 successful, 0 failed, 2 without a result');
    });
    expect(vi.mocked(api.publishBatch).mock.calls.map((call) => call[1])).toEqual([
      {
        topicArn: ARN,
        entries: [
          {
            id: 'b',
            message: '{"default":"d"}',
            structure: 'json',
            attributes: [{ name: 'x', type: 'Binary', value: new Uint8Array([0, 255, 16]) }],
          },
          {
            id: 'a',
            message: 'a',
            subject: 'Hi',
            attributes: [{ name: 'x', type: 'String.Array', value: '[1]' }],
          },
        ],
      },
    ]);
  });

  it('on a FIFO topic → a group ID and a deduplication ID for each entry', async () => {
    vi.mocked(api.publishBatch).mockResolvedValue({ successful: [], failed: [] });
    openBatch(['a', 'b'], { arn: FIFO_ARN, fifo: true });
    change(box(1, 'Message group ID'), 'g1');
    change(box(1, 'Message deduplication ID'), 'd1');
    pressBatch();
    expect(entry(1).queryByText('Enter a message group ID.')).toBeNull();
    expect(entry(2).getByText('Enter a message group ID.')).toBeInTheDocument();
    expect(entry(2).getByText('Enter a message deduplication ID.')).toBeInTheDocument();
    expect(api.publishBatch).not.toHaveBeenCalled();
    change(box(2, 'Message group ID'), 'g2');
    change(box(2, 'Message deduplication ID'), 'd2');
    pressBatch();
    await waitFor(() => {
      expect(vi.mocked(api.publishBatch).mock.calls[0]?.[1].entries).toEqual([
        { id: 'a', message: 'a', groupId: 'g1', deduplicationId: 'd1' },
        { id: 'b', message: 'b', groupId: 'g2', deduplicationId: 'd2' },
      ]);
    });
  });

  it('a mixed answer in another order → each entry’s own outcome, in the submitted order and by the submitted ID', async () => {
    vi.mocked(api.publishBatch).mockResolvedValue({
      successful: [
        { id: 'c', messageId: 'm-c' },
        { id: 'a', messageId: 'm-a' },
      ],
      failed: [
        { id: 'd', code: 'InternalError', message: 'broke', senderFault: false },
        { id: 'b', code: 'InvalidParameter', message: 'no default', senderFault: true },
      ],
    });
    openBatch(['a', 'b', 'c', 'd']);
    pressBatch();
    await waitFor(() => {
      expect(result()).toContain('2 successful, 2 failed');
    });
    change(box(1, 'Entry ID'), 'renamed');
    expect(
      screen.getAllByRole('group', { name: /^Result of entry/ }).map((group) => group.getAttribute('aria-label')),
    ).toEqual(['a', 'b', 'c', 'd'].map((id) => `Result of entry ${id}`));
    expect(outcome('a')).toEqual({ 'Entry ID': 'a', 'Message ID': 'm-a' });
    expect(outcome('b')).toEqual({
      'Entry ID': 'b',
      Code: 'InvalidParameter',
      Message: 'no default',
      'Sender fault': 'Yes',
    });
    expect(outcome('c')).toEqual({ 'Entry ID': 'c', 'Message ID': 'm-c' });
    expect(outcome('d')).toEqual({ 'Entry ID': 'd', Code: 'InternalError', Message: 'broke', 'Sender fault': 'No' });
    expect(within(screen.getByRole('group', { name: 'Result of entry b' })).queryByText('Published')).toBeNull();
    expect(api.listSubscriptions).not.toHaveBeenCalled();
  });

  it('every entry failed → "Published" nowhere', async () => {
    vi.mocked(api.publishBatch).mockResolvedValue({
      successful: [],
      failed: [
        { id: 'a', code: 'InvalidParameter', senderFault: true },
        { id: 'b', code: 'InvalidParameter', senderFault: true },
      ],
    });
    openBatch(['a', 'b']);
    pressBatch();
    await waitFor(() => {
      expect(result()).toContain('0 successful, 2 failed');
    });
    expect(screen.queryByText('Published')).toBeNull();
    expect(result()).not.toContain('accepted');
  });

  it('every entry accepted under one message ID → each result kept, the sequence number where there is one', async () => {
    vi.mocked(api.publishBatch).mockResolvedValue({
      successful: [
        { id: 'a', messageId: 'same', sequenceNumber: '1' },
        { id: 'b', messageId: 'same' },
      ],
      failed: [],
    });
    openBatch(['a', 'b']);
    pressBatch();
    await waitFor(() => {
      expect(result()).toContain('2 successful, 0 failed');
    });
    expect(outcome('a')).toEqual({ 'Entry ID': 'a', 'Message ID': 'same', 'Sequence number': '1' });
    expect(outcome('b')).toEqual({ 'Entry ID': 'b', 'Message ID': 'same' });
  });

  it('refused as a whole → the code and message for the batch alone, the entries kept; sent once while pending', async () => {
    vi.mocked(api.publishBatch).mockResolvedValueOnce({ successful: [{ id: 'a', messageId: 'm-a' }], failed: [] });
    openBatch(['a']);
    pressBatch();
    await waitFor(() => {
      expect(result()).toContain('1 successful, 0 failed');
    });
    const answer = hold<api.BatchAnswer>();
    vi.mocked(api.publishBatch).mockReturnValueOnce(answer.promise);
    pressBatch();
    const button = await screen.findByRole('button', { name: 'Publishing batch' });
    pressBatch();
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    choose(/^One message(?! for)/);
    typeInto('Message', 'another');
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    choose(/^Batch of messages/);
    answer.reject(
      new RequestError({
        kind: 'other',
        operation: 'PublishBatch',
        code: 'ParameterValueInvalid',
        message: 'Could not cast message attribute n value to number.',
      }),
    );
    await waitFor(() => {
      expect(result()).toContain('The batch was not published');
    });
    expect(result()).toContain('ParameterValueInvalid: Could not cast message attribute n value to number.');
    expect(screen.queryByRole('group', { name: /^Result of entry/ })).toBeNull();
    expect(box(1, 'Entry ID')).toHaveValue('a');
    expect(box(1, 'Message')).toHaveValue('a');
    expect(api.publishBatch).toHaveBeenCalledTimes(2);
    expect(api.publish).not.toHaveBeenCalled();
  });
});

describe('the sequence number (issue 546, R4)', () => {
  const taken = vi.fn<(value: string) => Promise<void>>();
  beforeEach(() => {
    taken.mockReset();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: taken } });
  });

  async function published(kind: 'single' | 'batch', sequenceNumber?: string) {
    const answer = { messageId: 'm-1', ...(sequenceNumber === undefined ? {} : { sequenceNumber }) };
    vi.mocked(api.publish).mockResolvedValue(answer);
    vi.mocked(api.publishBatch).mockResolvedValue({ successful: [{ id: 'a', ...answer }], failed: [] });
    if (kind === 'batch') {
      openBatch(['a']);
      pressBatch();
    } else {
      open();
      typeInto('Message', 'x');
      press();
    }
    await waitFor(() => {
      expect(result()).toContain('Published');
    });
  }

  it.each(['single', 'batch'] as const)('%s → copied exactly, and said so or that it could not be', async (kind) => {
    await published(kind, '10000000000000000001');
    taken.mockResolvedValueOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Copy sequence number' }));
    expect(await screen.findByText('Sequence number copied')).toBeInTheDocument();
    expect(taken.mock.calls).toEqual([['10000000000000000001']]);
    taken.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy sequence number' }));
    expect(await screen.findByText('Sequence number could not be copied')).toBeInTheDocument();
  });

  it.each(['single', 'batch'] as const)('%s without one → no control', async (kind) => {
    await published(kind);
    expect(screen.queryByRole('button', { name: 'Copy sequence number' })).toBeNull();
    expect(result()).not.toContain('Sequence number');
  });
});

describe('the subscriptions read after publishing (issue 546, R4)', () => {
  const TITLE = 'Subscriptions read after publishing';
  const MORE = 'More subscriptions are on the Subscriptions tab.';
  const queue = 'arn:aws:sqs:us-east-1:000000000000:inbox';
  const fn = 'arn:aws:lambda:us-east-1:000000000000:function:printer';
  const page = (nextToken?: string): api.SubscriptionPage => ({
    subscriptions: [
      { protocol: 'sqs', endpoint: queue, arn: `${ARN}:1`, pending: false },
      { protocol: 'lambda', endpoint: fn, arn: `${ARN}:2`, pending: false },
      { protocol: 'email', endpoint: 'dev@example.com', arn: api.PENDING_CONFIRMATION, pending: true },
    ],
    ...(nextToken === undefined ? {} : { nextToken }),
  });
  const rows = () =>
    (PAGE.findTable()?.findRows() ?? []).map((row) => row.findAll('td, th').map((cell) => text(cell.getElement())));

  async function publishOne() {
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    typeInto('Message', 'x');
    press();
    await waitFor(() => {
      expect(result()).toContain('Published');
    });
  }

  it.each([undefined, 'next'])('with the token %s → the rows as read, their links and deliveries', async (token) => {
    vi.mocked(api.listSubscriptions).mockResolvedValue(page(token));
    vi.mocked(api.readDelivery).mockImplementation((_, target) =>
      Promise.resolve(target.protocol === 'sqs' ? { kind: 'allowed' } : { kind: 'none' }),
    );
    await publishOne();
    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
    await waitFor(() => {
      expect(rows()).toEqual([
        ['sqs', queue, 'Confirmed', 'Allowed'],
        ['lambda', fn, 'Confirmed', 'No permission'],
        ['email', 'dev@example.com', 'Pending confirmation', '-'],
      ]);
    });
    expect(screen.getByRole('link', { name: queue })).toHaveAttribute('href', '/aws/sqs/queues/queue/inbox');
    expect(screen.getByRole('link', { name: fn })).toHaveAttribute('href', expect.stringMatching(/printer$/));
    expect(screen.queryByRole('link', { name: 'dev@example.com' })).toBeNull();
    expect(screen.queryByText(MORE) !== null).toBe(token !== undefined);
    expect(vi.mocked(api.listSubscriptions).mock.calls.map((call) => call.slice(0, 3))).toEqual([
      [ENGINE, ARN, undefined],
    ]);
  });

  it('none → its sentence, no table and no hint', async () => {
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    await publishOne();
    await screen.findByText('This topic has no subscriptions, so the message was delivered nowhere.');
    expect(PAGE.findTable()).toBeNull();
    expect(screen.queryByText(MORE)).toBeNull();
  });

  it('a failed read → its reason and no rows; "Retry" reads again and publishes nothing', async () => {
    vi.mocked(api.listSubscriptions).mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: 'ListSubscriptionsByTopic', code: 'InternalError', message: 'no' }),
    );
    await publishOne();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(result()).toContain('InternalError: no');
    expect(result()).toContain('m-1');
    expect(PAGE.findTable()).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => {
      expect(rows()).toEqual([['sqs', queue, 'Confirmed', 'Allowed']]);
    });
    expect(api.listSubscriptions).toHaveBeenCalledTimes(2);
    expect(api.publish).toHaveBeenCalledTimes(1);
  });

  it('a read answered 501 → "Retry" shown and unavailable with the operation, no second read', async () => {
    vi.mocked(api.listSubscriptions).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'ListSubscriptionsByTopic' }),
    );
    await publishOne();
    const retry = () =>
      PAGE.findAllContainers()
        .find((each) => text(each.findHeader()?.getElement()) === 'Result')
        ?.findContent()
        .findAllButtons()
        .find((each) => text(each.findTextRegion()?.getElement()) === 'Retry');
    await waitFor(() => {
      expect(retry()).toBeDefined();
    });
    expect(retry()?.isDisabled()).toBe(true);
    retry()?.focus();
    expect(text(retry()?.findDisabledReason()?.getElement())).toBe(
      'Not implemented by the emulator: ListSubscriptionsByTopic.',
    );
    expect(result()).toContain(
      'The emulator answered 501 Not Implemented for ListSubscriptionsByTopic, so Studio cannot show the subscription list.',
    );
    expect(result()).toContain('m-1');
    retry()?.click();
    fireEvent.click(screen.getByRole('button', { name: 'Other tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Other tab' }));
    expect(retry()?.isDisabled()).toBe(true);
    expect(api.listSubscriptions).toHaveBeenCalledTimes(1);
    expect(api.publish).toHaveBeenCalledTimes(1);
  });

  it('a refused publish after an accepted one → the refusal alone, no rows and no read', async () => {
    await publishOne();
    await waitFor(() => {
      expect(rows()).toHaveLength(1);
    });
    vi.mocked(api.publish).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'Publish', code: 'NotFound', message: 'gone' }),
    );
    press();
    await waitFor(() => {
      expect(result()).toContain('NotFound: gone');
    });
    expect(PAGE.findTable()).toBeNull();
    expect(result()).not.toContain('m-1');
    expect(api.listSubscriptions).toHaveBeenCalledTimes(1);
  });
});

describe('a publish that is refused or not answered (issue 546)', () => {
  const failures: [string, (operation: string) => RequestFailure, (operation: string) => string][] = [
    [
      'denied',
      (operation) => ({ kind: 'access-denied', operation, message: 'not for you' }),
      (operation) => `Access denied${operation} was refused: not for you`,
    ],
    [
      'not implemented',
      (operation) => ({ kind: 'not-implemented', operation }),
      (operation) => `Not implemented by the emulatorThe emulator answered 501 Not Implemented for ${operation}.`,
    ],
    [
      'the engine silent',
      (operation) => ({ kind: 'engine-did-not-answer', operation }),
      () => `The EmuForge engine at ${ENGINE} did not answer`,
    ],
    [
      'the emulator silent',
      (operation) => ({ kind: 'emulator-did-not-answer', operation, message: 'connection refused' }),
      () => 'The emulator did not answerconnection refused',
    ],
  ];
  const cases = failures.flatMap(([kind, failure, words]) =>
    (['Publish', 'PublishBatch'] as const).map((operation) => ({ kind, operation, failure, words })),
  );

  it.each(cases)('$operation, $kind → its words; the action unavailable only after a 501', async (each) => {
    const { operation, failure, words } = each;
    const refusal = new RequestError(failure(operation));
    vi.mocked(api.publish).mockRejectedValue(refusal);
    vi.mocked(api.publishBatch).mockRejectedValue(refusal);
    const name = operation === 'Publish' ? 'Publish' : 'Publish batch';
    if (operation === 'Publish') {
      open();
      typeInto('Message', 'x');
      press();
    } else {
      openBatch(['a']);
      pressBatch();
    }
    await waitFor(() => {
      expect(result()).toContain(words(operation));
    });
    const button = screen.getByRole('button', { name });
    if (refusal.failure.kind === 'not-implemented') {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
      fireEvent.submit(button.closest('form') as HTMLFormElement);
    } else {
      expect(button).not.toHaveAttribute('aria-disabled', 'true');
      expect(button).toBeEnabled();
    }
    expect(vi.mocked(api.publish).mock.calls.length + vi.mocked(api.publishBatch).mock.calls.length).toBe(1);
  });
});

describe('what the result and the message field say of the protocols (issue 546, final review)', () => {
  const CHECKED = 'Amazon SQS and AWS Lambda subscriptions';
  const UNCHECKED = 'Studio does not check their delivery and shows "-" on the Subscriptions tab.';

  it.each([
    [
      'a message',
      'The emulator accepted the message. A subscription receives it only if the policy of its queue or function allows this topic; Delivery on the Subscriptions tab says which do.',
    ],
    [
      'a batch',
      'The emulator accepted the published entries. A subscription receives them only if the policy of its queue or function allows this topic; Delivery on the Subscriptions tab says which do.',
    ],
  ])('%s → the policy is said of SQS and Lambda alone, the others as not checked', async (kind, sentence) => {
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    vi.mocked(api.publishBatch).mockResolvedValue({ successful: [{ id: 'a', messageId: 'm-1' }], failed: [] });
    if (kind === 'a batch') {
      openBatch(['a']);
      pressBatch();
    } else {
      open();
      typeInto('Message', 'x');
      press();
    }
    const policy = await screen.findByText(sentence);
    expect(text(policy.parentElement)).toBe(`${CHECKED}${sentence}`);
    expect(text(screen.getByText(UNCHECKED).parentElement)).toBe(`Other protocols${UNCHECKED}`);
  });

  it('no subscriptions → nothing about a policy or a protocol', async () => {
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    typeInto('Message', 'x');
    press();
    await screen.findByText('This topic has no subscriptions, so the message was delivered nowhere.');
    expect(result()).not.toContain(CHECKED);
    expect(result()).not.toContain('Other protocols');
  });

  it('JSON by protocol → "default" is said to be required and the others optional, with an example', () => {
    open();
    const message = () => fieldByLabel('Message')?.getElement().querySelector('textarea');
    expect(message()?.placeholder).toBe('');
    choose(/^JSON by protocol/);
    expect(text(fieldByLabel('Message')?.findDescription()?.getElement())).toBe(
      'Enter a JSON object. "default" is required: it is the body for every protocol without its own. Keys named after a protocol, such as "sqs" or "email", are optional overrides. The text is sent as entered.',
    );
    expect(Object.keys(JSON.parse(message()?.placeholder ?? '') as object)).toEqual(['default', 'sqs']);
    expect(message()).toHaveValue('');
  });

  it('a batch entry’s result → its Entry ID comes first, its status right after, then its details', async () => {
    vi.mocked(api.publishBatch).mockResolvedValue({
      successful: [{ id: 'a', messageId: 'm-a', sequenceNumber: '1' }],
      failed: [{ id: 'b', code: 'InvalidParameter', senderFault: true }],
    });
    openBatch(['a', 'b']);
    pressBatch();
    const group = await screen.findByRole('group', { name: 'Result of entry a' });
    expect(text(group)).toMatch(/^Entry IDaPublishedMessage IDm-a.*Sequence number1/);
    expect(text(screen.getByRole('group', { name: 'Result of entry b' }))).toBe(
      'Entry IDbFailedCodeInvalidParameterMessage-Sender faultYes',
    );
  });

  it('a narrow view → each row says its status and delivery under its endpoint', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: /width </.test(query),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const queue = ONE_SUBSCRIPTION.subscriptions[0]?.endpoint ?? '';
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [
        ...ONE_SUBSCRIPTION.subscriptions,
        { protocol: 'email', endpoint: 'dev@example.com', arn: api.PENDING_CONFIRMATION, pending: true },
      ],
    });
    vi.mocked(api.readDelivery).mockResolvedValue({ kind: 'none' });
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    open();
    typeInto('Message', 'x');
    press();
    await waitFor(() => {
      const table = PAGE.findTable();
      expect(table?.findColumnHeaders().map((cell) => text(cell.getElement()))).toEqual(['Protocol', 'Endpoint']);
      expect(table?.findRows().map((row) => row.findAll('td, th').map((cell) => text(cell.getElement())))).toEqual([
        ['sqs', `${queue}StatusConfirmedDeliveryNo permission`],
        ['email', 'dev@example.comStatusPending confirmationDelivery-'],
      ]);
    });
    expect(screen.getByRole('link', { name: queue })).toHaveAttribute('href', '/aws/sqs/queues/queue/inbox');
  });
});
