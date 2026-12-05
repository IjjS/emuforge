import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash } from '../../../components/page-flash';
import { useFollow } from '../../../components/use-follow';
import { usePageSignal, type TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { imageSizeText, imageStatusText, imageTagsText } from '../image-format';
import type { ImageChoice, RepositoryImage } from '../images-api';
import { imagePath } from '../paths';
import { DeleteImageDialog } from './delete-image-dialog';

const TITLE = 'Images';
const OVERFLOW_HINT = 'Scroll sideways for more columns.';

const CHOICES = {
  all: { value: 'all', label: 'All images' },
  tagged: { value: 'tagged', label: 'Tagged' },
  untagged: { value: 'untagged', label: 'Untagged' },
} as const;

function imageColumns(
  name: string,
  handleFollow: ReturnType<typeof useFollow>,
): TableProps.ColumnDefinition<RepositoryImage>[] {
  return [
    {
      id: 'tags',
      header: 'Tags',
      minWidth: '24ch',
      cell: ({ imageTags }) => (
        <SpaceBetween size="xxxs">
          {imageTagsText(imageTags).map((tag, index) => (
            <ValueText kind="name" value={tag} key={index} />
          ))}
        </SpaceBetween>
      ),
    },
    {
      id: 'digest',
      header: 'Digest',
      isRowHeader: true,
      minWidth: '24ch',
      cell: ({ imageDigest }) =>
        imageDigest === undefined ? (
          '-'
        ) : (
          <Link href={imagePath(name, imageDigest)} onFollow={handleFollow}>
            <ValueText kind="name" value={imageDigest} />
          </Link>
        ),
    },
    {
      id: 'pushed',
      header: 'Pushed',
      cell: ({ imagePushedAt }) => <ValueText kind="fixed" value={creationDateText(imagePushedAt)} />,
    },
    {
      id: 'size',
      header: 'Size',
      cell: ({ imageSizeInBytes }) => <ValueText kind="fixed" value={imageSizeText(imageSizeInBytes)} />,
    },
    {
      id: 'media',
      header: 'Media type',
      cell: ({ imageManifestMediaType }) => <ValueText kind="name" value={imageManifestMediaType} none="-" />,
    },
    {
      id: 'status',
      header: 'Status',
      cell: ({ imageStatus }) => <ValueText kind="fixed" value={imageStatusText(imageStatus)} />,
    },
  ];
}

interface ImagesTableProps {
  connection: AreaConnection;
  name: string;
  listing: TokenListing<RepositoryImage>;
  choice: ImageChoice;
  onChoiceChange: (choice: ImageChoice) => void;
}

export function ImagesTable({ connection, name, listing, choice, onChoiceChange }: ImagesTableProps) {
  const endpoint = connection.engineOrigin;
  const flash = usePageFlash();
  const handleFollow = useFollow();
  const pageSignal = usePageSignal();
  const tableSection = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const hasRows = listing.items !== undefined && listing.items.length > 0;
  const showOverflow = hasRows && overflows;
  const [announcement, announce] = useAnnouncer();
  const [selection, setSelection] = useState<RepositoryImage>();
  const [deleteTarget, setDeleteTarget] = useState<{ digest: string; tags: string[] }>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const selected = selection !== undefined && listing.items?.includes(selection) ? selection : undefined;
  const digest = selected?.imageDigest;
  const failure = listing.failure && readFailureState(listing.failure, connection, 'images');
  const failureText = failure?.firstText;

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  useEffect(() => {
    const table = tableSection.current?.querySelector('table');
    const scrollPane = table?.parentElement;
    if (!hasRows || !table || !scrollPane) {
      return;
    }
    const measure = () => setOverflows(scrollPane.scrollWidth > scrollPane.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(scrollPane);
    return () => observer.disconnect();
  }, [hasRows]);

  async function handleCopyDigest() {
    if (digest === undefined) return;
    const signal = pageSignal();
    try {
      await navigator.clipboard.writeText(digest);
      if (!signal.aborted) flash.show([{ type: 'success', content: 'Digest copied' }]);
    } catch {
      if (!signal.aborted) flash.show([{ type: 'error', content: 'Digest could not be copied' }]);
    }
  }

  function handleDeleted(deletedDigest: string) {
    setDeleteTarget(undefined);
    setSelection(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            Image <ValueText kind="name" value={deletedDigest} /> deleted.
          </>
        ),
      },
    ]);
    listing.goToPage(1);
  }

  return (
    <div ref={tableSection}>
      <Table
        items={listing.items ?? []}
        columnDefinitions={imageColumns(name, handleFollow)}
        stickyColumns={{ first: 1 }}
        wrapLines
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelection(detail.selectedItems[0])}
        isItemDisabled={({ imageDigest }) => imageDigest === undefined}
        ariaLabels={{
          tableLabel: showOverflow ? `${TITLE}. ${OVERFLOW_HINT}` : TITLE,
          selectionGroupLabel: 'Image selection',
          itemSelectionLabel: (_, image) => image.imageDigest ?? 'Image without a digest',
        }}
        loading={listing.loading}
        loadingText="Loading images"
        header={
          <Header
            variant="h2"
            description={showOverflow ? OVERFLOW_HINT : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={digest === undefined}
                  disabledReason="Select an image."
                  onClick={() => void handleCopyDigest()}
                >
                  Copy digest
                </Button>
                <Button
                  disabled={digest === undefined || deleteUnavailable}
                  disabledReason={
                    deleteUnavailable ? 'BatchDeleteImage is not implemented by the emulator.' : 'Select an image.'
                  }
                  onClick={() => {
                    if (digest !== undefined && selected !== undefined)
                      setDeleteTarget({ digest, tags: selected.imageTags });
                  }}
                >
                  Delete
                </Button>
              </SpaceBetween>
            }
          >
            {TITLE}
          </Header>
        }
        filter={
          <Select
            ariaLabel="Image tag status"
            options={Object.values(CHOICES)}
            selectedOption={CHOICES[choice]}
            onChange={({ detail }) => {
              const next = Object.values(CHOICES).find(({ value }) => value === detail.selectedOption.value);
              if (next !== undefined) {
                setSelection(undefined);
                onChoiceChange(next.value);
              }
            }}
          />
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={listing.loading}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => {
              setSelection(undefined);
              listing.goToPage(detail.currentPageIndex);
            }}
          />
        }
        empty={
          failure ? (
            <ReadFailure state={failure} onRetry={listing.refresh} />
          ) : (
            <Box textAlign="center" variant="strong">
              {listing.pastEnd ? 'No more images' : choice === 'all' ? 'No images' : 'No images match'}
            </Box>
          )
        }
      />
      {endpoint !== undefined && deleteTarget !== undefined && (
        <DeleteImageDialog
          endpoint={endpoint}
          name={name}
          digest={deleteTarget.digest}
          tags={deleteTarget.tags}
          onDeleted={handleDeleted}
          onDismiss={() => setDeleteTarget(undefined)}
          onUnavailable={() => setDeleteUnavailable(true)}
        />
      )}
      {announcement}
    </div>
  );
}
