import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { listImages, type RepositoryImage } from '../images-api';
import { editRepositoryPath, REPOSITORIES_PATH, REPOSITORY_DETAIL_PATH, repositoryPath } from '../paths';
import { deleteRepository, listRepositoryTags, readRepository } from '../repositories-api';
import { RepositoryPage } from './repository-page';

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

beforeEach(() => {
  vi.resetAllMocks();
  read.mockResolvedValue(found);
  readTags.mockResolvedValue([{ Key: 'purpose', Value: 'development' }]);
  readImages.mockResolvedValue({ items: [image] });
});

function renderPage(path = repositoryPath(name), result: AreaConnection['result'] = connected) {
  const resources = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname, search } = useLocation();
    const flash = useAreaFlash(pathname, Number(pathname !== REPOSITORY_DETAIL_PATH), true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={flash.pageFlash}>
              <div aria-label="Page flash">
                {flash.shown?.items.map(({ key, item }) => (
                  <div key={key}>{item.content}</div>
                ))}
              </div>
              <Routes>
                <Route
                  path={REPOSITORY_DETAIL_PATH}
                  element={<RepositoryPage connection={{ engineOrigin: endpoint, result }} />}
                />
                <Route path={REPOSITORIES_PATH} element={<h1>Repositories</h1>} />
                <Route path="/aws/ecr/repositories/edit" element={<h1>Edit repository</h1>} />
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

it('refreshes the repository, tags and currently shown image page', async () => {
  const second = { ...image, imageDigest: 'sha256:second' };
  readImages.mockResolvedValueOnce({ items: [image], next: 'second' }).mockResolvedValue({ items: [second] });
  renderPage();
  await screen.findByText(digest);
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  await screen.findByText(second.imageDigest);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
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
