import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import { useImagesListing } from '../image-queries';
import { deleteImage, listImages, type DeleteImageResult, type RepositoryImage } from '../images-api';
import { ImagesTable } from './images-table';

vi.mock('../images-api', async (original) => ({
  ...(await original<typeof import('../images-api')>()),
  deleteImage: vi.fn(),
  listImages: vi.fn(),
}));

const drop = vi.mocked(deleteImage);
const read = vi.mocked(listImages);
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:' + '3'.repeat(64);
const otherDigest = 'sha256:' + '4'.repeat(64);
const image: RepositoryImage = { imageDigest: digest, imageTags: ['latest', 'previous'] };
const remaining: RepositoryImage = { imageDigest: otherDigest, imageTags: ['stable'] };
const operation = 'BatchDeleteImage';

beforeEach(() => vi.resetAllMocks());

async function open(tags = image.imageTags, fromSecondPage = false) {
  if (fromSecondPage) {
    read.mockResolvedValueOnce({ items: [remaining], next: 'second' });
  }
  read.mockResolvedValueOnce({ items: [{ ...image, imageTags: tags }] });
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const choice = fromSecondPage ? 'tagged' : 'all';
    const listing = useImagesListing(endpoint, name, choice);
    const [flash, show] = useState<FlashResult>();
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={{ show, handOver: vi.fn() }}>
          <div ref={root}>
            <div aria-label="Page flash">
              {flash?.map((item, index) => (
                <div key={index}>{item.content}</div>
              ))}
            </div>
            <ImagesTable
              connection={{ engineOrigin: endpoint, result: undefined }}
              name={name}
              listing={listing}
              choice={choice}
              onChoiceChange={vi.fn()}
            />
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }

  const { container } = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  if (fromSecondPage) {
    await screen.findByRole('radio', { name: otherDigest });
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  }
  fireEvent.click(await screen.findByRole('radio', { name: digest }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete image?' });
  const action = within(dialog).getByRole('button', { name: 'Delete' });
  const field = within(dialog).getByRole('textbox', { name: 'To confirm, type delete.' });
  const modal = createWrapper(container).findModal();
  if (modal === null) throw new Error('Expected the confirmation modal');
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const confirm = () => {
    type('delete');
    fireEvent.click(action);
  };
  return { dialog, action, field, modal, type, confirm };
}

it('shows the digest, tags and consequence of removal and requires typing delete', async () => {
  const { dialog, action, type } = await open();
  expect(dialog).toHaveTextContent(
    'The image is removed from your local emulator with every tag that names it. This cannot be undone.',
  );
  for (const value of [digest, ...image.imageTags]) expect(within(dialog).getByText(value)).toBeInTheDocument();
  expect(action).toBeDisabled();
  type('Delete');
  expect(action).toBeDisabled();
  type('delete');
  expect(action).toBeEnabled();
  expect(drop).not.toHaveBeenCalled();
});

it('shows Untagged for an image with no tags', async () => {
  const { dialog } = await open([]);
  expect(within(dialog).getByText('Untagged')).toBeInTheDocument();
});

it('sends the digest once while pending, then clears selection and rereads the first page of the active choice', async () => {
  let resolveDelete: (result: DeleteImageResult) => void = () => {};
  drop.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveDelete = resolve;
    }),
  );
  const { dialog, action, field, modal, confirm } = await open(image.imageTags, true);
  read.mockResolvedValueOnce({ items: [remaining] });
  confirm();
  expect(action).toBeDisabled();
  expect(modal.findFooter()?.findAllButtons().at(-1)?.findLoadingIndicator()?.getElement()).toBeInTheDocument();
  fireEvent.click(action);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(drop).toHaveBeenCalledExactlyOnceWith(endpoint, name, digest, expect.any(AbortSignal));

  await act(async () => resolveDelete({ kind: 'deleted' }));
  expect(await screen.findByRole('radio', { name: otherDigest })).not.toBeChecked();
  expect(read).toHaveBeenLastCalledWith(endpoint, name, 'tagged', undefined, expect.any(AbortSignal));
  expect(dialog).not.toBeInTheDocument();
  expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Image ${digest} deleted.`);
});

it('keeps the success flash when a fast reread drops the image as the dialog closes', async () => {
  drop.mockResolvedValueOnce({ kind: 'deleted' });
  const { confirm } = await open();
  read.mockResolvedValueOnce({ items: [] });
  confirm();
  expect(await screen.findByText('No images')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Page flash')).toHaveTextContent(`Image ${digest} deleted.`);
});

it.each([
  [{ kind: 'refused', code: 'ImageNotFound', reason: 'Already removed' }, ['ImageNotFound', 'Already removed']],
  [{ kind: 'refused' }, ['The emulator did not report the image as deleted.']],
] as const)('keeps a refusal in the dialog with the confirmation text', async (result, messages) => {
  drop.mockResolvedValueOnce(result);
  const { dialog, action, field, confirm } = await open();
  confirm();
  const alert = await within(dialog).findByRole('group', { name: /BatchDeleteImage/ });
  expect(alert).toHaveFocus();
  expect(alert).toHaveTextContent(operation);
  for (const message of messages) expect(alert).toHaveTextContent(message);
  expect(field).toHaveValue('delete');
  expect(action).toBeEnabled();
  expect(screen.getByLabelText('Page flash')).toBeEmptyDOMElement();
  expect(read).toHaveBeenCalledTimes(1);
});

it.each([
  [
    { kind: 'other', operation, code: 'RepositoryNotFoundException', message: 'Repository removed' },
    ['RepositoryNotFoundException', 'Repository removed'],
  ],
  [{ kind: 'not-implemented', operation }, ['Not implemented by the emulator']],
] as const)('shows a rejected request in the dialog and disables Delete after 501', async (failure, messages) => {
  drop.mockRejectedValueOnce(new RequestError(failure));
  const { dialog, action, field, confirm } = await open();
  confirm();
  const alert = await within(dialog).findByRole('group', { name: /BatchDeleteImage/ });
  expect(alert).toHaveFocus();
  expect(alert).toHaveTextContent(operation);
  for (const message of messages) expect(alert).toHaveTextContent(message);
  expect(field).toHaveValue('delete');
  if (failure.kind === 'not-implemented') expect(action).toBeDisabled();
  else expect(action).toBeEnabled();
  expect(screen.getByLabelText('Page flash')).toBeEmptyDOMElement();
});

it.each(['Cancel', 'Escape', 'Close dialog'])('dismisses with %s without sending a request', async (control) => {
  const { dialog, field, modal } = await open();
  if (control === 'Escape') {
    fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else if (control === 'Close dialog') {
    fireEvent.click(modal.findDismissButton().getElement());
  } else {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  }
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(drop).not.toHaveBeenCalled();
});
