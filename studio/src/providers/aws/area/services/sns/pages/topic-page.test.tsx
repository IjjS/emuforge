import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';
import type { PublishTabProps } from '../components/publish-tab';
import type { SubscriptionsTabProps } from '../components/subscriptions-tab';
import type { PublishForm } from '../publish-form';
import { useTopicListing } from '../queries';

// S3 rendered inside the area's layout, with the calls of `api.ts` answered by the case and its two tabs replaced by
// stand-ins that record what the page hands them (`api.test.ts` proves the calls against a fake engine).

function hold<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  return { promise, resolve, reject };
}

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return {
    ...real,
    getTopic: vi.fn(),
    deleteTopic: vi.fn(),
    listTopics: vi.fn(),
    setSubscriptionSetting: vi.fn(),
    confirmSubscription: vi.fn(),
    listSubscriptions: vi.fn(),
    getSubscriptionSettings: vi.fn(),
    publish: vi.fn(),
    publishBatch: vi.fn(),
    readDelivery: vi.fn(),
    listTopicTags: vi.fn(),
    setTopicSetting: vi.fn(),
    tagTopic: vi.fn(),
    untagTopic: vi.fn(),
  };
});

/** The case renders the real tab in the stand-in's place. */
const shown = { realSubscriptions: false, realPublish: false };

const handed: { subscriptions?: SubscriptionsTabProps; publish?: PublishTabProps } = {};

const TYPED: PublishForm = {
  message: 'kept message',
  subject: 'kept subject',
  attributes: [{ name: 'color', type: 'String', value: 'red' }],
  groupId: '',
  deduplicationId: '',
};

vi.mock('../components/subscriptions-tab', async (importOriginal) => {
  const real = await importOriginal<typeof import('../components/subscriptions-tab')>();
  return {
    SubscriptionsTab: (props: SubscriptionsTabProps) => {
      handed.subscriptions = props;
      if (shown.realSubscriptions) {
        return <real.SubscriptionsTab {...props} />;
      }
      return (
        <div data-testid="stand-in-subscriptions">
          <button
            type="button"
            onClick={() => {
              void props.onSaveSetting(`${ARN}:subscription`, { name: 'RawMessageDelivery', value: 'true' });
            }}
          >
            Stand-in save subscription settings
          </button>
        </div>
      );
    },
  };
});

vi.mock('../components/publish-tab', async (importOriginal) => {
  const real = await importOriginal<typeof import('../components/publish-tab')>();
  return {
    PublishTab: (props: PublishTabProps) => {
      handed.publish = props;
      if (shown.realPublish) {
        return <real.PublishTab {...props} />;
      }
      return (
        <div data-testid="stand-in-publish">
          <button
            type="button"
            onClick={() => {
              props.onFormChange(TYPED);
              props.onResultChange({ kind: 'published', published: { messageId: 'm-1' } });
            }}
          >
            Stand-in publish
          </button>
        </div>
      );
    },
  };
});

const ARN = 'arn:aws:sns:us-east-1:000000000000:orders';
const FIFO_ARN = 'arn:aws:sns:us-east-1:000000000000:jobs.fifo';
const pathOf = (arn: string) => `/aws/sns/topics/topic/${encodeURIComponent(arn)}`;

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.

class Connection {
  value: AreaConnection = { result: undefined, engineOrigin: undefined };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = () => this.value;

  set(result: CheckResult | undefined) {
    this.value = { ...this.value, result };
    act(() => {
      for (const listener of this.listeners) {
        listener();
      }
    });
  }
}

const EMULATOR = { port: 9309, endpoint: 'https://127.0.0.1:9309' };
const connectedResult = (): CheckResult => ({ kind: 'connected', checkedAt: Date.now(), emulator: EMULATOR });
const notStartedResult = (): CheckResult => ({
  kind: 'emulator-unreachable',
  checkedAt: Date.now(),
  emulator: EMULATOR,
  reason: 'not_started',
  message: '',
});

let connection: Connection;
const ENGINE = 'http://127.0.0.1:8309';

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  const current = useSyncExternalStore(connection.subscribe, connection.get);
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
      connection={current}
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', matchMedia);
  connection = new Connection();
  connection.value = { result: connectedResult(), engineOrigin: ENGINE };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function TopicsListObserver() {
  const listing = useTopicListing(ENGINE);
  return <output>{listing.items?.join(', ')}</output>;
}

function open(path: string, observeList = false) {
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
      {observeList && <TopicsListObserver />}
    </QueryClientProvider>,
  );
  return router;
}

function standard(changes: Partial<api.Topic> = {}): api.TopicRead {
  return {
    found: true,
    topic: {
      arn: ARN,
      displayName: 'Orders',
      fifo: false,
      contentBasedDeduplication: false,
      confirmed: 2,
      pending: 1,
      ...changes,
    },
  };
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** "Topic details" as label → value. */
function details(): Record<string, string> {
  const pairs = PAGE.findKeyValuePairs();
  expect(pairs).not.toBeNull();
  const result: Record<string, string> = {};
  for (const item of pairs?.findItems() ?? []) {
    result[text(item.findLabel()?.getElement())] = text(item.findValue()?.getElement());
  }
  return result;
}

/** The page's own controls: the actions of its header, "Refresh" first, and what stands below the header. */
const pageActions = () => PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions();
const pageContent = () => PAGE.findContentLayout()?.findContent();
const tabContent = () => PAGE.findTabs()?.findTabContent();

function activeTab(): string {
  return text(PAGE.findTabs()?.findActiveTab()?.getElement());
}

async function loaded() {
  await waitFor(() => {
    expect(screen.getByText('Topic details')).toBeInTheDocument();
  });
}

describe("a topic's page", () => {
  beforeEach(() => {
    delete handed.subscriptions;
    delete handed.publish;
  });

  it('a standard topic → its name, the ARN with its copy control, the type, the display name, the counts; no deduplication', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    open(pathOf(ARN));
    await loaded();
    expect(screen.getByRole('heading', { level: 1, name: 'orders' })).toBeInTheDocument();
    expect(details()).toEqual({
      ARN: ARN,
      Type: 'Standard',
      'Display name': 'Orders',
      Subscriptions: '2 confirmed, 1 pending',
    });
    expect(screen.getByRole('button', { name: 'Copy ARN' })).toBeInTheDocument();
    expect(vi.mocked(api.getTopic).mock.calls[0]?.[1]).toBe(ARN);
  });

  it('an empty display name → "-"; a FIFO topic → "FIFO" and "Content-based deduplication" On or Off', async () => {
    vi.mocked(api.getTopic).mockResolvedValue({
      found: true,
      topic: { arn: FIFO_ARN, fifo: true, contentBasedDeduplication: true, confirmed: 0, pending: 0 },
    });
    open(pathOf(FIFO_ARN));
    await loaded();
    expect(details()).toEqual({
      ARN: FIFO_ARN,
      Type: 'FIFO',
      'Display name': '-',
      'Content-based deduplication': 'On',
      Subscriptions: '0 confirmed, 0 pending',
    });
  });

  it('content-based deduplication off → "Off"', async () => {
    vi.mocked(api.getTopic).mockResolvedValue({
      found: true,
      topic: { arn: FIFO_ARN, fifo: true, contentBasedDeduplication: false },
    });
    open(pathOf(FIFO_ARN));
    await loaded();
    expect(details()['Content-based deduplication']).toBe('Off');
  });

  it('a topic the emulator does not hold → "Topic not found" with "View topics", and no tabs', async () => {
    vi.mocked(api.getTopic).mockResolvedValue({ found: false });
    vi.mocked(api.listTopics).mockResolvedValue({ arns: [] });
    const router = open(pathOf(ARN));
    await waitFor(() => {
      expect(screen.getByText('Topic not found')).toBeInTheDocument();
    });
    expect(screen.getByText('The emulator holds no topic with this ARN.')).toBeInTheDocument();
    expect(PAGE.findTabs()).toBeNull();
    expect(screen.queryByText('Topic details')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'View topics' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sns/topics');
    });
  });

  const failures: [string, RequestFailure, RegExp, boolean?][] = [
    [
      'a refused ARN',
      {
        kind: 'other',
        operation: 'GetTopicAttributes',
        code: 'InvalidParameter',
        message: 'Invalid parameter: TopicArn',
      },
      /InvalidParameter.*Invalid parameter: TopicArn/,
    ],
    ['access denied', { kind: 'access-denied', operation: 'GetTopicAttributes', message: 'no' }, /Access denied/],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'GetTopicAttributes', message: 'slow' },
      /The emulator did not answer/,
    ],
    [
      'the engine not answering',
      { kind: 'engine-did-not-answer', operation: 'GetTopicAttributes' },
      /engine at .* did not answer/,
    ],
    ['not connected', { kind: 'other', operation: 'GetTopicAttributes', code: 'X' }, /Not started on port/, true],
  ];
  for (const [kind, failure, shown, down] of failures) {
    it(`${kind} → its failure state with "Retry"`, async () => {
      if (down === true) {
        connection.value = { result: notStartedResult(), engineOrigin: ENGINE };
      }
      vi.mocked(api.getTopic).mockRejectedValue(new RequestError(failure));
      open(pathOf('nope'));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      });
      expect(text(document.querySelector('main') ?? document.body)).toMatch(shown);
      vi.mocked(api.getTopic).mockResolvedValue(standard());
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await loaded();
    });
  }

  it.each([
    ['Subscriptions', 'the first read'],
    ['Subscriptions', 'a refresh'],
    ['Publish', 'the first read'],
    ['Publish', 'a refresh'],
  ])('on "%s", %s answered 501 → the operation named, "Refresh" unavailable, nothing read again', async (tab, when) => {
    const refresh = () => pageActions()?.findButton();
    if (when === 'a refresh') {
      vi.mocked(api.getTopic).mockResolvedValueOnce(standard());
    }
    vi.mocked(api.getTopic).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'GetTopicAttributes' }),
    );
    const router = open(`${pathOf(ARN)}?tab=${tab.toLowerCase()}`);
    if (when === 'a refresh') {
      await loaded();
      refresh()?.click();
    }
    const expectUnavailable = () =>
      waitFor(() => {
        const alert = pageContent()?.findAlert();
        expect(text(alert?.findHeader()?.getElement())).toBe('Not implemented by the emulator');
        expect(text(alert?.findContent().getElement())).toBe(
          'The emulator answered 501 Not Implemented for GetTopicAttributes.',
        );
      });
    await expectUnavailable();
    const calls = when === 'a refresh' ? 2 : 1;
    expect(refresh()?.isDisabled()).toBe(true);
    expect(pageContent()?.findAllButtons()).toHaveLength(0);
    refresh()?.click();
    connection.set(notStartedResult());
    connection.set(connectedResult());
    await expectUnavailable();
    await act(() => router.navigate(`${pathOf(ARN)}?tab=settings`));
    await expectUnavailable();
    expect(refresh()?.isDisabled()).toBe(true);
    expect(api.getTopic).toHaveBeenCalledTimes(calls);
  });

  it('no query → "Subscriptions"; ?tab=publish → "Publish"; choosing a tab changes the query alone', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    const router = open(`${pathOf(ARN)}?tab=publish`);
    await loaded();
    expect(activeTab()).toBe('Publish');
    expect(screen.getByTestId('stand-in-publish')).toBeInTheDocument();
    expect(handed.publish).toMatchObject({ topicArn: ARN, fifo: false, contentBasedDeduplication: false });
    const calls = vi.mocked(api.getTopic).mock.calls.length;

    fireEvent.click(screen.getByRole('tab', { name: 'Subscriptions' }));
    await waitFor(() => {
      expect(activeTab()).toBe('Subscriptions');
    });
    expect(router.state.location.pathname).toBe(pathOf(ARN));
    expect(router.state.location.search).toBe('');
    expect(handed.subscriptions).toMatchObject({ topicArn: ARN, topicName: 'orders' });
    expect(handed.subscriptions?.connection.engineOrigin).toBe(ENGINE);
    // The page stayed mounted: no second read of the topic.
    expect(vi.mocked(api.getTopic).mock.calls.length).toBe(calls);

    fireEvent.click(screen.getByRole('tab', { name: 'Publish' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=publish');
    });
  });

  it('any other value of tab → "Subscriptions"', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    open(`${pathOf(ARN)}?tab=other`);
    await loaded();
    expect(activeTab()).toBe('Subscriptions');
  });

  it('the publish form’s state and result handed to "Publish" are the ones it last set, after a visit to "Subscriptions"', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    open(`${pathOf(ARN)}?tab=publish`);
    await loaded();
    expect(handed.publish?.form).toEqual({
      message: '',
      subject: '',
      attributes: [],
      groupId: '',
      deduplicationId: '',
    });
    expect(handed.publish?.result).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Stand-in publish' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Subscriptions' }));
    await waitFor(() => {
      expect(screen.getByTestId('stand-in-subscriptions')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Publish' }));
    await waitFor(() => {
      expect(screen.getByTestId('stand-in-publish')).toBeInTheDocument();
    });
    expect(handed.publish?.form).toEqual(TYPED);
    expect(handed.publish?.result).toEqual({ kind: 'published', published: { messageId: 'm-1' } });
  });

  it('"Refresh" reads the topic again', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    open(pathOf(ARN));
    await loaded();
    vi.mocked(api.getTopic).mockResolvedValue(standard({ confirmed: 5 }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(details()['Subscriptions']).toBe('5 confirmed, 1 pending');
    });
    expect(vi.mocked(api.getTopic).mock.calls.length).toBe(2);
  });

  it('"Delete" confirmed → the topic is deleted and the topics list opens with "Deleted topic {name}"', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    vi.mocked(api.deleteTopic).mockResolvedValue();
    vi.mocked(api.listTopics).mockResolvedValue({ arns: [] });
    const router = open(pathOf(ARN));
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(text(dialog)).toContain('orders and its subscriptions are deleted from the local emulator.');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sns/topics');
    });
    await waitFor(() => {
      expect(screen.getByText('Deleted topic orders')).toBeInTheDocument();
    });
    expect(vi.mocked(api.deleteTopic).mock.calls[0]?.[1]).toBe(ARN);
  });

  it('a failed delete → the failure in the Flashbar; the page stays', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    vi.mocked(api.deleteTopic).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'DeleteTopic', code: 'InternalError', message: 'broke' }),
    );
    const router = open(pathOf(ARN));
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.getByText('Delete topic orders failed')).toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe(pathOf(ARN));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a deletion answered 501 → "Delete" shown and unavailable with the operation, no second request; "Refresh" still reads', async () => {
    vi.mocked(api.getTopic).mockResolvedValue(standard());
    vi.mocked(api.deleteTopic).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DeleteTopic' }),
    );
    open(pathOf(ARN));
    await loaded();
    const action = (index: number) =>
      PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findAllButtons()[index];
    const remove = () => action(1)?.getElement() as HTMLElement;
    fireEvent.click(remove());
    const dialog = await waitFor(() => {
      const modal = PAGE.findModal();
      expect(modal?.getElement()).toBeVisible();
      return modal;
    });
    fireEvent.change(dialog?.findContent().findInput()?.findNativeInput().getElement() as HTMLElement, {
      target: { value: 'delete' },
    });
    dialog?.findFooter()?.findAllButtons()[1]?.click();
    await waitFor(() => {
      expect(text(PAGE.findFlashbar()?.findItemsByType('info')[0]?.getElement())).toContain(
        'The emulator answered 501 Not Implemented for DeleteTopic.',
      );
    });
    expect(remove()).toHaveTextContent('Delete');
    expect(remove()).toHaveAttribute('aria-disabled', 'true');
    expect(remove()).toHaveAccessibleDescription('Not implemented by the emulator: DeleteTopic.');
    fireEvent.click(remove());
    expect(PAGE.findModal()).toBeNull();
    expect(api.deleteTopic).toHaveBeenCalledTimes(1);
    const reads = vi.mocked(api.getTopic).mock.calls.length;
    action(0)?.click();
    await waitFor(() => {
      expect(api.getTopic).toHaveBeenCalledTimes(reads + 1);
    });
  });
});

it('reports a successful settings write after a refresh finds the topic missing', async () => {
  const write = hold<undefined>();
  vi.mocked(api.setSubscriptionSetting).mockReturnValueOnce(write.promise);
  vi.mocked(api.getTopic).mockResolvedValueOnce(standard()).mockResolvedValueOnce({ found: false });
  open(pathOf(ARN));
  fireEvent.click(await screen.findByRole('button', { name: 'Stand-in save subscription settings' }));
  expect(api.setSubscriptionSetting).toHaveBeenCalledWith(
    ENGINE,
    `${ARN}:subscription`,
    { name: 'RawMessageDelivery', value: 'true' },
    expect.any(AbortSignal),
  );
  PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findButton()?.click();
  expect(await screen.findByText('Topic not found')).toBeVisible();
  expect(screen.queryByTestId('stand-in-subscriptions')).not.toBeInTheDocument();
  expect(vi.mocked(api.setSubscriptionSetting).mock.calls[0]?.[3].aborted).toBe(false);
  write.resolve(undefined);
  await waitFor(() => {
    const item = PAGE.findFlashbar()?.findItemsByType('success')[0];
    expect(item?.getElement()).toBeVisible();
    expect(item?.findHeader()?.getElement()).toHaveTextContent('Subscription settings updated');
    expect(item?.findContent()?.getElement()).toHaveTextContent(`${ARN}:subscription`);
  });
});

describe('confirming a subscription from a topic page (issue 546, R2)', () => {
  const CONFIRMED = `${ARN}:mail`;
  const SUCCESS = [`Confirmed subscription ${CONFIRMED}`];
  const row = (pending: boolean): api.Subscription => ({
    arn: pending ? api.PENDING_CONFIRMATION : CONFIRMED,
    protocol: 'email',
    endpoint: 'dev@example.com',
    pending,
  });
  const broke = (operation: string) =>
    new RequestError({ kind: 'other', operation, code: 'InternalError', message: 'it broke' });

  const successes = () =>
    (PAGE.findFlashbar()?.findItemsByType('success') ?? []).map((item) => text(item.findContent()?.getElement()));
  const status = () => text(PAGE.findTable()?.findBodyCell(1, 4)?.getElement());
  const dialog = () => PAGE.findModal();
  const token = () => dialog()?.findContent().findInput()?.findNativeInput().getElement() as HTMLInputElement;
  const submit = () => dialog()?.findFooter()?.findAllButtons()[1];
  const refusal = () => dialog()?.findContent().findAlert();

  beforeEach(() => {
    shown.realSubscriptions = true;
    vi.mocked(api.getTopic).mockReset();
    vi.mocked(api.listSubscriptions).mockReset();
    vi.mocked(api.confirmSubscription).mockReset();
    vi.mocked(api.getTopic).mockResolvedValueOnce(standard({ confirmed: 0, pending: 1 }));
    vi.mocked(api.listSubscriptions).mockResolvedValueOnce({ subscriptions: [row(true)] });
  });
  afterEach(() => {
    shown.realSubscriptions = false;
  });

  async function send() {
    open(pathOf(ARN));
    await waitFor(() => expect(status()).toBe('Pending confirmation'));
    const confirm = tabContent()?.findAlert()?.findActionSlot()?.findButton();
    expect(confirm?.getElement()).toHaveTextContent('Confirm subscription');
    confirm?.click();
    await waitFor(() => expect(token()).toBeVisible());
    fireEvent.change(token(), { target: { value: 'genuine' } });
    submit()?.click();
  }

  it.each(['counts first', 'list first'] as const)(
    'confirmed, %s → the result stays through both answers',
    async (order) => {
      const counts = hold<api.TopicRead>();
      const list = hold<api.SubscriptionPage>();
      vi.mocked(api.getTopic).mockReturnValue(counts.promise);
      vi.mocked(api.listSubscriptions).mockReturnValue(list.promise);
      vi.mocked(api.confirmSubscription).mockResolvedValue(CONFIRMED);
      await send();
      await waitFor(() => expect(successes()).toEqual(SUCCESS));
      // Neither answer is in: nothing shown is promoted by the write.
      expect(status()).toBe('Pending confirmation');
      const answers = {
        counts: async () => {
          counts.resolve(standard({ confirmed: 1, pending: 0 }));
          await waitFor(() => expect(details()['Subscriptions']).toBe('1 confirmed, 0 pending'));
        },
        list: async () => {
          list.resolve({ subscriptions: [row(false)] });
          await waitFor(() => expect(status()).toBe('Confirmed'));
        },
      };
      await (order === 'counts first' ? answers.counts() : answers.list());
      expect(successes()).toEqual(SUCCESS);
      await (order === 'counts first' ? answers.list() : answers.counts());
      expect(successes()).toEqual(SUCCESS);
      // What waits for a token goes, and "Confirm subscription" with it.
      expect(tabContent()?.findAlert()).toBeNull();
      expect(document.activeElement).toHaveAccessibleName('Refresh');
    },
  );

  it('confirmed, the topic gone when read again → the result stays above "Topic not found"', async () => {
    vi.mocked(api.getTopic).mockResolvedValue({ found: false });
    vi.mocked(api.listSubscriptions).mockRejectedValue(broke('ListSubscriptionsByTopic'));
    vi.mocked(api.confirmSubscription).mockResolvedValue(CONFIRMED);
    await send();
    expect(await screen.findByText('Topic not found')).toBeVisible();
    expect(successes()).toEqual(SUCCESS);
    expect(document.activeElement).toHaveAccessibleName('Refresh');
  });

  it.each(['the counts', 'the list'] as const)(
    'confirmed, %s refused when read again → its own "Retry", the result kept and nothing confirmed twice',
    async (which) => {
      if (which === 'the counts') {
        vi.mocked(api.getTopic).mockRejectedValueOnce(broke('GetTopicAttributes'));
      } else {
        vi.mocked(api.listSubscriptions).mockRejectedValueOnce(broke('ListSubscriptionsByTopic'));
      }
      vi.mocked(api.getTopic).mockResolvedValue(standard({ confirmed: 1, pending: 0 }));
      vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [row(false)] });
      vi.mocked(api.confirmSubscription).mockResolvedValue(CONFIRMED);
      await send();
      const failed = () => (which === 'the counts' ? pageContent() : PAGE.findTable()?.findEmptySlot());
      await waitFor(() => expect(text(failed()?.getElement())).toContain('InternalError: it broke'));
      expect(failed()?.findButton()?.getElement()).toHaveTextContent('Retry');
      expect(successes()).toEqual(SUCCESS);
      failed()?.findButton()?.click();
      await waitFor(() => expect(status()).toBe('Confirmed'));
      expect(details()['Subscriptions']).toBe('1 confirmed, 0 pending');
      expect(successes()).toEqual(SUCCESS);
      expect(api.confirmSubscription).toHaveBeenCalledTimes(1);
    },
  );

  it('the topic deleted before a genuine token is sent → the code and message, the token kept; read again → "Topic not found", nothing resent', async () => {
    vi.mocked(api.confirmSubscription).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'ConfirmSubscription',
        code: 'NotFound',
        message: 'Topic does not exist',
      }),
    );
    await send();
    await waitFor(() => expect(text(refusal()?.getElement())).toContain('NotFound: Topic does not exist'));
    expect(token()).toHaveValue('genuine');
    expect(token().readOnly).toBe(false);
    expect(successes()).toEqual([]);
    expect(api.getTopic).toHaveBeenCalledTimes(1);

    // A read that fails says so and keeps the token as well.
    vi.mocked(api.getTopic).mockRejectedValueOnce(broke('GetTopicAttributes')).mockResolvedValue({ found: false });
    const readAgain = () => refusal()?.findActionSlot()?.findButton();
    expect(text(readAgain()?.getElement())).toBe('Read topic again');
    readAgain()?.click();
    await waitFor(() => expect(text(refusal()?.getElement())).toContain('The topic could not be read'));
    expect(token()).toHaveValue('genuine');

    readAgain()?.click();
    expect(await screen.findByText('Topic not found')).toBeVisible();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toHaveAccessibleName('Refresh');
    expect(successes()).toEqual([]);
    expect(api.confirmSubscription).toHaveBeenCalledTimes(1);
  });
});

describe('Settings on a topic page', () => {
  const settingsPath = `${pathOf(ARN)}?tab=settings`;
  const policy = '{\n  "Statement": []\n}';
  const fixtureTag = { key: 'color', value: 'red' };
  const topicContent = () => PAGE.findContentLayout()?.findContent();
  const settingsContent = () => (activeTab() === 'Settings' ? PAGE.findTabs()?.findTabContent() : null);
  const settingsHeading = (label: string) =>
    settingsContent()
      ?.findAllHeaders()
      .map((header) => header.findHeadingText())
      .find((heading) => text(heading.getElement()) === label)
      ?.getElement();

  const refreshButton = () => {
    const button = PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findButton()?.getElement();
    if (!button) {
      throw new Error('Missing topic Refresh button');
    }
    return button;
  };

  const unavailable = (operation: string) => new RequestError({ kind: 'not-implemented', operation });
  const expectUnavailable = (operation: string) =>
    waitFor(() => {
      const scope = operation === 'GetTopicAttributes' ? topicContent() : settingsContent();
      const explanation = `The emulator answered 501 Not Implemented for ${operation}.`;
      const alert = scope?.findAllAlerts().find((item) => text(item.findContent().getElement()) === explanation);
      expect(alert?.getElement()).toBeVisible();
      expect(alert?.findHeader()?.getElement()).toBeVisible();
      expect(alert?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
      expect(alert?.findContent().getElement()).toBeVisible();
      expect(alert?.findContent().getElement()).toHaveTextContent(explanation);
    });

  const colorTagCell = () =>
    waitFor(() => {
      const table = settingsContent()?.findTable();
      const cell = table?.findBodyCell(1, 1);
      if (!cell) {
        throw new Error('Missing the tag cell');
      }
      expect(table?.findRows()).toHaveLength(1);
      expect(within(cell.getElement()).getByText('color')).toBeVisible();
      return cell;
    });

  const expectLoadingTopic = () =>
    waitFor(() => {
      const status = topicContent()
        ?.findAllStatusIndicators()
        .find((indicator) => text(indicator.getElement()) === 'Loading topic');
      expect(status?.getElement()).toBeVisible();
      expect(settingsContent()).toBeNull();
    });

  async function tagRemovalModal() {
    return waitFor(() => {
      const modal = PAGE.findModal();
      if (!modal) {
        throw new Error('Missing the tag removal modal');
      }
      expect(modal.getElement()).toBeVisible();
      expect(modal.findHeader().getElement()).toHaveTextContent('Remove tag');
      return modal;
    });
  }

  function removalControls(modal: Awaited<ReturnType<typeof tagRemovalModal>>) {
    const confirmation = modal.findContent().findInput()?.findNativeInput().getElement();
    const remove = modal.findFooter()?.findAllButtons()[1]?.getElement();
    if (!confirmation || !remove) {
      throw new Error('Missing tag removal controls');
    }
    expect(remove).toHaveTextContent('Remove');
    return { confirmation, remove };
  }

  beforeEach(() => {
    vi.mocked(api.getTopic).mockReset().mockResolvedValue(standard({ policy }));
    vi.mocked(api.listTopicTags).mockReset().mockResolvedValue([fixtureTag]);
    vi.mocked(api.listTopics)
      .mockReset()
      .mockResolvedValue({ arns: [ARN] });
    vi.mocked(api.setTopicSetting).mockReset().mockResolvedValue();
    vi.mocked(api.tagTopic).mockReset().mockResolvedValue();
    vi.mocked(api.untagTopic).mockReset().mockResolvedValue();
  });

  it('opens Settings directly for the ARN in the path', async () => {
    open(settingsPath);
    await waitFor(() => {
      expect(settingsHeading('Access policy')).toBeVisible();
    });
    expect(activeTab()).toBe('Settings');
    expect(api.getTopic).toHaveBeenCalledWith(ENGINE, ARN, expect.any(AbortSignal));
    const [edit, remove] = (await colorTagCell()).findAllButtons();
    expect(edit?.getElement()).toBeVisible();
    expect(edit?.getElement()).toHaveAccessibleName('Edit tag color');
    expect(remove?.getElement()).toBeVisible();
    expect(remove?.getElement()).toHaveAccessibleName('Remove tag color');
    expect(api.listTopicTags).toHaveBeenCalledWith(ENGINE, ARN, expect.any(AbortSignal));
  });

  it('chooses Settings for the same ARN from the default topic page', async () => {
    const router = open(pathOf(ARN));
    await loaded();
    expect(activeTab()).toBe('Subscriptions');
    expect(api.listTopicTags).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    await waitFor(() => {
      expect(settingsHeading('Access policy')).toBeVisible();
    });
    expect(router.state.location.pathname + router.state.location.search).toBe(settingsPath);
    expect(api.getTopic).toHaveBeenCalledTimes(1);
  });

  it('disables Refresh and omits Retry when Settings cannot read topic attributes', async () => {
    vi.mocked(api.getTopic).mockRejectedValue(unavailable('GetTopicAttributes'));
    open(settingsPath);
    await expectUnavailable('GetTopicAttributes');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(pageActions()?.findButton()?.isDisabled()).toBe(true);
    expect(refreshButton()).toHaveAccessibleDescription('Not implemented by the emulator: GetTopicAttributes.');
    fireEvent.click(refreshButton());
    expect(api.getTopic).toHaveBeenCalledTimes(1);
  });

  it('keeps an unavailable topic read disabled after reconnecting', async () => {
    vi.mocked(api.getTopic).mockRejectedValue(unavailable('GetTopicAttributes'));
    open(settingsPath);
    await expectUnavailable('GetTopicAttributes');
    connection.set(notStartedResult());
    connection.set(connectedResult());
    await expectUnavailable('GetTopicAttributes');
    expect(pageActions()?.findButton()?.isDisabled()).toBe(true);
    expect(refreshButton()).toHaveAccessibleDescription('Not implemented by the emulator: GetTopicAttributes.');
    expect(api.getTopic).toHaveBeenCalledTimes(1);
  });

  it.each(['refresh', 'reconnect'])(
    'retains an unavailable tag read through %s and Settings remount',
    async (trigger) => {
      vi.mocked(api.listTopicTags).mockRejectedValue(unavailable('ListTagsForResource'));
      open(settingsPath);
      await expectUnavailable('ListTagsForResource');
      const detail = hold<api.TopicRead>();
      vi.mocked(api.getTopic).mockReturnValueOnce(detail.promise);
      if (trigger === 'refresh') {
        fireEvent.click(refreshButton());
      } else {
        connection.set(notStartedResult());
        connection.set(connectedResult());
      }
      await expectLoadingTopic();
      await act(async () => {
        detail.resolve(standard({ policy }));
      });
      await expectUnavailable('ListTagsForResource');
      expect(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
      expect(api.getTopic).toHaveBeenCalledTimes(2);
      expect(api.listTopicTags).toHaveBeenCalledTimes(1);
    },
  );

  const saveChanges = () => {
    const save = screen.getByRole('button', { name: 'Save changes' });
    save.focus();
    fireEvent.click(save);
  };
  const editAttribute = (label: string, value: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Edit ${label.toLowerCase()}` }));
    fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
    saveChanges();
  };
  const saveTag = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Edit tag color' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Value' }), { target: { value: 'blue' } });
    saveChanges();
  };
  const removeTag = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag color' }));
    const { confirmation, remove } = removalControls(await tagRemovalModal());
    confirmation.focus();
    fireEvent.change(confirmation, { target: { value: 'remove' } });
    fireEvent.click(remove);
  };

  const writeCases = [
    {
      operation: 'SetTopicAttributes',
      heading: 'Display name',
      write: api.setTopicSetting,
      attempt: () => editAttribute('Display name', 'Rejected name'),
      disabledActions: ['Edit display name', 'Edit access policy'],
      supportedAction: 'Edit tag color',
      useSupported: saveTag,
      success: 'Tag saved.',
    },
    {
      operation: 'TagResource',
      heading: 'Tags',
      write: api.tagTopic,
      attempt: saveTag,
      disabledActions: ['Add tag', 'Edit tag color'],
      supportedAction: 'Remove tag color',
      useSupported: removeTag,
      success: 'Tag removed.',
    },
    {
      operation: 'UntagResource',
      heading: 'Tags',
      write: api.untagTopic,
      attempt: removeTag,
      disabledActions: ['Remove tag color'],
      supportedAction: 'Edit tag color',
      useSupported: saveTag,
      success: 'Tag saved.',
    },
  ];

  it.each(writeCases)(
    'retains $operation unavailability after a header refresh and Settings remount',
    async ({ operation, heading, write, attempt, disabledActions, supportedAction, useSupported, success }) => {
      vi.mocked(write).mockRejectedValueOnce(unavailable(operation));
      open(settingsPath);
      await colorTagCell();
      await attempt();
      await expectUnavailable(operation);
      expect(settingsHeading(heading)).toContainElement(document.activeElement as HTMLElement);
      const flash = PAGE.findFlashbar()?.findItemsByType('info') ?? [];
      expect(flash).toHaveLength(1);
      expect(flash[0]?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
      expect(flash[0]?.findContent()?.getElement()).toHaveTextContent(operation);
      flash[0]?.findDismissButton()?.click();

      const detail = hold<api.TopicRead>();
      vi.mocked(api.getTopic).mockReturnValueOnce(detail.promise);
      fireEvent.click(refreshButton());
      await expectLoadingTopic();
      await act(async () => {
        detail.resolve(standard({ policy }));
      });

      await expectUnavailable(operation);
      expect(PAGE.findFlashbar()?.findItemsByType('info') ?? []).toHaveLength(0);
      for (const name of disabledActions) {
        const button = await screen.findByRole('button', { name });
        expect(button).toBeDisabled();
        fireEvent.click(button);
      }
      expect(write).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: supportedAction })).toBeEnabled();
      await useSupported();
      expect(await screen.findByText(success)).toBeVisible();
      expect(write).toHaveBeenCalledTimes(1);
    },
  );

  it.each(writeCases)('leaves focus elsewhere when $operation returns 501', async ({ operation, write, attempt }) => {
    const response = hold<undefined>();
    vi.mocked(write).mockReturnValueOnce(response.promise);
    open(settingsPath);
    await colorTagCell();
    const refresh = refreshButton();
    await attempt();
    refresh.focus();
    expect(refresh).toHaveFocus();
    await act(async () => {
      response.reject(unavailable(operation));
    });
    await expectUnavailable(operation);
    expect(refresh).toHaveFocus();
  });

  it.each([
    { destination: 'Tags', moveOutside: false },
    { destination: 'Refresh', moveOutside: true },
  ])(
    'keeps the focused Remove path stable through pending and 501, ending at $destination',
    async ({ moveOutside }) => {
      const response = hold<undefined>();
      vi.mocked(api.untagTopic).mockReturnValueOnce(response.promise);
      open(settingsPath);
      const user = userEvent.setup();
      const refresh = refreshButton();
      await user.click(await screen.findByRole('button', { name: 'Remove tag color' }));
      const modal = await tagRemovalModal();
      const { confirmation, remove } = removalControls(modal);
      await user.type(confirmation, 'remove');
      await user.tab();
      await user.tab();
      expect(remove).toHaveFocus();

      await user.keyboard('{Enter}');
      expect(remove).toBeDisabled();
      expect(remove).not.toHaveFocus();
      expect(within(modal.findContent().getElement()).getByText(/from this topic/)).toHaveFocus();
      await user.keyboard('{Enter}');
      confirmation.focus();
      await user.keyboard('{Enter}');
      expect(api.untagTopic).toHaveBeenCalledExactlyOnceWith(ENGINE, ARN, 'color', expect.any(AbortSignal));

      if (moveOutside) {
        refresh.focus();
        expect(refresh).toHaveFocus();
      }
      await act(async () => {
        response.reject(unavailable('UntagResource'));
      });
      await expectUnavailable('UntagResource');
      expect(PAGE.findModal()).toBeNull();
      if (moveOutside) {
        expect(refresh).toHaveFocus();
      } else {
        expect(settingsHeading('Tags')).toContainElement(document.activeElement as HTMLElement);
      }
      expect(screen.getByRole('button', { name: 'Remove tag color' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Edit tag color' })).toBeEnabled();
      expect(api.untagTopic).toHaveBeenCalledTimes(1);
    },
  );

  it('announces the first rejected write once in a mounted live region and keeps the draft and reason', async () => {
    const message = 'Invalid parameter: Policy Error: null';
    vi.mocked(api.setTopicSetting).mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: 'SetTopicAttributes',
        code: 'InvalidParameter',
        message,
      }),
    );
    open(settingsPath);
    await colorTagCell();
    expect(PAGE.findFlashbar()).toBeNull();
    const mountedStatuses = screen.getAllByRole('status');

    editAttribute('Access policy', 'invalid');
    const content = settingsContent();
    if (!content) {
      throw new Error('Missing Settings content');
    }
    const panel = within(content.getElement());
    await waitFor(() => {
      const alert = content.findAlert();
      expect(alert?.findHeader()?.getElement()).toHaveTextContent('Save access policy failed');
      const detail = alert?.findContent().getElement();
      expect(detail).toBeVisible();
      expect(detail).toHaveTextContent('InvalidParameter');
      expect(detail).toHaveTextContent(message);
    });
    expect(panel.getByRole('textbox', { name: 'Access policy' })).toHaveValue('invalid');
    expect(panel.getByRole('button', { name: 'Save changes' })).toHaveFocus();

    const alerts = PAGE.findFlashbar()?.findItemsByType('error') ?? [];
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.getElement()).not.toHaveAttribute('role', 'alert');
    expect(alerts[0]?.getElement()).toHaveTextContent(message);
    const matches = screen.getAllByRole('status').filter((element) => element.textContent.includes(message));
    expect(matches).toHaveLength(1);
    expect(mountedStatuses).toContain(matches[0]);
    expect(matches[0]).toHaveTextContent('Error. Save access policy failed InvalidParameter:');
  });

  const attributeCases = [
    {
      label: 'Display name',
      value: 'New orders',
      change: { displayName: 'New orders' },
      success: 'Display name saved.',
    },
    {
      label: 'Access policy',
      value: '{\n    "Statement": []\n}',
      change: { policy: '{\n    "Statement": []\n}' },
      success: 'Access policy saved.',
    },
  ];

  it.each(
    attributeCases.flatMap((setting) => [
      { ...setting, first: 'detail' },
      { ...setting, first: 'list' },
    ]),
  )(
    'shows $success and the reread value when $first responds first',
    async ({ label, value, change, success, first }) => {
      open(settingsPath, true);
      expect(await screen.findByText(ARN, { selector: 'output' })).toBeVisible();
      expect(await screen.findByRole('button', { name: `Edit ${label.toLowerCase()}` })).toBeVisible();

      const list = hold<api.TopicPage>();
      const detail = hold<api.TopicRead>();
      const nextArn = `${ARN}-another`;
      vi.mocked(api.listTopics).mockReturnValueOnce(list.promise);
      vi.mocked(api.getTopic).mockReturnValueOnce(detail.promise);
      editAttribute(label, value);
      expect(await screen.findByText(success)).toBeVisible();
      const finishList = async () => {
        await act(async () => {
          list.resolve({ arns: [ARN, nextArn] });
        });
        expect(await screen.findByText(`${ARN}, ${nextArn}`, { selector: 'output' })).toBeVisible();
      };
      const finishDetail = async () => {
        await act(async () => {
          detail.resolve(standard(change));
        });
        if (label === 'Display name') {
          await waitFor(() => {
            expect(details()['Display name']).toBe(value);
          });
        } else {
          expect(await screen.findByText(value, { normalizer: (text) => text })).toBeVisible();
        }
      };

      if (first === 'list') {
        await finishList();
        expect(screen.getByText(success)).toBeVisible();
        await finishDetail();
      } else {
        await finishDetail();
        expect(screen.getByText(success)).toBeVisible();
        await finishList();
      }
      expect(screen.getByText(success)).toBeVisible();
      expect(api.listTopics).toHaveBeenCalledTimes(2);
      expect(api.getTopic).toHaveBeenCalledTimes(2);
    },
  );
});

describe('publishing from a topic page (issue 546, R3 and R4)', () => {
  const OTHER = 'arn:aws:sns:us-east-1:000000000000:invoices';
  const queue = (name: string) => `arn:aws:sqs:us-east-1:000000000000:${name}`;
  const subscription = (name: string): api.Subscription => ({
    protocol: 'sqs',
    endpoint: queue(name),
    arn: `${ARN}:${name}`,
    pending: false,
  });
  /** The tab's "Result", the container below the form. */
  const resultContainer = () => {
    const form = tabContent()?.findForm()?.getElement();
    const below = tabContent()
      ?.findAllContainers()
      .find((each) => form?.contains(each.getElement()) === false);
    expect(text(below?.findHeader()?.getElement())).toBe('Result');
    return below;
  };
  const container = () => text(resultContainer()?.getElement());
  const rows = () => {
    const table = tabContent()?.findTable();
    return (table?.findRows() ?? []).map((_, row) =>
      (table?.findColumnHeaders() ?? []).map((_header, column) =>
        text(table?.findBodyCell(row + 1, column + 1)?.getElement()),
      ),
    );
  };
  const modes = () => tabContent()?.findRadioGroup();
  /** The fields of one message, or of a batch's one entry, by their place below "Messages to send". */
  const PLACES = { single: { Message: 2 }, batch: { 'Entry ID': 1, Message: 3 } };
  const field = (name: 'Message' | 'Entry ID') => {
    const places: Partial<Record<typeof name, number>> =
      modes()?.findInputByValue('batch')?.getElement().checked === true ? PLACES.batch : PLACES.single;
    const found = tabContent()?.findAllFormFields()[places[name] ?? -1];
    expect(text(found?.findLabel()?.getElement())).toBe(name);
    const control = found?.findControl();
    const native = control?.findTextarea()?.findNativeTextarea() ?? control?.findInput()?.findNativeInput();
    return native?.getElement() as HTMLElement;
  };
  const fill = (name: 'Message' | 'Entry ID', value: string) => {
    fireEvent.change(field(name), { target: { value } });
  };
  const chooseBatch = () => {
    const batch = modes()?.findInputByValue('batch')?.getElement() as HTMLInputElement;
    expect(batch).toHaveAccessibleName(/^Batch of messages/);
    fireEvent.click(batch);
  };
  const goTo = async (tab: 'Subscriptions' | 'Publish') => {
    const link = PAGE.findTabs()?.findTabLinkById(tab.toLowerCase());
    expect(link?.getElement()).toHaveTextContent(tab);
    link?.click();
    await waitFor(() => {
      expect(activeTab()).toBe(tab);
    });
  };
  const submit = () => tabContent()?.findForm()?.findActions()?.findButton()?.getElement() as HTMLButtonElement;
  /** Presses the form's button and submits the form itself, as Enter in a field does. */
  const send = () => {
    fireEvent.click(submit());
    fireEvent.submit(submit().form as HTMLFormElement);
  };

  beforeEach(() => {
    shown.realPublish = true;
    vi.mocked(api.getTopic).mockReset();
    vi.mocked(api.getTopic).mockImplementation((_, arn) => Promise.resolve(standard({ arn })));
    vi.mocked(api.listSubscriptions).mockReset();
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    vi.mocked(api.publish).mockReset();
    vi.mocked(api.publishBatch).mockReset();
    vi.mocked(api.readDelivery).mockReset();
  });
  afterEach(() => {
    shown.realPublish = false;
    shown.realSubscriptions = false;
  });

  it('left during the read after publishing → the same result, its rows and their own permissions, whatever changed since', async () => {
    shown.realSubscriptions = true;
    const read = hold<api.SubscriptionPage>();
    const deliveries = { first: hold<api.Delivery>(), second: hold<api.Delivery>() };
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1' });
    vi.mocked(api.listSubscriptions).mockReturnValueOnce(read.promise);
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [subscription('later')] });
    vi.mocked(api.readDelivery).mockImplementation((_, target) => {
      if (target.endpoint === queue('first')) {
        return deliveries.first.promise;
      }
      return target.endpoint === queue('second') ? deliveries.second.promise : Promise.resolve({ kind: 'none' });
    });
    open(`${pathOf(ARN)}?tab=publish`);
    await loaded();
    fill('Message', 'hello');
    send();
    await waitFor(() => {
      expect(container()).toContain('m-1');
    });
    await goTo('Subscriptions');
    await waitFor(() => {
      expect(rows().map((row) => row.slice(-3))).toEqual([[queue('later'), 'Confirmed', 'No permission']]);
    });
    read.resolve({ subscriptions: [subscription('first'), subscription('second')] });
    await waitFor(() => {
      expect(vi.mocked(api.readDelivery).mock.calls.map((call) => call[1].endpoint)).toContain(queue('second'));
    });
    deliveries.second.resolve({ kind: 'none' });
    deliveries.first.resolve({ kind: 'allowed' });
    await goTo('Publish');
    await waitFor(() => {
      expect(rows()).toEqual([
        ['sqs', queue('first'), 'Confirmed', 'Allowed'],
        ['sqs', queue('second'), 'Confirmed', 'No permission'],
      ]);
    });
    expect(container()).toContain('m-1');
    expect(field('Message')).toHaveValue('hello');
    expect(api.publish).toHaveBeenCalledTimes(1);
  });

  it('a batch’s draft and result are kept across the tabs', async () => {
    vi.mocked(api.publishBatch).mockResolvedValue({ successful: [{ id: 'a', messageId: 'm-a' }], failed: [] });
    open(`${pathOf(ARN)}?tab=publish`);
    await loaded();
    chooseBatch();
    fill('Entry ID', 'a');
    fill('Message', 'hello');
    send();
    await waitFor(() => {
      expect(container()).toContain('1 successful, 0 failed');
    });
    fill('Entry ID', 'edited');
    await goTo('Subscriptions');
    await goTo('Publish');
    expect(field('Entry ID')).toHaveValue('edited');
    expect(field('Message')).toHaveValue('hello');
    expect(screen.getByRole('group', { name: 'Result of entry a' })).toHaveTextContent('m-a');
  });

  it('another topic opened before the answer → the late result is not shown there', async () => {
    const answer = hold<api.Published>();
    vi.mocked(api.publish).mockReturnValueOnce(answer.promise);
    const router = open(`${pathOf(ARN)}?tab=publish`);
    await loaded();
    fill('Message', 'for orders');
    send();
    await act(() => router.navigate(`${pathOf(OTHER)}?tab=publish`));
    await waitFor(() => {
      expect(details()['ARN']).toBe(OTHER);
    });
    expect(field('Message')).toHaveValue('');
    await act(async () => {
      answer.resolve({ messageId: 'm-orders' });
      await answer.promise;
    });
    expect(container()).toBe('ResultNothing published yet');
    expect(api.listSubscriptions).not.toHaveBeenCalled();
  });

  it.each(['single', 'batch'] as const)(
    'a %s submission unresolved while the tab is left and opened again → still busy, nothing more is sent',
    async (mode) => {
      const single = hold<api.Published>();
      const batch = hold<api.BatchAnswer>();
      vi.mocked(api.publish).mockReturnValue(single.promise);
      vi.mocked(api.publishBatch).mockReturnValue(batch.promise);
      open(`${pathOf(ARN)}?tab=publish`);
      await loaded();
      if (mode === 'batch') {
        chooseBatch();
        fill('Entry ID', 'a');
      }
      fill('Message', 'hello');
      send();
      await goTo('Subscriptions');
      await goTo('Publish');
      expect(submit()).toHaveTextContent(mode === 'batch' ? 'Publishing batch' : 'Publishing');
      expect(submit()).toHaveAttribute('aria-disabled', 'true');
      send();
      const sent = () => [vi.mocked(api.publish).mock.calls.length, vi.mocked(api.publishBatch).mock.calls.length];
      expect(sent()).toEqual(mode === 'batch' ? [0, 1] : [1, 0]);
      single.resolve({ messageId: 'm-1' });
      batch.resolve({ successful: [{ id: 'a', messageId: 'm-1' }], failed: [] });
      await waitFor(() => {
        expect(container()).toContain('m-1');
      });
      expect(submit()).toHaveTextContent(mode === 'batch' ? 'Publish batch' : 'Publish');
      expect(sent()).toEqual(mode === 'batch' ? [0, 1] : [1, 0]);
    },
  );

  it('accepted while its subscriptions are read → the IDs are shown at once, and stay when that read fails', async () => {
    const read = hold<api.SubscriptionPage>();
    vi.mocked(api.publish).mockResolvedValue({ messageId: 'm-1', sequenceNumber: '10' });
    vi.mocked(api.listSubscriptions).mockReturnValueOnce(read.promise);
    open(`${pathOf(ARN)}?tab=publish`);
    await loaded();
    fill('Message', 'hello');
    send();
    const statuses = () =>
      resultContainer()
        ?.findContent()
        .findAllStatusIndicators()
        .map((status) => text(status.getElement()));
    await waitFor(() => {
      expect(statuses()).toEqual(['Published', 'Loading subscriptions']);
    });
    const ids = () => {
      const pairs = resultContainer()?.findContent().findKeyValuePairs()?.findItems() ?? [];
      return pairs.map((item) => text(item.findValue()?.getElement()));
    };
    expect(ids()).toEqual(['m-1', '10']);
    read.reject(
      new RequestError({ kind: 'other', operation: 'ListSubscriptionsByTopic', code: 'InternalError', message: 'no' }),
    );
    await waitFor(() => {
      expect(resultContainer()?.findContent().findAllButtons().at(-1)?.getElement()).toHaveTextContent('Retry');
    });
    expect(ids()).toEqual(['m-1', '10']);
    expect(api.publish).toHaveBeenCalledTimes(1);
  });

  describe('ListSubscriptionsByTopic answered 501', () => {
    const notImplemented = () => new RequestError({ kind: 'not-implemented', operation: 'ListSubscriptionsByTopic' });
    const EXPLANATION =
      'The emulator answered 501 Not Implemented for ListSubscriptionsByTopic, so Studio cannot show the subscription list.';
    const lists = () => vi.mocked(api.listSubscriptions).mock.calls.length;
    const emptySlot = () => tabContent()?.findTable()?.findEmptySlot();
    /** The explanation in the open tab, its "Retry" shown and unavailable; pressing it changes nothing. */
    const expectUnavailable = async (tab: 'Subscriptions' | 'Publish') => {
      const place = () => (tab === 'Publish' ? resultContainer()?.findContent() : emptySlot());
      // Last in either place: in "Result" the copy controls of the message's IDs stand before it.
      const retry = () => place()?.findAllButtons().at(-1);
      await waitFor(() => {
        expect(text(place()?.getElement())).toContain(EXPLANATION);
      });
      expect(text(place()?.getElement())).toContain('Not implemented by the emulator');
      expect(text(retry()?.findTextRegion()?.getElement())).toBe('Retry');
      expect(retry()?.isDisabled()).toBe(true);
      retry()?.focus();
      expect(text(retry()?.findDisabledReason()?.getElement())).toBe(
        'Not implemented by the emulator: ListSubscriptionsByTopic.',
      );
      retry()?.click();
      expect(text(place()?.getElement())).toContain(EXPLANATION);
    };
    const publishNext = async (id: string) => {
      vi.mocked(api.publish).mockResolvedValueOnce({ messageId: id });
      send();
      await waitFor(() => {
        expect(container()).toContain(id);
      });
    };
    /** The topic read again by its "Refresh", then by a reconnection. */
    const readTopicAgain = async () => {
      const topicReads = vi.mocked(api.getTopic).mock.calls.length;
      const refresh = pageActions()?.findButton();
      expect(refresh?.getElement()).toHaveAccessibleName('Refresh');
      refresh?.click();
      await waitFor(() => {
        expect(api.getTopic).toHaveBeenCalledTimes(topicReads + 1);
      });
      connection.set(notStartedResult());
      connection.set(connectedResult());
      await waitFor(() => {
        expect(api.getTopic).toHaveBeenCalledTimes(topicReads + 2);
      });
      await loaded();
    };

    beforeEach(() => {
      shown.realSubscriptions = true;
      vi.mocked(api.readDelivery).mockResolvedValue({ kind: 'allowed' });
    });

    it('to the read after publishing → not sent for the next message, on "Subscriptions" or when the topic is read again; publishing works', async () => {
      vi.mocked(api.listSubscriptions).mockRejectedValue(notImplemented());
      open(`${pathOf(ARN)}?tab=publish`);
      await loaded();
      fill('Message', 'hello');
      await publishNext('m-1');
      await expectUnavailable('Publish');
      await publishNext('m-2');
      await expectUnavailable('Publish');
      await goTo('Subscriptions');
      await expectUnavailable('Subscriptions');
      await readTopicAgain();
      await expectUnavailable('Subscriptions');
      await goTo('Publish');
      await publishNext('m-3');
      await expectUnavailable('Publish');
      expect(lists()).toBe(1);
      expect(api.publish).toHaveBeenCalledTimes(3);
    });

    it('on "Subscriptions" → not sent when the topic is read again or for a published message; publishing works', async () => {
      vi.mocked(api.listSubscriptions).mockRejectedValue(notImplemented());
      open(pathOf(ARN));
      await loaded();
      await expectUnavailable('Subscriptions');
      await readTopicAgain();
      await expectUnavailable('Subscriptions');
      await goTo('Publish');
      fill('Message', 'hello');
      for (const id of ['m-1', 'm-2']) {
        await publishNext(id);
        await expectUnavailable('Publish');
      }
      await goTo('Subscriptions');
      await expectUnavailable('Subscriptions');
      expect(lists()).toBe(1);
      expect(api.publish).toHaveBeenCalledTimes(2);
    });

    it('on "Subscriptions" after a snapshot was read → the snapshot stays; the next message has none', async () => {
      vi.mocked(api.listSubscriptions)
        .mockResolvedValueOnce({ subscriptions: [subscription('first')] })
        .mockRejectedValue(notImplemented());
      open(`${pathOf(ARN)}?tab=publish`);
      await loaded();
      fill('Message', 'hello');
      await publishNext('m-1');
      const snapshot = [['sqs', queue('first'), 'Confirmed', 'Allowed']];
      await waitFor(() => {
        expect(rows()).toEqual(snapshot);
      });
      await goTo('Subscriptions');
      await expectUnavailable('Subscriptions');
      await goTo('Publish');
      expect(rows()).toEqual(snapshot);
      expect(container()).toContain('m-1');
      expect(container()).not.toContain('Not implemented by the emulator');
      await publishNext('m-2');
      await expectUnavailable('Publish');
      expect(lists()).toBe(2);
    });

    it('any other refusal is not remembered → the next message and "Subscriptions" read, and "Retry" there reads again', async () => {
      const refused = () =>
        new RequestError({
          kind: 'other',
          operation: 'ListSubscriptionsByTopic',
          code: 'InternalError',
          message: 'no',
        });
      vi.mocked(api.listSubscriptions)
        .mockRejectedValueOnce(refused())
        .mockResolvedValueOnce({ subscriptions: [subscription('second')] })
        .mockRejectedValueOnce(refused())
        .mockResolvedValue({ subscriptions: [subscription('later')] });
      open(`${pathOf(ARN)}?tab=publish`);
      await loaded();
      fill('Message', 'hello');
      await publishNext('m-1');
      await waitFor(() => {
        expect(container()).toContain('InternalError: no');
      });
      await publishNext('m-2');
      await waitFor(() => {
        expect(rows()).toEqual([['sqs', queue('second'), 'Confirmed', 'Allowed']]);
      });
      await goTo('Subscriptions');
      await waitFor(() => {
        expect(text(emptySlot()?.getElement())).toContain('InternalError: no');
      });
      const retry = emptySlot()?.findButton();
      expect(retry?.getElement()).toHaveTextContent('Retry');
      expect(retry?.isDisabled()).toBe(false);
      retry?.click();
      await waitFor(() => {
        expect(rows().map((row) => row.slice(-3))).toEqual([[queue('later'), 'Confirmed', 'Allowed']]);
      });
      expect(lists()).toBe(4);
    });
  });
});

describe('GetTopicAttributes answered 501, across the topic page and "Create subscription" (issue 546)', () => {
  const OTHER = 'arn:aws:sns:us-east-1:000000000000:invoices';
  const formOf = (arn: string) => `${pathOf(arn)}/subscribe`;
  const REASON = 'Not implemented by the emulator: GetTopicAttributes.';
  const notImplemented = () => new RequestError({ kind: 'not-implemented', operation: 'GetTopicAttributes' });
  const broke = () =>
    new RequestError({ kind: 'other', operation: 'GetTopicAttributes', code: 'InternalError', message: 'it broke' });
  const heading = () => text(PAGE.findContentLayout()?.findHeader()?.findHeader()?.findHeadingText().getElement());
  const reads = () => vi.mocked(api.getTopic).mock.calls.length;

  /** "Create subscription" of the open topic page, in the actions of its subscriptions. */
  const openForm = () => {
    const create = tabContent()?.findTable()?.findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons().at(-1);
    expect(create?.getElement()).toHaveTextContent('Create subscription');
    create?.click();
  };
  const followTopicBreadcrumb = (name: string) => {
    const crumb = PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks().at(-2);
    expect(crumb?.getElement()).toHaveTextContent(name);
    crumb?.click();
  };
  /** What stands in the form's place while its topic is not read. */
  const formPlace = () => PAGE.findAppLayout()?.findContentRegion()?.findContainer()?.findContent();
  /** The form's place says the operation is not implemented; its "Retry" is shown, unavailable, and sends nothing. */
  const expectFormUnavailable = async () => {
    const retry = () => formPlace()?.findButton();
    await waitFor(() => {
      expect(text(formPlace()?.findStatusIndicator()?.getElement())).toBe('Not implemented by the emulator');
    });
    expect(text(formPlace()?.getElement())).toContain('501 Not Implemented for GetTopicAttributes');
    expect(text(retry()?.findTextRegion()?.getElement())).toBe('Retry');
    expect(retry()?.isDisabled()).toBe(true);
    expect(retry()?.getElement()).toHaveAccessibleDescription(REASON);
    retry()?.click();
    expect(PAGE.findForm()).toBeNull();
  };
  /** The page's "Refresh" is shown, unavailable with the reason; pressing it changes nothing. */
  const expectRefreshUnavailable = () => {
    const refresh = pageActions()?.findButton();
    expect(refresh?.getElement()).toHaveAccessibleName('Refresh');
    expect(refresh?.isDisabled()).toBe(true);
    expect(refresh?.getElement()).toHaveAccessibleDescription(REASON);
    refresh?.click();
  };
  /** The topic page names the operation; its "Refresh" is shown, unavailable, and sends nothing. */
  const expectPageUnavailable = async (name: string) => {
    await waitFor(() => {
      expect(heading()).toBe(name);
      expect(text(pageContent()?.findAlert()?.findContent().getElement())).toBe(
        'The emulator answered 501 Not Implemented for GetTopicAttributes.',
      );
    });
    expectRefreshUnavailable();
    expect(PAGE.findTabs()).toBeNull();
  };

  beforeEach(() => {
    shown.realSubscriptions = true;
    vi.mocked(api.getTopic).mockReset();
    vi.mocked(api.listSubscriptions).mockReset().mockResolvedValue({ subscriptions: [] });
  });
  afterEach(() => {
    shown.realSubscriptions = false;
  });

  it('to the form → not sent by the topic page its breadcrumb opens, by the form opened again or for another topic', async () => {
    vi.mocked(api.getTopic).mockResolvedValueOnce(standard()).mockRejectedValue(notImplemented());
    const router = open(pathOf(ARN));
    await loaded();
    openForm();
    await expectFormUnavailable();
    expect(reads()).toBe(2);

    followTopicBreadcrumb('orders');
    await expectPageUnavailable('orders');
    await act(() => router.navigate(formOf(ARN)));
    await expectFormUnavailable();
    await act(() => router.navigate(pathOf(OTHER)));
    await expectPageUnavailable('invoices');
    await act(() => router.navigate(formOf(OTHER)));
    await expectFormUnavailable();
    expect(reads()).toBe(2);
  });

  it('to the topic page → not sent by the form, or by the page opened again from it', async () => {
    vi.mocked(api.getTopic).mockRejectedValue(notImplemented());
    const router = open(pathOf(ARN));
    await expectPageUnavailable('orders');
    await act(() => router.navigate(formOf(ARN)));
    await expectFormUnavailable();
    followTopicBreadcrumb('orders');
    await expectPageUnavailable('orders');
    expect(reads()).toBe(1);
  });

  it('to the open settings’ own read → the topic, the tab and a typed draft stay below the named refusal; not sent again here or on another page', async () => {
    const DRAFT = '{"color":["blue"]}';
    const typeRead = hold<api.TopicRead>();
    vi.mocked(api.getTopic)
      .mockResolvedValueOnce(standard({ pending: 0 }))
      .mockReturnValueOnce(typeRead.promise)
      .mockRejectedValue(notImplemented());
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [{ protocol: 'email', endpoint: 'dev@example.com', arn: `${ARN}:1`, pending: false }],
    });
    vi.mocked(api.getSubscriptionSettings).mockReset().mockResolvedValue({
      FilterPolicy: '{"color":["red"]}',
      FilterPolicyScope: 'MessageAttributes',
      RawMessageDelivery: 'false',
    });
    const router = open(pathOf(ARN));
    await loaded();
    const table = () => tabContent()?.findTable();
    await waitFor(() => {
      expect(table()?.findRows()).toHaveLength(1);
    });
    table()?.findRowSelectionArea(1)?.click();
    const settings = table()?.findHeaderSlot()?.findHeader()?.findActions()?.findButton();
    expect(settings?.getElement()).toHaveTextContent('Subscription settings');
    settings?.click();
    const policy = () =>
      tabContent()
        ?.findContainer('[data-testid="subscription-settings"]')
        ?.findContent()
        .findFormField('[data-testid="subscription-filter-policy"]')
        ?.findControl()
        ?.findTextarea()
        ?.findNativeTextarea()
        .getElement();
    await waitFor(() => {
      expect(policy()).toBeEnabled();
    });
    const typed = policy() as HTMLTextAreaElement;
    typed.focus();
    fireEvent.change(typed, { target: { value: DRAFT } });
    expect(reads()).toBe(2);
    expect(pageContent()?.findAlert()).toBeNull();

    await act(async () => {
      typeRead.reject(notImplemented());
      await typeRead.promise.catch(() => undefined);
    });
    const expectKept = async () => {
      await waitFor(() => {
        const alert = pageContent()?.findAlert();
        expect(text(alert?.findHeader()?.getElement())).toBe('Not implemented by the emulator');
        expect(text(alert?.findContent().getElement())).toBe(
          'The emulator answered 501 Not Implemented for GetTopicAttributes.',
        );
      });
      expect(details()['Display name']).toBe('Orders');
      expect(activeTab()).toBe('Subscriptions');
      expect(policy()).toBe(typed);
      expect(typed).toHaveValue(DRAFT);
      expect(typed).toHaveFocus();
    };
    await expectKept();
    expectRefreshUnavailable();
    await expectKept();

    // A reconnection reads the open settings again, and the topic for neither reader.
    connection.set(notStartedResult());
    connection.set(connectedResult());
    await waitFor(() => {
      expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(typed).toBeEnabled();
    });
    await expectKept();
    expect(reads()).toBe(2);

    await act(() => router.navigate(formOf(ARN)));
    await expectFormUnavailable();
    followTopicBreadcrumb('orders');
    await expectPageUnavailable('orders');
    await act(() => router.navigate(pathOf(OTHER)));
    await expectPageUnavailable('invoices');
    expect(reads()).toBe(2);
  });

  it('to the open settings’ own read → the topic settings cannot be edited and "Create subscription" cannot be followed, each with the reason; the rest stays available', async () => {
    vi.mocked(api.getTopic)
      .mockResolvedValueOnce(standard({ pending: 0, policy: '{}' }))
      .mockRejectedValue(notImplemented());
    vi.mocked(api.listTopicTags).mockReset().mockResolvedValue([]);
    vi.mocked(api.setTopicSetting).mockReset();
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [{ protocol: 'email', endpoint: 'dev@example.com', arn: `${ARN}:1`, pending: false }],
    });
    vi.mocked(api.getSubscriptionSettings).mockReset().mockResolvedValue({});
    const router = open(pathOf(ARN));
    const table = () => tabContent()?.findTable();
    const actions = () => table()?.findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons() ?? [];
    await waitFor(() => {
      expect(table()?.findRows()).toHaveLength(1);
    });
    expect(text(pageContent()?.findContainer()?.findHeader()?.findHeader()?.findHeadingText().getElement())).toBe(
      'Topic details',
    );
    expect(actions().map((action) => text(action.findTextRegion()?.getElement()))).toEqual([
      'Subscription settings',
      'Allow delivery',
      'Delete',
      'Create subscription',
    ]);
    expect(actions()[3]?.isDisabled()).toBe(false);
    table()?.findRowSelectionArea(1)?.click();
    actions()[0]?.click();
    await waitFor(() => {
      expect(pageContent()?.findAlert()).not.toBeNull();
    });
    const expectNotFollowed = (create: ReturnType<typeof actions>[number] | null | undefined) => {
      expect(create?.getElement()).toHaveTextContent('Create subscription');
      expect(create?.isDisabled()).toBe(true);
      expect(create?.getElement()).toHaveAccessibleDescription(REASON);
      create?.click();
      expect(router.state.location.pathname).toBe(pathOf(ARN));
    };
    expectNotFollowed(actions()[3]);
    // "Subscription settings" and "Delete" of the selected subscription, and "Delete" of the topic.
    expect(actions()[0]?.isDisabled()).toBe(false);
    expect(actions()[2]?.isDisabled()).toBe(false);
    const deleteTopic = pageActions()?.findAllButtons()[1];
    expect(text(deleteTopic?.getElement())).toBe('Delete');
    expect(deleteTopic?.isDisabled()).toBe(false);

    // The list is still read again, here by a reconnection; the empty one has the action too.
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    connection.set(notStartedResult());
    connection.set(connectedResult());
    await waitFor(() => {
      expect(text(table()?.findEmptySlot()?.getElement())).toContain('No subscriptions');
    });
    expectNotFollowed(table()?.findEmptySlot()?.findButton());

    PAGE.findTabs()?.findTabLinkById('settings')?.click();
    await waitFor(() => {
      expect(activeTab()).toBe('Settings');
      expect(text(table()?.findEmptySlot()?.getElement())).toBe('No tags');
    });
    // The attribute settings stand first in the tab, in this order.
    for (const [index, label] of ['Display name', 'Access policy', 'Encryption key'].entries()) {
      const header = tabContent()?.findAllContainers()[index]?.findHeader()?.findHeader();
      expect(text(header?.findHeadingText().getElement())).toBe(label);
      const edit = header?.findActions()?.findButton();
      expect(edit?.getElement()).toHaveTextContent('Edit');
      expect(edit?.isDisabled()).toBe(true);
      expect(edit?.getElement()).toHaveAccessibleDescription(REASON);
      edit?.click();
    }
    expect(tabContent()?.findForm()).toBeNull();
    expect(text(actions()[0]?.getElement())).toBe('Add tag');
    expect(actions()[0]?.isDisabled()).toBe(false);
    expect(api.setTopicSetting).not.toHaveBeenCalled();
    expect(reads()).toBe(2);
  });

  it('to the open settings’ own read, then ConfirmSubscription answered NotFound → "Read topic again" unavailable with the reason, nothing read; the token and the confirmation stay', async () => {
    vi.mocked(api.getTopic)
      .mockResolvedValueOnce(standard({ confirmed: 1, pending: 1 }))
      .mockRejectedValue(notImplemented());
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [
        { protocol: 'email', endpoint: 'dev@example.com', arn: `${ARN}:1`, pending: false },
        { protocol: 'email', endpoint: 'ops@example.com', arn: api.PENDING_CONFIRMATION, pending: true },
      ],
    });
    vi.mocked(api.getSubscriptionSettings).mockReset().mockResolvedValue({});
    vi.mocked(api.confirmSubscription)
      .mockReset()
      .mockRejectedValue(
        new RequestError({
          kind: 'other',
          operation: 'ConfirmSubscription',
          code: 'NotFound',
          message: 'Topic does not exist',
        }),
      );
    open(pathOf(ARN));
    const table = () => tabContent()?.findTable();
    await waitFor(() => {
      expect(table()?.findRows()).toHaveLength(2);
    });
    table()?.findRowSelectionArea(1)?.click();
    const settings = table()?.findHeaderSlot()?.findHeader()?.findActions()?.findButton();
    expect(settings?.getElement()).toHaveTextContent('Subscription settings');
    settings?.click();
    await waitFor(() => {
      expect(text(pageContent()?.findAlert()?.findContent().getElement())).toBe(
        'The emulator answered 501 Not Implemented for GetTopicAttributes.',
      );
    });
    expect(reads()).toBe(2);

    const confirm = tabContent()?.findAlert()?.findActionSlot()?.findButton();
    expect(confirm?.getElement()).toHaveTextContent('Confirm subscription');
    confirm?.click();
    const dialog = () => PAGE.findModal();
    await waitFor(() => {
      expect(text(dialog()?.findHeader().getElement())).toBe('Confirm subscription');
    });
    const tokenField = () => dialog()?.findContent().findFormField();
    expect(text(tokenField()?.findLabel()?.getElement())).toBe('Token');
    const token = () => tokenField()?.findControl()?.findInput()?.findNativeInput().getElement() as HTMLInputElement;
    fireEvent.change(token(), { target: { value: 'genuine' } });
    const submit = () => dialog()?.findFooter()?.findAllButtons()[1];
    expect(text(submit()?.getElement())).toBe('Confirm subscription');
    submit()?.click();

    const refusal = () => dialog()?.findContent().findAlert();
    await waitFor(() => {
      expect(text(refusal()?.findContent().getElement())).toContain('NotFound: Topic does not exist');
    });
    const expectReadUnavailable = () => {
      const readAgain = refusal()?.findActionSlot()?.findButton();
      expect(text(readAgain?.findTextRegion()?.getElement())).toBe('Read topic again');
      expect(readAgain?.isDisabled()).toBe(true);
      expect(readAgain?.getElement()).toHaveAccessibleDescription(REASON);
      return readAgain;
    };
    // Before any press of it, and after one.
    expectReadUnavailable()?.click();
    expectReadUnavailable();
    expect(reads()).toBe(2);
    expect(token()).toHaveValue('genuine');
    expect(token().readOnly).toBe(false);

    expect(submit()?.isDisabled()).toBe(false);
    submit()?.click();
    await waitFor(() => {
      expect(api.confirmSubscription).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(api.confirmSubscription).mock.calls[1]?.[1]).toEqual({ topicArn: ARN, token: 'genuine' });
    await waitFor(() => {
      expectReadUnavailable();
    });
    expect(token()).toHaveValue('genuine');
    expect(reads()).toBe(2);
  });

  it('to the open settings’ own read, then another topic in the same page → the topic read before is not shown for it, or again on return', async () => {
    vi.mocked(api.getTopic)
      .mockResolvedValueOnce(standard({ pending: 0 }))
      .mockRejectedValue(notImplemented());
    vi.mocked(api.listSubscriptions).mockResolvedValue({
      subscriptions: [{ protocol: 'email', endpoint: 'dev@example.com', arn: `${ARN}:1`, pending: false }],
    });
    vi.mocked(api.getSubscriptionSettings).mockReset().mockResolvedValue({});
    const router = open(pathOf(ARN));
    await loaded();
    const table = () => tabContent()?.findTable();
    await waitFor(() => {
      expect(table()?.findRows()).toHaveLength(1);
    });
    table()?.findRowSelectionArea(1)?.click();
    table()?.findHeaderSlot()?.findHeader()?.findActions()?.findButton()?.click();
    await waitFor(() => {
      expect(pageContent()?.findAlert()).not.toBeNull();
    });
    expect(PAGE.findTabs()).not.toBeNull();
    await act(() => router.navigate(pathOf(OTHER)));
    await expectPageUnavailable('invoices');
    await act(() => router.navigate(pathOf(ARN)));
    await expectPageUnavailable('orders');
    expect(reads()).toBe(2);
  });

  it('any other refusal of the form’s read is not remembered → the topic page reads the topic, and so does the form again', async () => {
    vi.mocked(api.getTopic)
      .mockRejectedValueOnce(broke())
      .mockResolvedValueOnce(standard())
      .mockRejectedValueOnce(broke());
    open(formOf(ARN));
    const expectRefused = async () => {
      await waitFor(() => {
        expect(text(formPlace()?.getElement())).toContain('InternalError: it broke');
      });
      expect(formPlace()?.findButton()?.getElement()).toHaveTextContent('Retry');
      expect(formPlace()?.findButton()?.isDisabled()).toBe(false);
    };
    await expectRefused();
    followTopicBreadcrumb('orders');
    await loaded();
    expect(pageActions()?.findButton()?.isDisabled()).toBe(false);
    openForm();
    await expectRefused();
    expect(reads()).toBe(3);

    vi.mocked(api.getTopic).mockResolvedValue({ found: false });
    formPlace()?.findButton()?.click();
    await waitFor(() => {
      expect(text(formPlace()?.getElement())).toContain('Topic not found');
    });
    expect(reads()).toBe(4);
  });
});
