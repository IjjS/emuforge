import type { ECRClient } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { imageListingKey, useImagesListing } from '../image-queries';
import { IMAGE_PATH, REPOSITORY_DETAIL_PATH, imagePath, repositoryPath } from '../paths';
import { ImagePage } from './image-page';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const name = 'team/app.v2';
const digest = 'sha256:aabb';
const otherDigest = 'sha256:ccdd';
const engineOrigin = 'http://127.0.0.1:8330';
const emulator = { endpoint: 'https://127.0.0.1:9330', port: 9330 };
const send = vi.fn<(command: { input: object }) => Promise<object>>();
const imageId = { imageDigest: digest };
const manifest = { images: [{ imageManifest: '{}' }] };
const notFound = { name: 'ImageNotFoundException', $fault: 'client', $metadata: { httpStatusCode: 400 } };
const unavailable = { $metadata: { httpStatusCode: 501 } };
const denied = {
  name: 'AccessDeniedException',
  $fault: 'client',
  $metadata: { httpStatusCode: 403 },
  message: 'The engine refused access',
};
const noScan = { ...notFound, name: 'ScanNotFoundException' };

function scanAnswer(status: string, marker?: string, nextToken?: string) {
  return {
    imageScanStatus: { status, description: marker },
    imageScanFindings: { findings: marker === undefined ? [] : [{ name: marker }] },
    nextToken,
  };
}

function row(tags = ['one', 'two'], status = 'ACTIVE', value = digest) {
  return { imageDetails: [{ imageDigest: value, imageTags: tags, imageStatus: status }] };
}

function commands() {
  return send.mock.calls.map(([command]) => [command.constructor.name.replace(/Command$/, ''), command.input]);
}

function deferred() {
  let resolve!: (reply: object) => void;
  const promise = new Promise<object>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let readImage: typeof send;
let readManifest: typeof send;
let deleteTag: typeof send;
let updateStorage: typeof send;
let readScan: typeof send;
let startScan: typeof send;
let listReferrers: typeof send;
let readSigning: typeof send;
let readReplication: typeof send;

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
  readImage = vi.fn<typeof send>().mockResolvedValue(row());
  readManifest = vi.fn<typeof send>().mockResolvedValue(manifest);
  deleteTag = vi.fn<typeof send>().mockResolvedValue({ imageIds: [{ imageTag: 'two' }] });
  updateStorage = vi.fn<typeof send>().mockResolvedValue({});
  readScan = vi.fn<typeof send>().mockRejectedValue(noScan);
  startScan = vi.fn<typeof send>().mockResolvedValue({ imageScanStatus: { status: 'PENDING' } });
  listReferrers = vi.fn<typeof send>().mockResolvedValue({});
  readSigning = vi.fn<typeof send>().mockResolvedValue({});
  readReplication = vi.fn<typeof send>().mockResolvedValue({});
  send.mockImplementation((command) => {
    switch (command.constructor.name) {
      case 'DescribeImagesCommand':
        return readImage(command);
      case 'BatchGetImageCommand':
        return readManifest(command);
      case 'BatchDeleteImageCommand':
        return deleteTag(command);
      case 'UpdateImageStorageClassCommand':
        return updateStorage(command);
      case 'DescribeImageScanFindingsCommand':
        return readScan(command);
      case 'StartImageScanCommand':
        return startScan(command);
      case 'ListImageReferrersCommand':
        return listReferrers(command);
      case 'DescribeImageSigningStatusCommand':
        return readSigning(command);
      case 'DescribeImageReplicationStatusCommand':
        return readReplication(command);
      default:
        throw new Error(`Unexpected request ${command.constructor.name}`);
    }
  });
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

function Repository() {
  useImagesListing(engineOrigin, name, 'all');
  return <h1>Repository</h1>;
}

function open(path = imagePath(name, digest), result?: AreaConnection['result']) {
  const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
  const resources = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const address = useLocation();
    const flash = useAreaFlash(address.pathname, address.pathname === IMAGE_PATH ? 1 : 2, true);
    return (
      <AreaRootContext.Provider value={root}>
        <PageResourcesContext.Provider value={resources}>
          <PageFlashContext.Provider value={flash.pageFlash}>
            <div ref={root}>
              <div aria-label="Page flash">
                {flash.shown?.items.map(({ key, item }) => (
                  <div key={key}>
                    {item.header}
                    {item.content}
                  </div>
                ))}
              </div>
              <Link to={imagePath(name, otherDigest)}>Another image</Link>
              <Routes>
                <Route path={IMAGE_PATH} element={<ImagePage connection={{ engineOrigin, result }} params={{}} />} />
                <Route path={REPOSITORY_DETAIL_PATH} element={<Repository />} />
              </Routes>
            </div>
          </PageFlashContext.Provider>
        </PageResourcesContext.Provider>
      </AreaRootContext.Provider>
    );
  }
  return {
    ...render(
      <MemoryRouter initialEntries={[path]}>
        <QueryClientProvider client={client}>
          <Area />
        </QueryClientProvider>
      </MemoryRouter>,
    ),
    client,
    resources,
  };
}

async function openRemoval(tag = 'two') {
  const opener = await screen.findByRole('button', { name: `Remove tag ${tag}` });
  opener.focus();
  fireEvent.click(opener);
  return screen.findByRole('dialog', { name: `Remove tag ${tag}?` });
}

function confirm(dialog: HTMLElement, only = false) {
  if (only)
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'To confirm, type delete.' }), {
      target: { value: 'delete' },
    });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove tag' }));
}

function pageFlash() {
  return within(screen.getByLabelText('Page flash'));
}

it.each([
  ['', 'Repository not found', 'Go to Repositories', '/aws/ecr/repositories'],
  ['?name=INVALID', 'Repository not found', 'Go to Repositories', '/aws/ecr/repositories'],
  [`?name=${encodeURIComponent(name)}`, 'Image not found', 'Go to repository', repositoryPath(name)],
  [`?name=${encodeURIComponent(name)}&digest=latest`, 'Image not found', 'Go to repository', repositoryPath(name)],
  [
    `?name=${encodeURIComponent(name)}&digest=sha256%3Axyz`,
    'Image not found',
    'Go to repository',
    repositoryPath(name),
  ],
])('rejects an invalid address (%s) without a request', (search, title, link, href) => {
  open(IMAGE_PATH + search);
  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', href);
  expect(send).not.toHaveBeenCalled();
});

it('decodes the address, shows loading, and reads every section once for the found image', async () => {
  const reply = deferred();
  readImage.mockReturnValueOnce(reply.promise);
  const { resources } = open();
  expect(screen.getByText('Loading image')).toBeInTheDocument();
  expect(commands()).toEqual([['DescribeImages', { repositoryName: name, imageIds: [imageId] }]]);
  await act(async () => {
    reply.resolve(row());
  });
  expect(await screen.findByRole('heading', { level: 1, name: digest })).toBeInTheDocument();
  for (const section of [
    'Details',
    'Tags',
    'Storage class',
    'Scan',
    'Manifest',
    'Referrers',
    'Signing status',
    'Replication status',
  ]) {
    expect(await screen.findByRole('heading', { name: section })).toBeInTheDocument();
  }
  expect(resources).toHaveBeenCalledWith(expect.objectContaining({ word: 'images' }));
  expect(commands()).toEqual([
    ['DescribeImages', { repositoryName: name, imageIds: [imageId] }],
    ['DescribeImageScanFindings', { repositoryName: name, imageId, maxResults: 25 }],
    ['BatchGetImage', { repositoryName: name, imageIds: [imageId] }],
    [
      'ListImageReferrers',
      { repositoryName: name, subjectId: imageId, filter: { artifactStatus: 'ANY' }, maxResults: 25 },
    ],
    ['DescribeImageSigningStatus', { repositoryName: name, imageId }],
    ['DescribeImageReplicationStatus', { repositoryName: name, imageId }],
  ]);
});

it.each([
  ['ImageNotFoundException', 'Image not found', 'Go to repository', repositoryPath(name)],
  ['RepositoryNotFoundException', 'Repository not found', 'Go to Repositories', '/aws/ecr/repositories'],
])('shows %s without requesting a section', async (code, title, link, href) => {
  readImage.mockRejectedValueOnce({ name: code, $fault: 'client', $metadata: { httpStatusCode: 400 } });
  open();
  expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', href);
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  ['engine unreachable', new TypeError('Failed to fetch'), undefined, 'did not answer'],
  [
    'emulator not started',
    { name: 'EmulatorUnavailable', $fault: 'client', $metadata: { httpStatusCode: 502 } },
    'not_started',
    'Not started on port',
  ],
  [
    'emulator unreachable',
    { name: 'EmulatorUnavailable', $fault: 'client', $metadata: { httpStatusCode: 502 } },
    'connect_error',
    'Not answering at',
  ],
  ['unimplemented', unavailable, undefined, 'for DescribeImages'],
  ['denied', denied, undefined, 'The engine refused access'],
  [
    'refused',
    { name: 'ServerException', $fault: 'client', $metadata: { httpStatusCode: 500 }, message: 'Image read refused' },
    undefined,
    'Image read refused',
  ],
] as const)('isolates an image read failure (%s) until Retry', async (_case, failure, reason, message) => {
  readImage.mockRejectedValueOnce(failure);
  open(
    undefined,
    reason === undefined
      ? undefined
      : { kind: 'emulator-unreachable', emulator, reason, message: 'Unavailable', checkedAt: 0 },
  );
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.getAllByText(new RegExp(message)).length).toBeGreaterThan(0);
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(retry);
  expect(await screen.findByRole('region', { name: 'Manifest text' })).toBeInTheDocument();
  expect(readImage).toHaveBeenCalledTimes(2);
});

it('isolates a manifest failure and refreshes the image and manifest together', async () => {
  readManifest.mockRejectedValueOnce({
    name: 'ServerException',
    $fault: 'client',
    $metadata: { httpStatusCode: 500 },
    message: 'Bad manifest',
  });
  open();
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
  for (const section of ['Details', 'Tags', 'Storage class']) {
    expect(screen.getByRole('heading', { name: section })).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('region', { name: 'Manifest text' })).toBeInTheDocument();
  expect(readImage).toHaveBeenCalledTimes(2);
  expect(readManifest).toHaveBeenCalledTimes(2);
});

it('reads a second digest on the same route and abandons the previous dialog and action state', async () => {
  readImage.mockImplementation(async ({ input }) => {
    const request = input as { imageIds: { imageDigest: string }[] };
    const value = request.imageIds[0]?.imageDigest;
    return row(value === otherDigest ? ['new-tag'] : ['one', 'two'], 'ACTIVE', value);
  });
  open();
  await openRemoval();
  fireEvent.click(screen.getByRole('link', { name: 'Another image' }));
  expect(await screen.findByRole('heading', { name: otherDigest })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Remove tag new-tag' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Remove tag two' })).not.toBeInTheDocument();
  expect(commands()).toContainEqual([
    'DescribeImages',
    { repositoryName: name, imageIds: [{ imageDigest: otherDigest }] },
  ]);
});

it('removes by lookup and tag only, reloads the digest, and refreshes the listing on return', async () => {
  readImage
    .mockResolvedValueOnce(row())
    .mockResolvedValueOnce(row())
    .mockResolvedValue(row(['one']));
  const { client } = open();
  const key = [...imageListingKey(name, 'all'), null];
  client.setQueryData(key, { items: row().imageDetails });
  await screen.findByRole('region', { name: 'Manifest text' });
  confirm(await openRemoval());
  expect(await pageFlash().findByText(/removed\.$/)).toHaveTextContent('Tag two removed.');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Remove tag two' })).not.toBeInTheDocument();
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(
    commands()
      .filter(([operation]) => operation === 'DescribeImages' || operation === 'BatchDeleteImage')
      .slice(1),
  ).toEqual([
    ['DescribeImages', { repositoryName: name, imageIds: [imageId] }],
    ['BatchDeleteImage', { repositoryName: name, imageIds: [{ imageTag: 'two' }] }],
    ['DescribeImages', { repositoryName: name, imageIds: [imageId] }],
  ]);
});

it.each(['before', 'after'] as const)(
  'hands over the last-tag result when Refresh answers %s the action read',
  async (order) => {
    const refresh = deferred();
    const action = deferred();
    readImage
      .mockResolvedValueOnce(row(['one']))
      .mockReturnValueOnce(refresh.promise)
      .mockResolvedValueOnce(row(['one']))
      .mockReturnValueOnce(action.promise);
    deleteTag.mockResolvedValueOnce({ imageIds: [{ imageTag: 'one' }] });
    open();
    await screen.findByRole('region', { name: 'Manifest text' });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    confirm(await openRemoval('one'), true);
    await waitFor(() => expect(readImage).toHaveBeenCalledTimes(4));
    if (order === 'before') {
      await act(async () => {
        refresh.resolve({ imageDetails: [] });
      });
      expect(await screen.findByRole('heading', { name: 'Image not found' })).toBeInTheDocument();
    }
    await act(async () => {
      action.resolve({ imageDetails: [] });
    });
    expect(await screen.findByRole('heading', { name: 'Repository' })).toBeInTheDocument();
    if (order === 'after')
      await act(async () => {
        refresh.resolve({ imageDetails: [] });
      });
    expect(pageFlash().getByText(/image had no other tag/)).toHaveTextContent(
      'Tag one removed. The image had no other tag and was deleted.',
    );
    expect(commands()).toContainEqual(['DescribeImages', { repositoryName: name, maxResults: 25 }]);
  },
);

it.each(['before', 'after'] as const)(
  'keeps the successful tag flash when Refresh returns %s the confirmation closes',
  async (order) => {
    const refresh = deferred();
    const action = deferred();
    readImage
      .mockResolvedValueOnce(row())
      .mockReturnValueOnce(refresh.promise)
      .mockResolvedValueOnce(row())
      .mockReturnValueOnce(action.promise);
    open();
    await screen.findByRole('region', { name: 'Manifest text' });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    confirm(await openRemoval());
    await waitFor(() => expect(readImage).toHaveBeenCalledTimes(4));
    if (order === 'before')
      await act(async () => {
        refresh.resolve(row(['from-refresh']));
      });
    await act(async () => {
      action.resolve(row(['from-action']));
    });
    expect(await pageFlash().findByText(/removed\.$/)).toHaveTextContent('Tag two removed.');
    if (order === 'after')
      await act(async () => {
        refresh.resolve(row(['from-refresh']));
      });
    expect(
      await screen.findByRole('button', { name: `Remove tag from-${order === 'after' ? 'refresh' : 'action'}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  },
);

it.each([
  ['the tag is absent', () => Promise.resolve(row(['one']))],
  ['the digest is not found', () => Promise.reject(notFound)],
] as const)(
  'keeps the moved-tag dialog open, skips deletion, and refreshes the tags when %s',
  async (_case, lookup) => {
    readImage
      .mockResolvedValueOnce(row())
      .mockImplementationOnce(lookup)
      .mockResolvedValueOnce(row(['one']));
    open();
    const dialog = await openRemoval();
    confirm(dialog);
    await waitFor(() =>
      expect(createWrapper(dialog).findAlert()?.findContent().getElement()).toHaveTextContent(
        'Tag two no longer names this image. Nothing was removed.',
      ),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove tag two' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Remove tag one' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Remove tag two?' })).toBe(dialog);
    expect(deleteTag).not.toHaveBeenCalled();
    expect(commands().filter(([operation]) => operation === 'DescribeImages')).toEqual([
      ['DescribeImages', { repositoryName: name, imageIds: [imageId] }],
      ['DescribeImages', { repositoryName: name, imageIds: [imageId] }],
      ['DescribeImages', { repositoryName: name, imageIds: [imageId] }],
    ]);
  },
);

it.each([
  ['lookup', 'DescribeImages', unavailable, 'Not implemented by the emulator', true],
  ['delete', 'BatchDeleteImage', unavailable, 'Not implemented by the emulator', true],
  ['lookup', 'DescribeImages', denied, 'The engine refused access', false],
  ['delete', 'BatchDeleteImage', denied, 'The engine refused access', false],
  ['lookup', 'DescribeImages', new TypeError('Failed to fetch'), 'did not answer', false],
  [
    'delete',
    'BatchDeleteImage',
    { name: 'EmulatorTimeout', $fault: 'client', $metadata: { httpStatusCode: 504 }, message: 'Emulator timed out' },
    'Emulator timed out',
    false,
  ],
  [
    'delete',
    'BatchDeleteImage',
    { name: 'ServerException', $fault: 'client', $metadata: { httpStatusCode: 500 }, message: 'Other refusal' },
    'Other refusal',
    false,
  ],
] as const)(
  'reports a thrown %s failure in the dialog (%s, %s)',
  async (stage, operation, error, message, disabled) => {
    open();
    const dialog = await openRemoval();
    (stage === 'lookup' ? readImage : deleteTag).mockRejectedValueOnce(error);
    confirm(dialog);
    const alert = await within(dialog).findByRole('group', { name: (name) => name.includes(message) });
    expect(alert).toHaveFocus();
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(operation);
    const retry = within(dialog).getByRole('button', { name: 'Remove tag' });
    if (disabled) expect(retry).toBeDisabled();
    else expect(retry).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    for (const tag of ['one', 'two']) {
      const control = screen.getByRole('button', { name: `Remove tag ${tag}` });
      if (disabled) expect(control).toHaveAttribute('aria-disabled', 'true');
      else expect(control).toBeEnabled();
    }
  },
);

it.each([
  [{}, 'The emulator did not report the tag as removed.'],
  [
    { failureCode: 'ImageTagDoesNotMatchDigest', failureReason: 'The emulator refused the removal' },
    'ImageTagDoesNotMatchDigest: The emulator refused the removal',
  ],
])('keeps an unsuccessful deletion response in the dialog (%j)', async (failure, message) => {
  deleteTag.mockResolvedValueOnce({ failures: [failure] });
  open();
  const dialog = await openRemoval();
  confirm(dialog);
  expect(await within(dialog).findByRole('group', { name: (name) => name.includes(message) })).toHaveTextContent(
    message,
  );
});

it.each([
  ['Archive', 'ARCHIVE', 'ACTIVE', 'ARCHIVED', `Image ${digest} archived.`, 'Restore'],
  ['Restore', 'STANDARD', 'ARCHIVED', 'ACTIVATING', `Restore of image ${digest} started.`, 'Restoring'],
] as const)(
  '%s sends the target class, then presents the re-read and result',
  async (label, target, start, next, message, result) => {
    readImage.mockResolvedValueOnce(row(['one'], start)).mockResolvedValue(row(['one'], next));
    const { container } = open();
    const button = await screen.findByRole('button', { name: label });
    const update = deferred();
    updateStorage.mockReturnValueOnce(update.promise);
    fireEvent.click(button);
    expect(
      createWrapper(container)
        .findAllButtons()
        .some((control) => control.findLoadingIndicator() !== null),
    ).toBe(true);
    fireEvent.click(button);
    expect(updateStorage).toHaveBeenCalledTimes(1);
    expect(commands()).toContainEqual([
      'UpdateImageStorageClass',
      { repositoryName: name, imageId, targetStorageClass: target },
    ]);
    await act(async () => {
      update.resolve({});
    });
    await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(message));
    if (result === 'Restore') expect(await screen.findByRole('button', { name: result })).toBeInTheDocument();
    else expect(await screen.findByText(result)).toBeInTheDocument();
    expect(readImage).toHaveBeenCalledTimes(2);
  },
);

it.each([
  [denied, 'The engine refused access', false],
  [unavailable, 'Not implemented by the emulator', true],
] as const)('keeps a refused storage action and reports its operation (%j)', async (error, message, disabled) => {
  updateStorage.mockRejectedValueOnce(error);
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
  expect(await pageFlash().findByText(message, { exact: false })).toBeInTheDocument();
  expect(screen.getByLabelText('Page flash')).toHaveTextContent('UpdateImageStorageClass');
  const archive = screen.getByRole('button', { name: 'Archive' });
  if (disabled) expect(archive).toHaveAttribute('aria-disabled', 'true');
  else expect(archive).toBeEnabled();
  expect(readImage).toHaveBeenCalledTimes(1);
});

it('polls after restoring until the emulator reports an active image', async () => {
  vi.useFakeTimers();
  focusManager.setFocused(true);
  readImage
    .mockResolvedValueOnce(row(['one'], 'ARCHIVED'))
    .mockResolvedValueOnce(row(['one'], 'ACTIVATING'))
    .mockResolvedValueOnce(row(['one'], 'ACTIVE'));
  open();
  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  await advance(10);
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  await advance(10);
  expect(screen.getByText('Restoring')).toBeInTheDocument();
  expect(readImage).toHaveBeenCalledTimes(2);
  await advance(1001);
  expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
  expect(readImage).toHaveBeenCalledTimes(3);
  await advance(3000);
  expect(readImage).toHaveBeenCalledTimes(3);
});

it.each([
  ['Archive', 'ACTIVE', 'ARCHIVED', `Image ${digest} archived.`, 'before'],
  ['Archive', 'ACTIVE', 'ARCHIVED', `Image ${digest} archived.`, 'after'],
  ['Restore', 'ARCHIVED', 'ACTIVATING', `Restore of image ${digest} started.`, 'before'],
  ['Restore', 'ARCHIVED', 'ACTIVATING', `Restore of image ${digest} started.`, 'after'],
] as const)(
  'keeps the %s result when the new status becomes available %s the action settles',
  async (label, start, next, message, order) => {
    const refresh = deferred();
    const update = deferred();
    const updatedRead = deferred();
    readImage
      .mockResolvedValueOnce(row(['one'], start))
      .mockReturnValueOnce(refresh.promise)
      .mockReturnValue(updatedRead.promise);
    updateStorage.mockReturnValue(update.promise);
    open();
    fireEvent.click(await screen.findByRole('button', { name: label }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    if (order === 'before') {
      await act(async () => {
        refresh.resolve(row(['one'], next));
      });
      await waitFor(() =>
        expect(screen.getByText(next === 'ACTIVATING' ? 'Activating' : 'Archived')).toBeInTheDocument(),
      );
    }
    await act(async () => {
      update.resolve({});
    });
    await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(message));
    await act(async () => {
      updatedRead.resolve(row(['two'], next));
    });
    if (order === 'after')
      await act(async () => {
        refresh.resolve(row(['one'], start));
      });
    expect(await screen.findByRole('button', { name: 'Remove tag two' })).toBeInTheDocument();
    expect(screen.getByLabelText('Page flash')).toHaveTextContent(message);
    if (next === 'ACTIVATING') expect(screen.getByText('Restoring')).toBeInTheDocument();
    else expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  },
);

it('keeps Details and the other sections visible when the scan read fails', async () => {
  readScan.mockRejectedValueOnce(denied);
  open();
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.getByText('DescribeImageScanFindings was refused: The engine refused access')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
  expect(await screen.findByRole('region', { name: 'Manifest text' })).toBeInTheDocument();
  for (const empty of ['No referrers', 'No signing status', 'No replication status']) {
    expect(await screen.findByText(empty)).toBeInTheDocument();
  }
  fireEvent.click(retry);
  expect(await screen.findByText('No scan')).toBeInTheDocument();
  expect(readScan).toHaveBeenCalledTimes(2);
  expect(readImage).toHaveBeenCalledTimes(1);
  expect(listReferrers).toHaveBeenCalledTimes(1);
});

it('refreshes all reads and resets findings and referrers to the first page', async () => {
  readScan
    .mockResolvedValueOnce(scanAnswer('COMPLETE', 'First finding', 'scan-next'))
    .mockResolvedValueOnce(scanAnswer('COMPLETE', 'Second finding'))
    .mockResolvedValueOnce(scanAnswer('COMPLETE', 'Refreshed finding'));
  listReferrers
    .mockResolvedValueOnce({ referrers: [{ digest: 'sha256:1111' }], nextToken: 'referrers-next' })
    .mockResolvedValueOnce({ referrers: [{ digest: 'sha256:2222' }] })
    .mockResolvedValueOnce({ referrers: [{ digest: 'sha256:3333' }] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Next findings page' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Next referrers page' }));
  const findings = within(await screen.findByRole('table', { name: 'Findings' }));
  expect(await findings.findByRole('rowheader', { name: 'Second finding' })).toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'sha256:2222' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('rowheader', { name: 'Refreshed finding' })).toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'sha256:3333' })).toBeInTheDocument();
  expect(screen.queryByRole('rowheader', { name: 'Second finding' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'sha256:2222' })).not.toBeInTheDocument();
  expect(readScan.mock.calls.map(([command]) => Reflect.get(command.input, 'nextToken'))).toEqual([
    undefined,
    'scan-next',
    undefined,
  ]);
  expect(listReferrers.mock.calls.map(([command]) => Reflect.get(command.input, 'nextToken'))).toEqual([
    undefined,
    'referrers-next',
    undefined,
  ]);
  for (const read of [readImage, readManifest, readSigning, readReplication]) expect(read).toHaveBeenCalledTimes(2);
});

it('keeps Refresh focused and pending until the remounted referrers read settles', async () => {
  open();
  await screen.findByText('No referrers');
  const reply = deferred();
  listReferrers.mockReturnValueOnce(reply.promise);
  const refresh = screen.getByRole('button', { name: 'Refresh' });
  refresh.focus();
  await act(async () => fireEvent.click(refresh));

  expect(screen.getByRole('button', { name: 'Refreshing image' })).toBe(refresh);
  expect(refresh).toHaveFocus();
  expect(refresh).toHaveAttribute('aria-disabled', 'true');
  expect(refresh).toBeEnabled();
  expect(screen.queryByText('Image refresh complete.')).not.toBeInTheDocument();
  fireEvent.click(refresh);
  expect(readImage).toHaveBeenCalledTimes(2);
  expect(listReferrers).toHaveBeenCalledTimes(2);

  await act(async () => reply.resolve({}));
  const completion = await screen.findByText('Image refresh complete.');
  expect(completion.closest('.aws-area-announcer')).toHaveAttribute('aria-live', 'polite');
  expect(screen.getByRole('button', { name: 'Refresh' })).toBe(refresh);
  expect(refresh).toHaveFocus();
  expect(refresh).not.toHaveAttribute('aria-disabled');
});

it('announces refresh completion after a section read fails and shows the error in that section', async () => {
  open();
  await screen.findByText('No signing status');
  const reply = deferred();
  readSigning.mockImplementationOnce(async () => {
    await reply.promise;
    throw denied;
  });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  await screen.findByText('No referrers');
  expect(screen.getByRole('button', { name: 'Refreshing image' })).toBeInTheDocument();
  expect(screen.queryByText('Image refresh complete.')).not.toBeInTheDocument();

  await act(async () => reply.resolve({}));
  const signing = within(screen.getByRole('table', { name: 'Signing status' }));
  expect(await signing.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
  expect(signing.getByText('DescribeImageSigningStatus was refused: The engine refused access')).toBeInTheDocument();
  expect(screen.getByText('No replication status')).toBeInTheDocument();
  expect(await screen.findByText('Image refresh complete.')).toBeInTheDocument();
});

async function advanceTime(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it.each([
  ['COMPLETE', 'Complete'],
  ['FAILED', 'Failed'],
])('polls only the scan while it is running and stops at %s', async (status, word) => {
  vi.useFakeTimers();
  focusManager.setFocused(true);
  readScan
    .mockResolvedValueOnce(scanAnswer('PENDING'))
    .mockResolvedValueOnce(scanAnswer('IN_PROGRESS'))
    .mockResolvedValueOnce(scanAnswer(status));
  open();
  await advanceTime(10);
  expect(screen.getByText('Scan in progress')).toBeInTheDocument();
  expect(readScan).toHaveBeenCalledTimes(1);
  await advanceTime(1000);
  expect(screen.getByText('In progress')).toBeInTheDocument();
  expect(readScan).toHaveBeenCalledTimes(2);
  await advanceTime(1000);
  expect(screen.getByText(word)).toBeInTheDocument();
  expect(screen.queryByText('Scan in progress')).not.toBeInTheDocument();
  await advanceTime(5000);
  expect(readScan).toHaveBeenCalledTimes(3);
  for (const read of [readImage, readManifest, listReferrers, readSigning, readReplication]) {
    expect(read).toHaveBeenCalledTimes(1);
  }
});

it('starts the scan once by digest, flashes success, and reads it again', async () => {
  const action = deferred();
  startScan.mockReturnValueOnce(action.promise);
  readScan.mockRejectedValueOnce(noScan).mockResolvedValueOnce(scanAnswer('PENDING'));
  open();
  await screen.findByText('No scan');
  const button = screen.getByRole('button', { name: 'Start scan' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(startScan).toHaveBeenCalledTimes(1);
  expect(commands()).toContainEqual(['StartImageScan', { repositoryName: name, imageId }]);
  expect(readScan).toHaveBeenCalledTimes(1);
  await act(async () => {
    action.resolve({ imageScanStatus: { status: 'PENDING' } });
  });
  await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Scan of ${digest} started.`));
  expect(await screen.findByText('Scan in progress')).toBeInTheDocument();
  expect(readScan).toHaveBeenCalledTimes(2);
  expect(readImage).toHaveBeenCalledTimes(1);
});

it('shows the refused start code and message and keeps the existing scan', async () => {
  startScan.mockRejectedValueOnce({
    name: 'LimitExceededException',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
    message: 'Scan limit reached',
  });
  readScan.mockResolvedValueOnce(scanAnswer('FAILED'));
  open();
  expect(await screen.findByText('Failed')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Start scan' }));
  expect(await pageFlash().findByText(/StartImageScan failed/)).toBeInTheDocument();
  expect(screen.getByLabelText('Page flash')).toHaveTextContent('LimitExceededException: Scan limit reached');
  expect(screen.getByText('Failed')).toBeInTheDocument();
  expect(readScan).toHaveBeenCalledTimes(1);
});

it('keeps Start scan visible but unavailable after a 501', async () => {
  startScan.mockRejectedValueOnce(unavailable);
  open();
  await screen.findByText('No scan');
  const start = screen.getByRole('button', { name: 'Start scan' });
  fireEvent.click(start);
  expect(await pageFlash().findByText(/501 Not Implemented for StartImageScan/)).toBeInTheDocument();
  expect(start).toHaveAttribute('aria-disabled', 'true');
  expect(start).toHaveAccessibleDescription('StartImageScan is not implemented by the emulator.');
  fireEvent.click(start);
  expect(startScan).toHaveBeenCalledTimes(1);
  expect(readScan).toHaveBeenCalledTimes(1);
});

it.each(['before', 'after'] as const)(
  'keeps the start result when Refresh returns %s the action settles',
  async (order) => {
    const refresh = deferred();
    const start = deferred();
    const after = deferred();
    readScan.mockRejectedValueOnce(noScan).mockReturnValueOnce(refresh.promise).mockReturnValueOnce(after.promise);
    startScan.mockReturnValueOnce(start.promise);
    open();
    await screen.findByText('No scan');
    fireEvent.click(screen.getByRole('button', { name: 'Start scan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(readScan).toHaveBeenCalledTimes(2);

    if (order === 'before') {
      await act(async () => {
        refresh.resolve(scanAnswer('FAILED', 'Earlier scan'));
      });
      expect(await screen.findByText('Earlier scan')).toBeInTheDocument();
    }
    await act(async () => {
      start.resolve({ imageScanStatus: { status: 'PENDING' } });
    });
    await waitFor(() => expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Scan of ${digest} started.`));
    await act(async () => {
      after.resolve(scanAnswer('PENDING'));
    });
    expect(await screen.findByText('Scan in progress')).toBeInTheDocument();
    if (order === 'after') {
      await act(async () => {
        refresh.resolve(scanAnswer('FAILED', 'Earlier scan'));
      });
    }
    expect(screen.queryByText('Earlier scan')).not.toBeInTheDocument();
    expect(screen.getByText('Scan in progress')).toBeInTheDocument();
    expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Scan of ${digest} started.`);
    expect(readScan).toHaveBeenCalledTimes(3);
  },
);

it('follows a referrer and reads every section for the new digest', async () => {
  readImage.mockResolvedValueOnce(row()).mockResolvedValueOnce(row(['new'], 'ACTIVE', otherDigest));
  readScan.mockResolvedValueOnce(scanAnswer('FAILED', 'Old scan details'));
  listReferrers.mockResolvedValueOnce({ referrers: [{ digest: otherDigest }] });
  readSigning.mockResolvedValueOnce({ signingStatuses: [{ signingProfileArn: 'old-profile' }] });
  readReplication.mockResolvedValueOnce({ replicationStatuses: [{ region: 'old-region' }] });
  open();
  expect(await screen.findByText('Old scan details')).toBeInTheDocument();
  expect(await screen.findByText('old-profile')).toBeInTheDocument();
  expect(await screen.findByText('old-region')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('link', { name: otherDigest }));
  expect(await screen.findByRole('heading', { level: 1, name: otherDigest })).toBeInTheDocument();
  for (const empty of ['No scan', 'No referrers', 'No signing status', 'No replication status']) {
    expect(await screen.findByText(empty)).toBeInTheDocument();
  }
  for (const old of ['Old scan details', 'old-profile', 'old-region']) {
    expect(screen.queryByText(old)).not.toBeInTheDocument();
  }
  expect(screen.queryByRole('link', { name: otherDigest })).not.toBeInTheDocument();
  const newImageId = { imageDigest: otherDigest };
  for (const read of [readScan, readSigning, readReplication]) {
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.lastCall?.[0].input).toMatchObject({ repositoryName: name, imageId: newImageId });
  }
  expect(listReferrers).toHaveBeenCalledTimes(2);
  expect(listReferrers.mock.lastCall?.[0].input).toMatchObject({ repositoryName: name, subjectId: newImageId });
});
