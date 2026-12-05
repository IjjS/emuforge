import {
  DescribeRepositoriesCommand,
  GetLifecyclePolicyCommand,
  GetLifecyclePolicyPreviewCommand,
  StartLifecyclePolicyPreviewCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { LIFECYCLE_POLICY_PATH, lifecyclePolicyPath } from '../paths';
import { EXAMPLE_LIFECYCLE_POLICY } from '../policy-text';
import { LifecyclePolicyPage } from './lifecycle-policy-page';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const name = 'team/app';
const endpoint = 'http://127.0.0.1:8326';
const description = 'The preview runs this text. The stored lifecycle policy is not changed.';
const draft = ` ${EXAMPLE_LIFECYCLE_POLICY}\n`;
const firstPage = { repositoryName: name, maxResults: 25 };
const describe = vi.fn();
const readPreview = vi.fn();
const startPreview = vi.fn();
const send = vi.fn();

function complete(digest: string, nextToken?: string) {
  return { status: 'COMPLETE', previewResults: [{ imageDigest: digest }], nextToken };
}

function deferred() {
  let answer!: (value: object) => void;
  const response = new Promise<object>((resolve) => {
    answer = resolve;
  });
  return { response, answer };
}

beforeEach(() => {
  describe.mockReset().mockResolvedValue({ repositories: [{ repositoryName: name }] });
  readPreview.mockReset().mockResolvedValue(complete('sha256:first'));
  startPreview.mockReset().mockResolvedValue({ status: 'COMPLETE' });
  send.mockReset().mockImplementation((command: object) => {
    if (command instanceof DescribeRepositoriesCommand) return describe();
    if (command instanceof GetLifecyclePolicyCommand)
      return Promise.resolve({ lifecyclePolicyText: EXAMPLE_LIFECYCLE_POLICY });
    if (command instanceof GetLifecyclePolicyPreviewCommand) return readPreview(command.input);
    if (command instanceof StartLifecyclePolicyPreviewCommand) return startPreview(command.input);
    throw new Error(`Unexpected request: ${command.constructor.name}`);
  });
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

function open() {
  function Area() {
    const { pageFlash, shown } = useAreaFlash(LIFECYCLE_POLICY_PATH, 0, true);
    return (
      <PageFlashContext.Provider value={pageFlash}>
        <div aria-label="Page results" role="region">
          {shown?.items.map(({ key, item }) => (
            <div key={key}>
              {item.header} {item.content}
            </div>
          ))}
        </div>
        <LifecyclePolicyPage params={{}} connection={{ engineOrigin: endpoint, result: undefined }} />
      </PageFlashContext.Provider>
    );
  }

  return render(
    <MemoryRouter initialEntries={[lifecyclePolicyPath(name)]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function previewButton() {
  return screen.getByRole('button', { name: 'Preview' });
}

function change(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function field() {
  return screen.findByRole('textbox', { name: 'Lifecycle policy document' });
}

function results() {
  return screen.getByRole('region', { name: 'Page results' });
}

it('reads the prior preview after the repository is found, without the draft notice', async () => {
  const repository = deferred();
  describe.mockReturnValueOnce(repository.response);
  open();
  expect(screen.getByText('Loading repository')).toBeInTheDocument();
  expect(readPreview).not.toHaveBeenCalled();
  await act(async () => repository.answer({ repositories: [{ repositoryName: name }] }));
  expect(await screen.findByText('sha256:first')).toBeInTheDocument();
  expect(readPreview.mock.calls).toEqual([[firstPage]]);
  expect(screen.queryByText(description)).toBeNull();
});

it('focuses the document and reports validation before starting a preview', async () => {
  open();
  const input = await field();
  expect(previewButton()).toHaveAccessibleDescription('Preview evaluates the document in this field.');
  change(input, '{}');
  fireEvent.click(previewButton());
  expect(screen.getByText('The text is shorter than 100 characters.')).toBeInTheDocument();
  expect(input).toHaveFocus();
  expect(startPreview).not.toHaveBeenCalled();
});

it.each(['before', 'after'])(
  'keeps the draft and announces the start when the prior read answers %s it',
  async (order) => {
    const previous = deferred();
    const start = deferred();
    const current = deferred();
    readPreview.mockReturnValueOnce(previous.response).mockReturnValueOnce(current.response);
    startPreview.mockReturnValueOnce(start.response);
    open();
    const input = await field();
    change(input, draft);
    fireEvent.click(previewButton());

    await waitFor(() =>
      expect(startPreview.mock.calls).toEqual([[{ repositoryName: name, lifecyclePolicyText: draft }]]),
    );
    expect(previewButton()).toBeDisabled();
    expect(screen.getByText('Starting preview')).toBeInTheDocument();
    expect(input).toBeDisabled();
    fireEvent.click(previewButton());

    if (order === 'before') {
      await act(async () => previous.answer(complete('sha256:old')));
      expect(await screen.findByText('sha256:old')).toBeInTheDocument();
    }
    await act(async () => start.answer({ status: 'COMPLETE' }));
    await waitFor(() => expect(readPreview.mock.calls).toEqual([[firstPage], [firstPage]]));
    expect(results()).toHaveTextContent('Preview of team/app started.');
    expect(screen.getByText(description)).toBeInTheDocument();
    expect(input).toHaveValue(draft);
    await act(async () => current.answer(complete('sha256:new')));
    expect(await screen.findByText('sha256:new')).toBeInTheDocument();
    if (order === 'after') await act(async () => previous.answer(complete('sha256:old')));
    expect(screen.queryByText('sha256:old')).toBeNull();
    expect(screen.getByText('sha256:new')).toBeInTheDocument();
    expect(startPreview).toHaveBeenCalledTimes(1);
    expect(send.mock.calls.map(([command]) => command.constructor.name)).not.toContain('PutLifecyclePolicyCommand');
  },
);

it('returns to the first page of a new preview and retains the selected filter', async () => {
  const tagged = { ...firstPage, filter: { tagStatus: 'TAGGED' } };
  readPreview
    .mockResolvedValueOnce(complete('sha256:all'))
    .mockResolvedValueOnce(complete('sha256:tagged', 'earlier-token'))
    .mockResolvedValueOnce(complete('sha256:second'))
    .mockResolvedValueOnce(complete('sha256:new'));
  const { container } = open();
  expect(await screen.findByText('sha256:all')).toBeInTheDocument();
  const wrapper = createWrapper(container);
  const filter = wrapper.findSelect();
  if (!filter) throw new Error('Expected the preview filter');
  filter.openDropdown();
  filter.selectOptionByValue('tagged');
  expect(await screen.findByText('sha256:tagged')).toBeInTheDocument();
  const next = wrapper.findPagination()?.findNextPageButton();
  if (!next) throw new Error('Expected the next page control');
  next.click();
  expect(await screen.findByText('sha256:second')).toBeInTheDocument();

  fireEvent.click(previewButton());
  expect(await screen.findByText('sha256:new')).toBeInTheDocument();
  expect(readPreview.mock.calls).toEqual([
    [firstPage],
    [tagged],
    [{ ...tagged, nextToken: 'earlier-token' }],
    [tagged],
  ]);
  expect(wrapper.findSelect()?.findTrigger().getElement()).toHaveTextContent('Tagged');
});

it.each([
  ['LifecyclePolicyPreviewInProgressException', 'A preview is running.', 400],
  ['NotImplemented', 'Refused.', 501],
])('keeps the previous preview when starting is refused with %s', async (code, message, status) => {
  startPreview.mockRejectedValueOnce({ name: code, message, $fault: 'client', $metadata: { httpStatusCode: status } });
  open();
  expect(await screen.findByText('sha256:first')).toBeInTheDocument();
  await field();
  fireEvent.click(previewButton());

  if (status === 501) {
    expect(await within(results()).findByText('Not implemented by the emulator', { exact: false })).toBeInTheDocument();
    expect(previewButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  } else {
    expect(await within(results()).findByText(code)).toBeInTheDocument();
    expect(results()).toHaveTextContent(message);
  }
  expect(results()).toHaveTextContent('StartLifecyclePolicyPreview');
  expect(screen.getByText('sha256:first')).toBeInTheDocument();
  expect(screen.queryByText(description)).toBeNull();
  expect(readPreview.mock.calls).toEqual([[firstPage]]);
});
