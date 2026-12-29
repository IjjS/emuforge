import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useLayoutEffect, useRef, useState } from 'react';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import type { TokenListing } from '../../../components/use-token-listing';
import type { TagRow } from '../../../lib/tag-rows';
import type { AthenaRead } from '../queries';
import { AthenaReadFailure } from '../shared/read-failure';
import { useAthenaPage } from '../shared/visit';
import { useUntagResource, type useSaveTags } from './queries';
import { clearRefusal, unavailableReason } from './refusals';
import { AddTagsDialog, RemoveTagsDialog } from './tag-dialogs';
import { TextValue } from './values';

// Beside the selection, both columns fit the table of a 390 px window without scrolling, also while it is empty.
const COLUMNS: readonly TableProps.ColumnDefinition<TagRow>[] = [
  {
    id: 'key',
    header: 'Key',
    isRowHeader: true,
    minWidth: 'min(24ch, 37vw)',
    cell: ({ key }) => <NameText name={key} />,
  },
  {
    id: 'value',
    header: 'Value',
    minWidth: 'min(16ch, 31vw)',
    cell: ({ value }) => <TextValue kind="text" value={value} />,
  },
];

type OpenDialog =
  { kind: 'add'; arn: string; saved: readonly TagRow[] } | { kind: 'remove'; arn: string; keys: readonly string[] };

interface WorkGroupTagsProps {
  name: string;
  arn: AthenaRead<string>;
  listing: TokenListing<TagRow>;
  save: ReturnType<typeof useSaveTags>;
}

/** The group's tags. They have reads of their own, so neither they nor the group's settings hide the other. */
export function WorkGroupTags({ name, arn, listing, save }: WorkGroupTagsProps) {
  const { visit } = useAthenaPage();
  const removal = useUntagResource();
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<OpenDialog>();
  const { items } = listing;
  // A write can be accepted long after the render that sent it.
  const latest = useRef(items);
  useLayoutEffect(() => {
    latest.current = items;
  }, [items]);
  // The page that was shown when a change was accepted. It is out of date, and another one is on its way.
  const [outdated, setOutdated] = useState<readonly TagRow[]>();
  const current = items === outdated ? undefined : items;
  // The emulator implements no read of tags, whatever comes of a later read of the identity.
  const tagsUnsupported = unavailableReason(listing.failure);
  const unsupported = tagsUnsupported ?? unavailableReason(arn.failure);
  const selectedTags = (current ?? []).filter(({ key }) => selected.includes(key));
  const unread =
    unsupported ?? (arn.value === undefined || current === undefined ? 'The current tags are not loaded.' : undefined);
  const addReason = unavailableReason(save.failure) ?? unread;
  const removeReason =
    unavailableReason(removal.failure) ??
    unread ??
    (selectedTags.length === 0 ? 'Select the tags to remove.' : undefined);

  function handleAccepted(content: string) {
    visit.show([{ type: 'success', content }]);
    setOutdated(latest.current);
    setSelected([]);
    setOpen(undefined);
  }

  function handlePage(page: number) {
    setSelected([]);
    listing.goToPage(page);
  }

  let empty = <Box color="inherit">No tags found.</Box>;
  if (arn.failure !== undefined || listing.failure !== undefined) {
    empty = (
      <SpaceBetween size="m">
        {listing.failure !== undefined && (
          <AthenaReadFailure failure={listing.failure} things="tags" onRetry={listing.refresh} />
        )}
        {arn.failure !== undefined && (
          <AthenaReadFailure failure={arn.failure} things="account identity for tags" onRetry={arn.refresh} />
        )}
      </SpaceBetween>
    );
  } else if (listing.pastEnd) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <Box color="inherit">No tags found on this page.</Box>
        <Button onClick={() => handlePage(listing.currentPage - 1)}>Previous</Button>
      </SpaceBetween>
    );
  }

  return (
    <>
      <Table<TagRow>
        ariaLabels={{
          tableLabel: 'Tags',
          selectionGroupLabel: 'Tags to remove',
          allItemsSelectionLabel: () => 'Select all tags on this page',
          itemSelectionLabel: (_, { key }) => `Select tag ${nameIdentity(key)}`,
        }}
        header={
          <Header
            variant="h2"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh tags"
                  disabled={unsupported !== undefined}
                  disabledReason={unsupported}
                  onClick={arn.value === undefined ? arn.refresh : listing.refresh}
                />
                <Button
                  disabled={removeReason !== undefined}
                  disabledReason={removeReason}
                  onClick={() => {
                    if (arn.value === undefined) return;
                    clearRefusal(removal);
                    setOpen({ kind: 'remove', arn: arn.value, keys: selectedTags.map(({ key }) => key) });
                  }}
                >
                  Remove tags
                </Button>
                <Button
                  disabled={addReason !== undefined}
                  disabledReason={addReason}
                  onClick={() => {
                    if (arn.value === undefined) return;
                    clearRefusal(save);
                    setOpen({ kind: 'add', arn: arn.value, saved: current ?? [] });
                  }}
                >
                  Add or overwrite tags
                </Button>
              </SpaceBetween>
            }
          >
            Tags
          </Header>
        }
        items={current ?? []}
        trackBy="key"
        selectionType="multi"
        selectedItems={selectedTags}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems.map(({ key }) => key))}
        columnDefinitions={COLUMNS}
        wrapLines
        loading={
          tagsUnsupported === undefined &&
          (arn.loading || listing.loading || (items !== undefined && current === undefined))
        }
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
              disabled={tagsUnsupported !== undefined}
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
      {open?.kind === 'add' && (
        <AddTagsDialog
          name={name}
          arn={open.arn}
          saved={open.saved}
          write={save}
          onAccepted={() => handleAccepted('Tags updated.')}
          onDismiss={() => setOpen(undefined)}
        />
      )}
      {open?.kind === 'remove' && (
        <RemoveTagsDialog
          name={name}
          arn={open.arn}
          keys={open.keys}
          write={removal}
          onAccepted={() => handleAccepted('Tags removed.')}
          onDismiss={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
