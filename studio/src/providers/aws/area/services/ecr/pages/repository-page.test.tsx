import type { ECRClient } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useContext, useRef, useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { listImages, type RepositoryImage } from '../images-api';
import {
  editRepositoryPath,
  lifecyclePolicyPath,
  REPOSITORIES_PATH,
  REPOSITORY_DETAIL_PATH,
  repositoryPath,
  repositoryPolicyPath,
} from '../paths';
import { deleteRepository, listRepositoryTags, readRepository } from '../repositories-api';
import { RepositoryPage } from './repository-page';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

vi.mock('../repositories-api', async (original) => ({
  ...(await original<typeof import('../repositories-api')>()),
  readRepository: vi.fn(),
  listRepositoryTags: vi.fn(),
  deleteRepository: vi.fn(),
}));
vi.mock('../images-api', async (original) => ({
  ...(await original<typeof import('../images-api')>()),
  listImages: vi.fn(),
}));

const read = vi.mocked(readRepository);
const readTags = vi.mocked(listRepositoryTags);
const readImages = vi.mocked(listImages);
const drop = vi.mocked(deleteRepository);
const name = 'team/app';
const endpoint = 'http://127.0.0.1:8313';
const emulator = { port: 9313, endpoint: 'https://127.0.0.1:9313' };
const connected = { kind: 'connected', emulator, checkedAt: 0 } as const;
const arn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const repository = { repositoryName: name, repositoryArn: arn };
const found = { kind: 'found', repository } as const;
const digest = 'sha256:' + '1'.repeat(64);
const image: RepositoryImage = { imageDigest: digest, imageTags: ['latest'] };
const operation = 'DescribeRepositories';
const send = vi.fn<(command: { input: object }) => Promise<object>>();
const firstPreview = { status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:preview-first' }] };
const policyReads = ['GetRepositoryPolicy', 'GetLifecyclePolicy', 'GetLifecyclePolicyPreview'] as const;
const firstPreviewInput = { repositoryName: name, maxResults: 25 };
const flashText = 'Repository policy of team/app saved.';

function inputs(operationName: string) {
  return send.mock.calls
    .map(([command]) => command)
    .filter((command) => command.constructor.name === `${operationName}Command`)
    .map((command) => command.input);
}

function deferredReply() {
  let resolve!: (reply: object) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<object>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const responses = new Map<string, () => object | Promise<object>>();

beforeEach(() => {
  vi.resetAllMocks();
  read.mockResolvedValue(found);
  readTags.mockResolvedValue([{ Key: 'purpose', Value: 'development' }]);
  readImages.mockResolvedValue({ items: [image] });
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
  responses.clear();
  responses.set('GetRepositoryPolicyCommand', () => ({ policyText: '{"Statement":[]}' }));
  responses.set('GetLifecyclePolicyCommand', () => ({ lifecyclePolicyText: '{"rules":[]}' }));
  responses.set('GetLifecyclePolicyPreviewCommand', () => firstPreview);
  send.mockImplementation(async (command) => {
    const answer = responses.get(command.constructor.name);
    if (answer === undefined) throw new Error(`Unexpected request: ${command.constructor.name}`);
    return answer();
  });
});

function SavedPolicy() {
  const flash = useContext(PageFlashContext);
  return (
    <button onClick={() => flash.handOver(repositoryPath(name), [{ type: 'success', content: flashText }])}>
      Return to repository
    </button>
  );
}

function renderPage(path = repositoryPath(name), result: AreaConnection['result'] = connected) {
  const resources = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname, search } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    const visitCount = visit.count + Number(visit.pathname !== pathname);
    if (visit.pathname !== pathname) setVisit({ pathname, count: visitCount });
    const flash = useAreaFlash(pathname, visitCount, true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={flash.pageFlash}>
              <div aria-label="Page flash">
                {flash.shown?.items.map(({ key, item }) => (
                  <div key={key}>
                    {item.header}
                    {item.content}
                  </div>
                ))}
              </div>
              <Routes>
                <Route
                  path={REPOSITORY_DETAIL_PATH}
                  element={<RepositoryPage connection={{ engineOrigin: endpoint, result }} />}
                />
                <Route path={REPOSITORIES_PATH} element={<h1>Repositories</h1>} />
                <Route path="/aws/ecr/repositories/edit" element={<h1>Edit repository</h1>} />
                <Route path="/aws/ecr/repositories/policy" element={<SavedPolicy />} />
                <Route path="/aws/ecr/repositories/lifecycle-policy" element={<SavedPolicy />} />
              </Routes>
              <output aria-label="Current address">{pathname + search}</output>
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return resources;
}

it('loads the requested repository, names its resources, and then starts its related reads', async () => {
  const resources = renderPage();
  expect(screen.getByText('Loading repository')).toBeInTheDocument();
  expect(resources).toHaveBeenCalledWith({ word: 'repositories' });
  expect(read).toHaveBeenCalledExactlyOnceWith(endpoint, name, expect.any(AbortSignal));
  expect(readTags).not.toHaveBeenCalled();
  expect(readImages).not.toHaveBeenCalled();
  await screen.findByRole('heading', { name: 'Details' });
  expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument();
  expect(await screen.findByText('development')).toBeInTheDocument();
  expect(await screen.findByText(digest)).toBeInTheDocument();
  expect(readTags).toHaveBeenCalledExactlyOnceWith(endpoint, arn, expect.any(AbortSignal));
  expect(readImages).toHaveBeenCalledExactlyOnceWith(endpoint, name, 'all', undefined, expect.any(AbortSignal));
});

it.each([REPOSITORY_DETAIL_PATH, `${REPOSITORY_DETAIL_PATH}?name=Not+A+Name`])(
  'shows not found without any request for %s',
  (path) => {
    renderPage(path);
    expect(screen.getByRole('heading', { name: 'Repository not found' })).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    expect(readTags).not.toHaveBeenCalled();
    expect(readImages).not.toHaveBeenCalled();
  },
);

it('shows the distinct repository not found state and reads nothing else', async () => {
  read.mockResolvedValueOnce({ kind: 'not-found' });
  renderPage();
  expect(await screen.findByRole('heading', { name: 'Repository not found' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(readTags).not.toHaveBeenCalled();
  expect(readImages).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

const readFailures: Array<{
  caseName: string;
  result: AreaConnection['result'];
  failure: RequestFailure;
  text: string;
}> = [
  {
    caseName: 'engine unreachable',
    result: connected,
    failure: { kind: 'engine-did-not-answer', operation },
    text: 'did not answer',
  },
  {
    caseName: 'emulator not started',
    result: { kind: 'emulator-unreachable', reason: 'not_started', message: '', emulator, checkedAt: 0 },
    failure: { kind: 'emulator-did-not-answer', operation, message: '' },
    text: 'Not started on port 9313',
  },
  {
    caseName: 'emulator unreachable',
    result: connected,
    failure: { kind: 'emulator-did-not-answer', operation, message: '' },
    text: 'The emulator did not answer',
  },
  {
    caseName: '501',
    result: connected,
    failure: { kind: 'not-implemented', operation },
    text: 'The emulator answered 501 Not Implemented for DescribeRepositories',
  },
  {
    caseName: 'access denied',
    result: connected,
    failure: { kind: 'access-denied', operation, message: 'The engine refused the request' },
    text: 'DescribeRepositories was refused: The engine refused the request',
  },
  {
    caseName: 'other refusal',
    result: connected,
    failure: { kind: 'other', operation, code: 'ServerException', message: 'Try later' },
    text: 'ServerException',
  },
];

it.each(readFailures)(
  'keeps $caseName on the whole page and can retry the repository read',
  async ({ result, failure, text }) => {
    read.mockRejectedValueOnce(new RequestError(failure));
    renderPage(repositoryPath(name), result);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(document.body).toHaveTextContent(text);
    if (failure.kind === 'other') expect(screen.getByText(/Try later/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Details' })).not.toBeInTheDocument();
    expect(readTags).not.toHaveBeenCalled();
    expect(readImages).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();

    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Details' })).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  },
);

it('keeps a failed tag read in Resource tags and retries only that read', async () => {
  readTags.mockRejectedValueOnce(
    new RequestError({ kind: 'other', operation: 'ListTagsForResource', code: 'TagFailure' }),
  );
  renderPage();
  const tags = within(await screen.findByRole('table', { name: 'Resource tags' }));
  expect(await tags.findByText('TagFailure')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
  expect(await screen.findByText(digest)).toBeInTheDocument();
  fireEvent.click(tags.getByRole('button', { name: 'Retry' }));
  expect(await tags.findByText('development')).toBeInTheDocument();
  expect(readTags).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(1);
  expect(readImages).toHaveBeenCalledTimes(1);
});

it.each([
  [{ kind: 'other', operation: 'DescribeImages', code: 'ImageFailure' }, 'ImageFailure'],
  [{ kind: 'not-implemented', operation: 'DescribeImages' }, 'Not implemented by the emulator'],
] as const)('keeps the image read failure in Images (%s)', async (failure, text) => {
  readImages.mockRejectedValueOnce(new RequestError(failure));
  renderPage();
  const images = within(await screen.findByRole('table', { name: 'Images' }));
  expect(await images.findByText(text)).toBeInTheDocument();
  if (failure.kind === 'not-implemented') expect(images.getByText(/for DescribeImages/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
  expect(await screen.findByText('development')).toBeInTheDocument();
});

function goToNextPage(tableName: string) {
  const table = createWrapper()
    .findAllTables()
    .find((wrapper) => wrapper.find(`table[aria-label="${tableName}"]`));
  const next = table?.findPagination()?.findNextPageButton()?.getElement();
  if (next === undefined) throw new Error(`Expected Next page for ${tableName}`);
  fireEvent.click(next);
}

it('refreshes the repository, tags and currently shown image page', async () => {
  const second = { ...image, imageDigest: 'sha256:second' };
  readImages.mockResolvedValueOnce({ items: [image], next: 'second' }).mockResolvedValue({ items: [second] });
  renderPage();
  await screen.findByText(digest);
  goToNextPage('Images');
  await screen.findByText(second.imageDigest);
  const header = createWrapper().findContentLayout()?.findHeader()?.getElement();
  if (header === undefined) throw new Error('Expected the repository page header');
  fireEvent.click(within(header).getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(readImages).toHaveBeenCalledTimes(3));
  expect(readImages).toHaveBeenLastCalledWith(endpoint, name, 'all', 'second', expect.any(AbortSignal));
  expect(read).toHaveBeenCalledTimes(2);
  expect(readTags).toHaveBeenCalledTimes(2);
});

it('opens the edit address for the current name', async () => {
  renderPage();
  const edit = await screen.findByRole('link', { name: 'Edit' });
  expect(edit).toHaveAttribute('href', editRepositoryPath(name));
  fireEvent.click(edit);
  expect(await screen.findByRole('heading', { name: 'Edit repository' })).toBeInTheDocument();
});

it('hands the repository delete result to the list without rereading the removed repository', async () => {
  read.mockResolvedValueOnce(found).mockResolvedValue({ kind: 'not-found' });
  drop.mockResolvedValueOnce(undefined);
  renderPage();
  await screen.findByText(digest);
  await screen.findByText('development');
  const [deleteButton] = screen.getAllByRole('button', { name: 'Delete' });
  if (deleteButton === undefined) throw new Error('Expected the repository delete button');
  fireEvent.click(deleteButton);
  const dialog = within(await screen.findByRole('dialog', { name: 'Delete repository team/app?' }));
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: name } });
  fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
  expect(await screen.findByRole('heading', { name: 'Repositories' })).toBeInTheDocument();
  expect(screen.getByLabelText('Page flash')).toHaveTextContent('Repository team/app deleted.');
  expect(screen.queryByText('Repository not found')).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(1);
  expect(readTags).toHaveBeenCalledTimes(1);
  expect(readImages).toHaveBeenCalledTimes(1);
});

it('reads the three policy sections after finding the repository and displays them below Images', async () => {
  const reply = deferredReply();
  read.mockImplementationOnce(async () => {
    await reply.promise;
    return found;
  });
  renderPage();
  expect(send).not.toHaveBeenCalled();
  await act(async () => reply.resolve({}));
  expect(await screen.findByText('sha256:preview-first')).toBeInTheDocument();
  expect(
    screen
      .getAllByRole('heading', { level: 2 })
      .slice(-4)
      .map((heading) => heading.textContent),
  ).toEqual(['Images', 'Repository policy', 'Lifecycle policy', 'Lifecycle policy preview']);
  expect(inputs('GetRepositoryPolicy')).toEqual([{ repositoryName: name }]);
  expect(inputs('GetLifecyclePolicy')).toEqual([{ repositoryName: name }]);
  expect(inputs('GetLifecyclePolicyPreview')).toEqual([firstPreviewInput]);
});

it('keeps a failed repository policy read separate from the other reads', async () => {
  responses.set('GetRepositoryPolicyCommand', () => {
    throw new RequestError({
      kind: 'other',
      operation: 'GetRepositoryPolicy',
      code: 'PolicyFailure',
      message: 'Try later',
    });
  });
  renderPage();
  expect(await screen.findByText('PolicyFailure')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
  expect(await screen.findByText('development')).toBeInTheDocument();
  expect(await screen.findByText(digest)).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Copy lifecycle policy' })).toBeInTheDocument();
  expect(await screen.findByText('sha256:preview-first')).toBeInTheDocument();
});

it('refreshes both policies and the current preview page from the repository header', async () => {
  responses.set('GetLifecyclePolicyPreviewCommand', () => ({ ...firstPreview, nextToken: 'next' }));
  renderPage();
  await screen.findByText('sha256:preview-first');
  goToNextPage('Lifecycle policy preview');
  await waitFor(() => expect(inputs('GetLifecyclePolicyPreview')).toHaveLength(2));
  await screen.findByText('sha256:preview-first');
  const header = createWrapper().findContentLayout()?.findHeader()?.getElement();
  if (header === undefined) throw new Error('Expected the repository page header');
  fireEvent.click(within(header).getByRole('button', { name: 'Refresh' }));
  await waitFor(() => {
    for (const readPolicy of policyReads.slice(0, 2)) expect(inputs(readPolicy)).toHaveLength(2);
    expect(inputs('GetLifecyclePolicyPreview')).toEqual([
      firstPreviewInput,
      { ...firstPreviewInput, nextToken: 'next' },
      { ...firstPreviewInput, nextToken: 'next' },
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(readTags).toHaveBeenCalledTimes(2);
    expect(readImages).toHaveBeenCalledTimes(2);
  });
});

const policyKinds = [
  ['repository', 'Repository', 'GetRepositoryPolicy', 'DeleteRepositoryPolicy', 'RepositoryPolicyNotFoundException'],
  ['lifecycle', 'Lifecycle', 'GetLifecyclePolicy', 'DeleteLifecyclePolicy', 'LifecyclePolicyNotFoundException'],
] as const;

async function confirmPolicyDelete(kind: 'repository' | 'lifecycle') {
  await screen.findByRole('button', { name: `Copy ${kind} policy` });
  fireEvent.click(screen.getByRole('button', { name: `Delete ${kind} policy` }));
  const dialog = within(await screen.findByRole('dialog', { name: `Delete the ${kind} policy of ${name}?` }));
  fireEvent.change(dialog.getByRole('textbox', { name: 'To confirm, type delete.' }), { target: { value: 'delete' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
}

it.each(policyKinds.flatMap((policy) => ['immediate', 'after close'].map((timing) => [...policy, timing] as const)))(
  'keeps the %s policy delete result with a reread answering %s (%s, %s, %s, %s)',
  async (kind, title, getOperation, deleteOperation, missing, timing) => {
    const reply = deferredReply();
    renderPage();
    await screen.findByText('sha256:preview-first');
    responses.set(`${deleteOperation}Command`, () => ({}));
    responses.set(`${getOperation}Command`, () => {
      const failure = new RequestError({ kind: 'other', operation: getOperation, code: missing });
      if (timing === 'immediate') throw failure;
      return reply.promise;
    });

    await confirmPolicyDelete(kind);

    await waitFor(() =>
      expect(screen.getByLabelText('Page flash')).toHaveTextContent(`${title} policy of ${name} deleted.`),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    if (timing === 'after close') {
      expect(screen.queryByText(`No ${kind} policy`)).not.toBeInTheDocument();
      await act(async () => reply.reject(new RequestError({ kind: 'other', operation: getOperation, code: missing })));
    }
    expect(await screen.findByText(`No ${kind} policy`)).toBeInTheDocument();
    expect(screen.getByLabelText('Page flash')).toHaveTextContent(`${title} policy of ${name} deleted.`);
    expect(inputs(deleteOperation)).toEqual([{ repositoryName: name }]);
    expect(inputs(getOperation)).toEqual([{ repositoryName: name }, { repositoryName: name }]);
    expect(inputs('GetLifecyclePolicyPreview')).toEqual([firstPreviewInput]);
    expect(screen.getByText('sha256:preview-first')).toBeInTheDocument();
  },
);

it.each(policyKinds)(
  'keeps the %s delete button unavailable after 501',
  async (kind, _, getOperation, deleteOperation) => {
    renderPage();
    responses.set(`${deleteOperation}Command`, () => {
      throw new RequestError({ kind: 'not-implemented', operation: deleteOperation });
    });
    await confirmPolicyDelete(kind);
    await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(deleteOperation));
    expect(screen.getByLabelText('Page flash')).toHaveTextContent('Not implemented by the emulator');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: `Delete ${kind} policy` });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(`${deleteOperation} is not implemented by the emulator.`);
    expect(inputs(getOperation)).toHaveLength(1);
  },
);

it.each(['immediate', 'after flash'])('keeps the start flash with a preview read answering %s', async (timing) => {
  const reply = deferredReply();
  const nextPreview = { status: 'COMPLETE', previewResults: [{ imageDigest: 'sha256:new-preview' }] };
  responses.set('StartLifecyclePolicyPreviewCommand', () => ({ status: 'IN_PROGRESS' }));
  renderPage();
  await screen.findByText('sha256:preview-first');
  responses.set('GetLifecyclePolicyPreviewCommand', () => (timing === 'immediate' ? nextPreview : reply.promise));
  fireEvent.click(screen.getByRole('button', { name: 'Preview lifecycle policy' }));

  await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Preview of ${name} started.`));
  if (timing === 'after flash') {
    expect(screen.queryByText('sha256:new-preview')).not.toBeInTheDocument();
    await act(async () => reply.resolve(nextPreview));
  }
  expect(await screen.findByText('sha256:new-preview')).toBeInTheDocument();
  expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Preview of ${name} started.`);
  expect(inputs('StartLifecyclePolicyPreview')).toEqual([{ repositoryName: name }]);
  expect(inputs('GetLifecyclePolicyPreview')).toEqual([firstPreviewInput, firstPreviewInput]);
});

it('keeps a pending start through a failed repository refresh and reads the first preview page on retry', async () => {
  const reply = deferredReply();
  responses.set('StartLifecyclePolicyPreviewCommand', () => reply.promise);
  renderPage();
  await screen.findByText('sha256:preview-first');
  await screen.findByRole('button', { name: 'Copy lifecycle policy' });
  const preview = screen.getByRole('button', { name: 'Preview lifecycle policy' });
  fireEvent.click(preview);
  fireEvent.click(preview);
  await waitFor(() =>
    expect(
      createWrapper().findButton('[aria-label="Preview lifecycle policy"]')?.findLoadingIndicator()?.getElement(),
    ).toBeInTheDocument(),
  );
  expect(inputs('StartLifecyclePolicyPreview')).toEqual([{ repositoryName: name }]);

  read.mockRejectedValueOnce(
    new RequestError({ kind: 'other', operation: 'DescribeRepositories', code: 'RepositoryRefreshFailed' }),
  );
  const header = createWrapper().findContentLayout()?.findHeader()?.getElement();
  if (header === undefined) throw new Error('Expected the repository page header');
  fireEvent.click(within(header).getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('RepositoryRefreshFailed')).toBeInTheDocument();
  expect(preview).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Lifecycle policy preview' })).not.toBeInTheDocument();

  await act(async () => reply.resolve({ status: 'IN_PROGRESS' }));
  await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Preview of ${name} started.`));
  expect(inputs('GetLifecyclePolicyPreview')).toEqual([firstPreviewInput, firstPreviewInput]);

  responses.set('GetLifecyclePolicyPreviewCommand', () => ({
    status: 'COMPLETE',
    previewResults: [{ imageDigest: 'sha256:preview-after-retry' }],
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('sha256:preview-after-retry')).toBeInTheDocument();
  expect(inputs('GetLifecyclePolicyPreview')).toEqual([firstPreviewInput, firstPreviewInput, firstPreviewInput]);
  expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Preview of ${name} started.`);
});

it.each(['LifecyclePolicyPreviewInProgressException', 'LifecyclePolicyNotFoundException'])(
  'keeps the displayed preview without rereading after a refused start (%s)',
  async (code) => {
    responses.set('StartLifecyclePolicyPreviewCommand', () => {
      throw new RequestError({ kind: 'other', operation: 'StartLifecyclePolicyPreview', code, message: 'Try later' });
    });
    renderPage();
    await screen.findByText('sha256:preview-first');
    fireEvent.click(screen.getByRole('button', { name: 'Preview lifecycle policy' }));
    await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(code));
    expect(screen.getByLabelText('Page flash')).toHaveTextContent('StartLifecyclePolicyPreview failed');
    expect(screen.getByLabelText('Page flash')).toHaveTextContent('Try later');
    expect(screen.getByText('sha256:preview-first')).toBeInTheDocument();
    expect(inputs('GetLifecyclePolicyPreview')).toEqual([firstPreviewInput]);
  },
);

it('shows 501 and leaves the preview action visible and unavailable', async () => {
  responses.set('StartLifecyclePolicyPreviewCommand', () => {
    throw new RequestError({ kind: 'not-implemented', operation: 'StartLifecyclePolicyPreview' });
  });
  renderPage();
  await screen.findByText('sha256:preview-first');
  await screen.findByRole('button', { name: 'Copy lifecycle policy' });
  const preview = screen.getByRole('button', { name: 'Preview lifecycle policy' });
  fireEvent.click(preview);
  await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent('Not implemented by the emulator'));
  expect(screen.getByLabelText('Page flash')).toHaveTextContent('StartLifecyclePolicyPreview');
  expect(preview).toHaveAttribute('aria-disabled', 'true');
  expect(preview).toHaveAccessibleDescription('StartLifecyclePolicyPreview is not implemented by the emulator.');
  fireEvent.click(preview);
  expect(inputs('StartLifecyclePolicyPreview')).toEqual([{ repositoryName: name }]);
  expect(inputs('GetLifecyclePolicyPreview')).toEqual([firstPreviewInput]);
});

it('reads the new preview without the previous preview token when starting on page 2', async () => {
  let previewPage = 0;
  responses.set('GetLifecyclePolicyPreviewCommand', () => {
    previewPage += 1;
    if (previewPage === 1) return { ...firstPreview, nextToken: 'second-page' };
    return { status: 'COMPLETE', previewResults: [{ imageDigest: `sha256:preview-${String(previewPage)}` }] };
  });
  responses.set('StartLifecyclePolicyPreviewCommand', () => ({ status: 'IN_PROGRESS' }));
  renderPage();
  await screen.findByText('sha256:preview-first');
  goToNextPage('Lifecycle policy preview');
  await screen.findByText('sha256:preview-2');
  fireEvent.click(screen.getByRole('button', { name: 'Preview lifecycle policy' }));
  expect(await screen.findByText('sha256:preview-3')).toBeInTheDocument();
  expect(inputs('GetLifecyclePolicyPreview')).toEqual([
    firstPreviewInput,
    { ...firstPreviewInput, nextToken: 'second-page' },
    firstPreviewInput,
  ]);
});

it.each([repositoryPolicyPath(name), lifecyclePolicyPath(name)])(
  'shows a save handed over from %s once',
  async (path) => {
    renderPage(path);
    fireEvent.click(screen.getByRole('button', { name: 'Return to repository' }));
    await screen.findByRole('heading', { name: 'Repository policy' });
    const flash = within(screen.getByLabelText('Page flash'));
    expect(flash.getAllByText(flashText)).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'Edit' }));
    await screen.findByRole('heading', { name: 'Edit repository' });
    expect(flash.queryByText(flashText)).not.toBeInTheDocument();
  },
);
