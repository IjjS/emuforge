import type { ECRClient, GetLifecyclePolicyPreviewCommand } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import type { ImageChoice } from '../images-api';
import { LifecyclePreview } from './lifecycle-preview';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: GetLifecyclePolicyPreviewCommand) => Promise<object>>();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const operation = 'GetLifecyclePolicyPreview';
const emulator = { endpoint: 'https://127.0.0.1:9313', port: 9313 };
const connection: AreaConnection = { engineOrigin: endpoint, result: undefined };
const pushedAt = new Date('2026-12-01T10:00:00Z');

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

afterEach(() => {
  vi.useRealTimers();
});

function mount(areaConnection = connection, started = 0, showDraftNotice = false) {
  const client = new QueryClient();
  function view(generation: number, showNotice: boolean) {
    return (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <LifecyclePreview
            endpoint={endpoint}
            connection={areaConnection}
            name={name}
            started={generation}
            showDraftNotice={showNotice}
          />
        </QueryClientProvider>
      </MemoryRouter>
    );
  }
  const { container, rerender } = render(view(started, showDraftNotice));
  const wrapper = createWrapper(container);
  return {
    container,
    wrapper,
    update: (generation: number, showNotice = showDraftNotice) => rerender(view(generation, showNotice)),
    choose: (choice: ImageChoice) => {
      const select = wrapper.findSelect();
      if (!select) throw new Error('Expected tag status choices');
      select.openDropdown();
      select.selectOptionByValue(choice);
    },
    pagination: () => {
      const pagination = wrapper.findPagination();
      if (!pagination) throw new Error('Expected preview pagination');
      return pagination;
    },
  };
}

it('shows loading until the emulator answers that no preview exists', async () => {
  send.mockRejectedValueOnce(
    new RequestError({ kind: 'other', operation, code: 'LifecyclePolicyPreviewNotFoundException' }),
  );
  mount();
  expect(screen.getByText('Loading preview')).toBeInTheDocument();
  expect(await screen.findByText('No preview')).toBeInTheDocument();
});

const failures: {
  label: string;
  failure: RequestFailure;
  result?: AreaConnection['result'];
  title: string;
  detail?: string;
}[] = [
  { label: 'engine silence', failure: { kind: 'engine-did-not-answer', operation }, title: 'did not answer' },
  {
    label: 'emulator not started',
    result: { kind: 'emulator-unreachable', reason: 'not_started', message: '', checkedAt: 0, emulator },
    failure: { kind: 'emulator-did-not-answer', operation, message: '' },
    title: 'Not started on port',
  },
  {
    label: 'emulator silence',
    failure: { kind: 'emulator-did-not-answer', operation, message: 'The emulator timed out.' },
    title: 'The emulator did not answer',
    detail: 'The emulator timed out.',
  },
  {
    label: '501',
    failure: { kind: 'not-implemented', operation },
    title: 'Not implemented by the emulator',
    detail:
      'The emulator answered 501 Not Implemented for GetLifecyclePolicyPreview, so Studio cannot show the preview.',
  },
  {
    label: 'access denied',
    failure: { kind: 'access-denied', operation, message: 'Missing permission.' },
    title: 'Access denied',
    detail: 'GetLifecyclePolicyPreview was refused: Missing permission.',
  },
  {
    label: 'other refusal',
    failure: { kind: 'other', operation, code: 'InvalidParameterException', message: 'Bad token' },
    title: 'The preview could not be read',
    detail: 'Bad token',
  },
];

it.each(failures)('shows $label and reads the preview again on Retry', async ({ failure, result, title, detail }) => {
  send.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ status: 'COMPLETE' });
  mount({ ...connection, result });
  expect(await screen.findByText(title, { exact: false })).toBeInTheDocument();
  if (detail !== undefined) expect(screen.getByText(detail, { exact: false })).toBeInTheDocument();
  if (failure.kind === 'other') expect(screen.getByText(failure.code)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Complete')).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(2);
});

it('shows only the running state until a polled answer has results', async () => {
  vi.useFakeTimers();
  send.mockResolvedValueOnce({ status: 'IN_PROGRESS' }).mockResolvedValueOnce({
    status: 'COMPLETE',
    previewResults: [{ imageDigest: 'sha256:finished' }],
    summary: { expiringImageTotalCount: 1 },
  });
  const { wrapper } = mount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2);
  });
  expect(screen.getByText('Preview in progress')).toBeInTheDocument();
  expect(wrapper.findTable()).toBeNull();
  expect(screen.queryByText('Images that would expire:', { exact: false })).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.getByText('sha256:finished')).toBeInTheDocument();
  expect(screen.getByText('Images that would expire: 1')).toBeInTheDocument();
});

it('shows completed preview rows, summary, and folded text with its lossless layout', async () => {
  send.mockResolvedValueOnce({
    status: 'COMPLETE',
    lifecyclePolicyText: '{"rules":[]}',
    previewResults: [
      {
        imageDigest: 'sha256:first',
        imageTags: ['v1', 'latest'],
        imagePushedAt: pushedAt,
        action: { type: 'EXPIRE' },
        appliedRulePriority: 1,
        storageClass: 'STANDARD',
      },
      {
        imageDigest: 'sha256:second',
        action: { type: 'TRANSITION', targetStorageClass: 'ARCHIVE' },
        appliedRulePriority: 2,
        storageClass: 'ARCHIVE',
      },
    ],
    summary: {
      expiringImageTotalCount: 2,
      transitioningImageTotalCounts: [
        { targetStorageClass: 'ARCHIVE', imageTotalCount: 3 },
        { targetStorageClass: 'STANDARD', imageTotalCount: 4 },
      ],
    },
  });
  const { wrapper } = mount();
  expect(await screen.findByText('Complete')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Last preview run' })).toBeInTheDocument();
  for (const line of [
    'Images that would expire: 2',
    'Images that would move to Archive: 3',
    'Images that would move to Standard: 4',
  ]) {
    expect(screen.getByText(line)).toBeInTheDocument();
  }
  const table = wrapper.findTable();
  if (!table) throw new Error('Expected the preview table');
  expect(
    within(table.getElement() as HTMLElement)
      .getAllByRole('columnheader')
      .map((header) => header.textContent),
  ).toEqual(['Tags', 'Digest', 'Pushed', 'Action', 'Rule priority', 'Storage class']);
  expect(table.findRows()).toHaveLength(2);
  expect(table.findBodyCell(1, 2)?.getElement()).toHaveTextContent('sha256:first');
  expect(screen.getByText('v1')).toBeInTheDocument();
  expect(screen.getByText('latest')).toBeInTheDocument();
  expect(table.findBodyCell(2, 1)?.getElement()).toHaveTextContent('Untagged');
  expect(table.findBodyCell(1, 3)?.getElement()).toHaveTextContent(creationDateText(pushedAt));
  expect(screen.getByText("Rows are in the order of the images' digests.")).toBeInTheDocument();
  expect(
    screen.getByText(
      'A preview changes no image. The emulator keeps it as it ran until a new preview starts, even when the policy or the images change.',
    ),
  ).toBeInTheDocument();
  const text = wrapper.findExpandableSection();
  if (!text) throw new Error('Expected previewed text');
  expect(text.findHeader().getElement()).toHaveTextContent('Previewed text');
  const toggle = text.findExpandButton();
  expect(toggle.getElement()).toHaveAttribute('aria-expanded', 'false');
  expect(text.findExpandedContent()).toBeNull();
  toggle.click();
  expect(toggle.getElement()).toHaveAttribute('aria-expanded', 'true');
  expect(text.findExpandedContent()?.find('pre')?.getElement().textContent).toBe('{\n  "rules": []\n}');
});

it.each([
  ['EXPIRED', 'Expired'],
  ['FAILED', 'Failed'],
  ['PAUSED', 'PAUSED'],
])('renders the %s status', async (status, label) => {
  send.mockResolvedValueOnce({ status });
  mount();
  expect(await screen.findByText(label)).toBeInTheDocument();
  expect(screen.queryByText('Preview in progress')).toBeNull();
});

it.each(['tagged', 'untagged'] as const)('distinguishes empty all images from empty %s', async (choice) => {
  send.mockResolvedValue({ status: 'COMPLETE' });
  const { wrapper, choose } = mount();
  expect(await screen.findByText('No images would be affected')).toBeInTheDocument();
  expect(wrapper.findSelect()?.findTrigger().getElement()).toHaveTextContent('All images');
  choose(choice);
  expect(await screen.findByText('No images match')).toBeInTheDocument();
  expect(wrapper.findSelect()?.findTrigger().getElement()).toHaveTextContent(
    choice === 'tagged' ? 'Tagged' : 'Untagged',
  );
});

it.each([
  { width: 390, rows: [{ imageDigest: 'sha256:first' }], hint: true },
  { width: 1280, rows: [{ imageDigest: 'sha256:first' }], hint: false },
  { width: 390, rows: [], hint: false },
])('shows the overflow cue only when rows overflow at width $width (hint: $hint)', async ({ width, rows, hint }) => {
  // jsdom does not measure the scroll pane.
  const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? 781 : 0;
  });
  const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? width : 0;
  });
  try {
    send.mockResolvedValueOnce({ status: 'COMPLETE', previewResults: rows });
    mount();
    const cue = 'Scroll sideways for more columns.';
    const table = await screen.findByRole('table', {
      name: hint ? `Lifecycle policy preview. ${cue}` : 'Lifecycle policy preview',
    });
    expect(table).toBeInTheDocument();
    if (hint) {
      expect(screen.getByText(cue)).toBeVisible();
    } else {
      expect(screen.queryByText(cue)).toBeNull();
    }
  } finally {
    scrollWidth.mockRestore();
    clientWidth.mockRestore();
  }
});

it('keeps the table and focused filter mounted while a new choice loads', async () => {
  let resolve!: (answer: object) => void;
  const filtered = new Promise<object>((done) => {
    resolve = done;
  });
  send
    .mockResolvedValueOnce({ status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:first' }] })
    .mockReturnValueOnce(filtered);
  const { wrapper, choose } = mount();
  await screen.findByText('sha256:first');
  const table = wrapper.findTable()?.getElement();
  const trigger = wrapper.findSelect()?.findTrigger().getElement();
  if (!table || !(trigger instanceof HTMLElement)) throw new Error('Expected the preview table and tag status filter');
  trigger.focus();
  choose('untagged');

  expect(wrapper.findTable()?.getElement()).toBe(table);
  expect(wrapper.findSelect()?.findTrigger().getElement()).toBe(trigger);
  expect(trigger).toHaveFocus();
  expect(wrapper.findTable()?.findLoadingText()?.getElement()).toHaveTextContent('Loading preview');
  expect(screen.queryByText('sha256:first')).toBeNull();

  resolve({ status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:untagged' }] });
  await screen.findByText('sha256:untagged');
  expect(wrapper.findTable()?.getElement()).toBe(table);
  expect(trigger).toHaveFocus();
});

it('uses the page tokens for Next, Previous and Refresh, then returns to page one on a filter change', async () => {
  send.mockImplementation(async ({ input }) => {
    if (input.filter) return { status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:tagged' }] };
    if (input.nextToken) return { status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:second' }] };
    return { status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:first' }], nextToken: 'second' };
  });
  const { choose, pagination } = mount();
  await screen.findByText('sha256:first');
  pagination().findNextPageButton().click();
  await screen.findByText('sha256:second');
  expect(pagination().findNextPageButton().isDisabled()).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(send.mock.calls.at(-1)?.[0].input).toStrictEqual({
    repositoryName: name,
    maxResults: 25,
    nextToken: 'second',
  });
  pagination().findPreviousPageButton().click();
  await screen.findByText('sha256:first');
  expect(send.mock.calls.at(-1)?.[0].input).toStrictEqual({ repositoryName: name, maxResults: 25 });

  pagination().findNextPageButton().click();
  await screen.findByText('sha256:second');
  choose('tagged');
  await screen.findByText('sha256:tagged');
  expect(send.mock.calls.at(-1)?.[0].input).toStrictEqual({
    repositoryName: name,
    maxResults: 25,
    filter: { tagStatus: 'TAGGED' },
  });
  expect(pagination().findPreviousPageButton().isDisabled()).toBe(true);
});

it('drops the earlier tokens on a start and keeps the tagged choice', async () => {
  send
    .mockResolvedValueOnce({ status: 'COMPLETE' })
    .mockResolvedValueOnce({
      status: 'COMPLETE',
      nextToken: 'earlier-second',
      previewResults: [{ imageDigest: 'sha256:earlier-first' }],
    })
    .mockResolvedValueOnce({ status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:earlier-second' }] })
    .mockResolvedValueOnce({ status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:new-first' }] });
  const { choose, pagination, update, wrapper } = mount();
  await screen.findByText('No images would be affected');
  choose('tagged');
  await screen.findByText('sha256:earlier-first');
  pagination().findNextPageButton().click();
  await screen.findByText('sha256:earlier-second');
  send.mockClear();

  update(1);
  await screen.findByText('sha256:new-first');
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { repositoryName: name, maxResults: 25, filter: { tagStatus: 'TAGGED' } },
  ]);
  expect(wrapper.findSelect()?.findTrigger().getElement()).toHaveTextContent('Tagged');
  expect(pagination().findPreviousPageButton().isDisabled()).toBe(true);
  expect(pagination().findNextPageButton().isDisabled()).toBe(true);
  expect(pagination().findPageNumbers()).toHaveLength(1);
});

it('shows the S6 sentence only when the caller asks for it', async () => {
  send.mockResolvedValueOnce({ status: 'COMPLETE' });
  const { update } = mount();
  const notice = 'The preview runs this text. The stored lifecycle policy is not changed.';
  expect(await screen.findByText('Complete')).toBeInTheDocument();
  expect(screen.queryByText(notice)).toBeNull();
  update(0, true);
  expect(screen.getByText(notice)).toBeInTheDocument();
});

it('renders markup from the emulator as literal text and preserves the original preview document', async () => {
  const markup = '<b>x</b>';
  const text = '{"message" : "<b>x</b>"}';
  send.mockResolvedValueOnce({
    status: 'COMPLETE',
    lifecyclePolicyText: text,
    previewResults: [{ imageDigest: markup, imageTags: [markup] }],
  });
  const { wrapper, container } = mount();
  expect(await screen.findAllByText(markup)).toHaveLength(2);
  wrapper.findExpandableSection()?.findExpandButton().click();
  expect(container.querySelector('pre')?.textContent).toBe(text);
  expect(container.querySelector('b')).toBeNull();
});
