import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import type { Tag } from '../../../components/tags';
import { ValueText } from '../../../components/value-text';
import type { StreamSlotProps } from '../pages/detail/detail-page';
import { FirehoseReadFailure } from '../pages/list/read-failure';
import { useOverflowCue } from '../pages/list/use-overflow-cue';
import { useStreamTags, useTagStream, useUntagStream } from '../queries';
import { OVERFLOW_CUE } from './overflow-cue';
import { EditTagsDialog, RemoveTagsDialog } from './tag-dialogs';
import { clearRefusal, STREAM_MISSING, unavailableReason } from './unavailable-reason';

const COLUMNS: readonly TableProps.ColumnDefinition<Tag>[] = [
  { id: 'key', header: 'Key', isRowHeader: true, minWidth: '24ch', cell: ({ key }) => <NameText name={key} /> },
  { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="text" value={value} /> },
];

/** Narrower than this, a value beside its key has no room to be read. */
const COMPACT_WIDTH = 480;

/** Each value below its key, both as wide as the table. */
const COMPACT_COLUMNS: readonly TableProps.ColumnDefinition<Tag>[] = [
  {
    id: 'tag',
    header: 'Key and value',
    isRowHeader: true,
    cell: ({ key, value }) => (
      <>
        <div>
          <NameText name={key} />
        </div>
        <Box color="text-body-secondary">
          <ValueText kind="text" value={value} />
        </Box>
      </>
    ),
  },
];

function useCompact(section: RefObject<HTMLElement | null>, shown: boolean): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const element = section.current;
    if (!shown || element === null) return;
    const measure = () => setCompact(element.clientWidth > 0 && element.clientWidth < COMPACT_WIDTH);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [section, shown]);
  return compact;
}

type StreamTagsProps = Pick<StreamSlotProps, 'connection' | 'name' | 'refreshes'> & {
  /**
   * The current description says that the stream does not exist. No tags are shown then. Keep this mounted all the
   * same: a dialog that is open stays, sends nothing more, and still shows how its pending request ends.
   */
  missing?: boolean;
};

type OpenDialog = { kind: 'edit'; saved: readonly Tag[] } | { kind: 'remove'; keys: readonly string[] };

/** The stream's tags. They have a read of their own, so neither they nor the description hide the other. */
export function StreamTags(props: StreamTagsProps) {
  // Another stream or engine starts without the selection, the dialogs and the refusals of this one.
  return <TagsOfStream key={JSON.stringify([props.connection.engineOrigin, props.name])} {...props} />;
}

function TagsOfStream({ connection, name, refreshes, missing = false }: StreamTagsProps) {
  const flash = usePageFlash();
  const listing = useStreamTags(connection, name);
  const { items, failure } = listing;
  const save = useTagStream(connection, name);
  const removal = useUntagStream(connection, name);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<OpenDialog>();

  // Nothing was shown for the count while the stream is missing: one that is back can be a new stream of that name.
  const seen = useRef<number | undefined>(refreshes);
  const refresh = useEffectEvent(listing.refresh);
  const startAgain = useEffectEvent(() => handlePage(1));
  useLayoutEffect(() => {
    if (missing) {
      seen.current = undefined;
      return;
    }
    if (seen.current === refreshes) return;
    const back = seen.current === undefined;
    seen.current = refreshes;
    if (back) startAgain();
    else refresh();
  }, [missing, refreshes]);

  // An accepted change that has not been read back, with the page shown when it was accepted.
  const [accepted, setAccepted] = useState<{ before: readonly Tag[] | undefined }>();
  if (accepted !== undefined && items !== undefined && items !== accepted.before) setAccepted(undefined);
  const latest = useRef(items);
  useLayoutEffect(() => {
    latest.current = items;
  }, [items]);

  const { tableSection, overflows } = useOverflowCue(
    !missing && !listing.loading && items !== undefined && items.length > 0,
  );
  const compact = useCompact(tableSection, !missing);
  const selectedTags = (items ?? []).filter(({ key }) => selected.includes(key));
  const removeReason =
    unavailableReason(removal.failure) ?? (selectedTags.length === 0 ? 'Select the tags to remove.' : undefined);
  // The dialog starts from the tags shown, so without them a saved value could be replaced unseen.
  const editReason = unavailableReason(save.failure) ?? (items === undefined ? 'The tags are not loaded.' : undefined);

  // The closing dialog gives focus back to "Remove tags", which an accepted removal leaves with nothing to remove.
  const heading = useRef<HTMLSpanElement>(null);
  const removed = useRef(false);
  useLayoutEffect(() => {
    if (open !== undefined || !removed.current) return;
    removed.current = false;
    heading.current?.focus();
  }, [open]);

  const close = () => setOpen(undefined);

  function finish(content: ReactNode) {
    flash.show([{ type: 'success', content }]);
    setAccepted({ before: latest.current });
    setSelected([]);
    close();
  }

  function handlePage(page: number) {
    setSelected([]);
    listing.goToPage(page);
  }

  let empty = <strong>No tags</strong>;
  if (failure !== undefined) {
    empty = (
      <FirehoseReadFailure
        item="tags"
        failure={failure}
        connection={connection}
        accepted={accepted !== undefined}
        onRetry={listing.refresh}
      />
    );
  } else if (listing.pastEnd) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <strong>No tags on this page</strong>
        <Button onClick={() => handlePage(listing.currentPage - 1)}>Previous</Button>
      </SpaceBetween>
    );
  }

  return (
    <>
      {!missing && (
        <div ref={tableSection}>
          <Table<Tag>
            ariaLabels={{
              tableLabel: overflows ? `Tags. ${OVERFLOW_CUE}` : 'Tags',
              selectionGroupLabel: 'Tags to remove',
              allItemsSelectionLabel: () => 'Select all tags on this page',
              itemSelectionLabel: (_, { key }) => `Select tag ${nameIdentity(key)}`,
            }}
            header={
              <Header
                variant="h2"
                description={overflows ? OVERFLOW_CUE : undefined}
                actions={
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button
                      disabled={removeReason !== undefined}
                      disabledReason={removeReason}
                      onClick={() => {
                        clearRefusal(removal);
                        setOpen({ kind: 'remove', keys: selectedTags.map(({ key }) => key) });
                      }}
                    >
                      Remove tags
                    </Button>
                    <Button
                      disabled={editReason !== undefined}
                      disabledReason={editReason}
                      onClick={() => {
                        clearRefusal(save);
                        setOpen({ kind: 'edit', saved: items ?? [] });
                      }}
                    >
                      Edit tags
                    </Button>
                  </SpaceBetween>
                }
              >
                <span ref={heading} tabIndex={-1}>
                  Tags
                </span>
              </Header>
            }
            items={items ?? []}
            trackBy="key"
            selectionType="multi"
            selectedItems={selectedTags}
            onSelectionChange={({ detail }) => setSelected(detail.selectedItems.map(({ key }) => key))}
            columnDefinitions={compact ? COMPACT_COLUMNS : COLUMNS}
            wrapLines
            loading={listing.loading}
            loadingText="Loading tags…"
            empty={
              <Box textAlign="center" color="inherit">
                {empty}
              </Box>
            }
            pagination={
              (listing.pagesCount > 1 || listing.openEnd) && (
                <Pagination
                  currentPageIndex={listing.currentPage}
                  pagesCount={listing.pagesCount}
                  openEnd={listing.openEnd}
                  onChange={({ detail }) => handlePage(detail.currentPageIndex)}
                  ariaLabels={{
                    paginationLabel: 'Pages of tags',
                    nextPageLabel: 'Next page',
                    previousPageLabel: 'Previous page',
                    pageLabel: (page) => `Page ${String(page)}`,
                  }}
                />
              )
            }
          />
        </div>
      )}
      {open?.kind === 'edit' && (
        <EditTagsDialog
          name={name}
          saved={open.saved}
          write={save}
          blocked={missing ? STREAM_MISSING : undefined}
          onAccepted={() =>
            finish(
              <>
                Tags saved for <NameText name={name} />.
              </>,
            )
          }
          onDismiss={close}
        />
      )}
      {open?.kind === 'remove' && (
        <RemoveTagsDialog
          name={name}
          keys={open.keys}
          write={removal}
          blocked={missing ? STREAM_MISSING : undefined}
          onAccepted={() => {
            removed.current = true;
            finish(
              <>
                Tags removed from <NameText name={name} />.
              </>,
            );
          }}
          onDismiss={close}
        />
      )}
    </>
  );
}
