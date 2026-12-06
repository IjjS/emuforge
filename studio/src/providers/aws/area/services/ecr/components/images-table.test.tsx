import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import { useImagesListing } from '../image-queries';
import { listImages, type ImageChoice, type RepositoryImage } from '../images-api';
import { imagePath, repositoryName } from '../paths';
import { ImagesTable } from './images-table';

vi.mock('../images-api', async (original) => ({
  ...(await original<typeof import('../images-api')>()),
  listImages: vi.fn(),
}));

const read = vi.mocked(listImages);
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:' + '1'.repeat(64);
const otherDigest = 'sha256:' + '2'.repeat(64);
const pushed = new Date('2026-12-01T10:00:00Z');
const media = 'application/vnd.oci.image.manifest.v1+json';
const longTag = 'x'.repeat(129);
const image: RepositoryImage = {
  imageDigest: digest,
  imageTags: ['Bad Tag!', longTag],
  imagePushedAt: pushed,
  imageSizeInBytes: 2_500_000_000,
  imageManifestMediaType: media,
  imageStatus: 'ARCHIVED',
};
const untagged: RepositoryImage = { imageDigest: otherDigest, imageTags: [] };

beforeEach(() => read.mockReset());
afterEach(() => vi.unstubAllGlobals());

function renderImages() {
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const address = useLocation();
    const [choice, setChoice] = useState<ImageChoice>('all');
    const [flash, show] = useState<FlashResult>();
    const listing = useImagesListing(endpoint, name, choice);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={{ show, handOver: vi.fn() }}>
          <div ref={root}>
            <div aria-label="Page flash">
              {flash?.map((item, index) => (
                <div key={index}>{item.content}</div>
              ))}
            </div>
            <output aria-label="Image route">
              {address.pathname}
              {address.search}
            </output>
            <ImagesTable
              connection={{ engineOrigin: endpoint, result: undefined }}
              name={name}
              listing={listing}
              choice={choice}
              onChoiceChange={setChoice}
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
  return createWrapper(container);
}

function choose(wrapper: ReturnType<typeof createWrapper>, value: ImageChoice) {
  const select = wrapper.findSelect();
  if (select === null) throw new Error('Expected the image tag status choice');
  select.openDropdown();
  select.selectOptionByValue(value);
}

it.each(['tagged', 'untagged'] as const)(
  'loads, then distinguishes an empty list from an empty %s choice',
  async (choice) => {
    read.mockResolvedValue({ items: [] });
    const wrapper = renderImages();
    expect(wrapper.findTable()?.findLoadingText()?.getElement()).toHaveTextContent('Loading images');
    expect(await screen.findByText('No images')).toBeInTheDocument();
    expect(wrapper.findSelect()?.findTrigger().getElement()).toHaveTextContent('All images');
    choose(wrapper, choice);
    expect(await screen.findByText('No images match')).toBeInTheDocument();
  },
);

it('renders rows in answer order with exact tags and digests, formatted values and missing values', async () => {
  read.mockResolvedValue({ items: [image, untagged, { imageTags: [] }] });
  const wrapper = renderImages();
  await waitFor(() => expect(wrapper.findTable()?.findRows()).toHaveLength(3));
  const cells = (row: number) =>
    [2, 3, 4, 5, 6, 7].map((column) => wrapper.findTable()?.findBodyCell(row, column)?.getElement().textContent);
  expect(cells(1)[0]).toBe('Bad Tag!' + longTag);
  expect(screen.getByText('Bad Tag!')).toBeInTheDocument();
  expect(screen.getByText(longTag)).toBeInTheDocument();
  expect(cells(1).slice(1)).toEqual([digest, creationDateText(pushed), '2.5 GB', media, 'Archived']);
  expect(cells(2)).toEqual(['Untagged', otherDigest, '-', '-', '-', '-']);
  expect(cells(3)).toEqual(['Untagged', '-', '-', '-', '-', '-']);
});

it.each([
  { width: 390, items: [image], hint: true },
  { width: 1280, items: [image], hint: false },
  { width: 390, items: [], hint: false },
])('shows the scroll hint only when rows overflow at width $width (hint: $hint)', async ({ width, items, hint }) => {
  // jsdom does not measure the table's scroll pane.
  const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? 850 : 0;
  });
  const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? width : 0;
  });
  try {
    read.mockResolvedValue({ items });
    const wrapper = renderImages();
    if (items.length > 0) {
      await screen.findByRole('radio', { name: digest });
    } else {
      await screen.findByText('No images');
    }
    const description = wrapper.findTable()?.findHeaderSlot()?.findHeader()?.findDescription();
    const name = hint ? 'Images. Scroll sideways for more columns.' : 'Images';
    expect(screen.getByRole('table')).toHaveAccessibleName(name);
    if (hint) {
      expect(description?.getElement()).toBeVisible();
      expect(description?.getElement()).toHaveTextContent('Scroll sideways for more columns.');
    } else {
      expect(description).toBeNull();
    }
  } finally {
    scrollWidth.mockRestore();
    clientWidth.mockRestore();
  }
});

it('uses the next token, then changes to the first untagged page and clears selection', async () => {
  read
    .mockResolvedValueOnce({ items: [image], next: 'next' })
    .mockResolvedValueOnce({ items: [untagged] })
    .mockResolvedValueOnce({ items: [untagged] });
  const wrapper = renderImages();
  const copy = screen.getByRole('button', { name: 'Copy digest' });
  const remove = screen.getByRole('button', { name: 'Delete' });
  expect(copy).toHaveAttribute('aria-disabled', 'true');
  expect(remove).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(await screen.findByRole('radio', { name: digest }));
  expect(copy).not.toHaveAttribute('aria-disabled', 'true');
  expect(remove).not.toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  const otherRow = await screen.findByRole('radio', { name: otherDigest });
  expect(read).toHaveBeenLastCalledWith(endpoint, name, 'all', 'next', expect.any(AbortSignal));

  fireEvent.click(otherRow);
  choose(wrapper, 'untagged');
  await screen.findByRole('radio', { name: otherDigest });
  expect(read).toHaveBeenLastCalledWith(endpoint, name, 'untagged', undefined, expect.any(AbortSignal));
  expect(screen.getByRole('radio', { name: otherDigest })).not.toBeChecked();
  expect(copy).toHaveAttribute('aria-disabled', 'true');
});

it.each([true, false])('copies the exact digest and announces the clipboard result, success=%s', async (success) => {
  read.mockResolvedValue({ items: [image] });
  const writeText = vi.fn();
  if (success) writeText.mockResolvedValue(undefined);
  else writeText.mockRejectedValue(new Error('Clipboard refused'));
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  renderImages();
  fireEvent.click(await screen.findByRole('radio', { name: digest }));
  fireEvent.click(screen.getByRole('button', { name: 'Copy digest' }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith(digest);
  expect(await screen.findByText(success ? 'Digest copied' : 'Digest could not be copied')).toBeInTheDocument();
});

it('opens Delete for the selected image and shows the exact digest and tag texts', async () => {
  read.mockResolvedValue({ items: [image] });
  renderImages();
  fireEvent.click(await screen.findByRole('radio', { name: digest }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Delete image?' }));
  expect(dialog.getByText(digest)).toBeInTheDocument();
  expect(dialog.getByText('Bad Tag!')).toBeInTheDocument();
  expect(dialog.getByText(longTag)).toBeInTheDocument();
});

it('follows each digest through the router with the repository name encoded once', async () => {
  read.mockResolvedValue({ items: [image, untagged] });
  const wrapper = renderImages();
  for (const [row, value] of [
    [1, digest],
    [2, otherDigest],
  ] as const) {
    const link = await screen.findByRole('link', { name: value });
    expect(link).toHaveAttribute('href', imagePath(name, value));
    const cell = wrapper.findTable()?.findBodyCell(row, 3)?.getElement();
    expect(cell).toHaveAttribute('scope', 'row');
    expect(cell).toContainElement(link);
    fireEvent.click(link);
    const address = screen.getByLabelText('Image route').textContent ?? '';
    expect(address).toBe(imagePath(name, value));
    expect(repositoryName(new URLSearchParams(address.split('?')[1]))).toBe(name);
  }
});

it('lets Tags scroll away while the digest remains a keyboard-accessible link in the next column', async () => {
  // Provide the column and viewport measurements that jsdom does not calculate.
  const bounds = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const width = this.tagName === 'TABLE' ? 850 : this.matches('th, td') ? 100 : 390;
    return new DOMRect(0, 0, width, 40);
  });
  try {
    read.mockResolvedValue({ items: [image] });
    const user = userEvent.setup();
    renderImages();
    const link = await screen.findByRole('link', { name: digest });
    const scrollPane = screen.getByRole('table').parentElement;
    if (scrollPane === null) throw new Error('Expected the Images scroll pane');
    fireEvent.scroll(scrollPane, { target: { scrollLeft: 100 } });

    const tagsHeader = screen.getByRole('columnheader', { name: 'Tags' });
    expect(tagsHeader.nextElementSibling).toBe(screen.getByRole('columnheader', { name: 'Digest' }));
    expect(tagsHeader.className).not.toMatch(/sticky-cell/);

    screen.getByRole('radio', { name: digest }).focus();
    await user.tab();
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('Image route')).toHaveTextContent(imagePath(name, digest));
  } finally {
    bounds.mockRestore();
  }
});
