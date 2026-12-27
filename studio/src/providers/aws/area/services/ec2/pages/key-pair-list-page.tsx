import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import TextFilter from '@cloudscape-design/components/text-filter';
import { useCallback, useEffect, useRef, useState } from 'react';

import { actionFailureItem, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeleteKeyPairDialog } from '../components/delete-key-pair-dialog';
import { Ec2ReadButton, Ec2ReadFailure } from '../components/ec2-read-action';
import { ResourceTagDialog } from '../components/resource-tag-dialog';
import { ResourceTagTable } from '../components/resource-tag-table';
import { volumeOutage } from '../components/volume-outage';
import { VolumeOutage } from '../components/volume-read-failure';
import { CREATE_KEY_PAIR_PATH, KEY_PAIRS_TITLE, KEY_PAIRS_WORD, NONE } from '../format';
import { KEY_PAIR_OPERATIONS, type KeyPair } from '../key-pair-api';
import { useDeleteKeyPair, useKeyPairListing } from '../key-pair-queries';
import { EC2_KEYS } from '../queries';
import { useResourceTagFocus } from '../resource-tag-focus';
import { useResourceTagWrites } from '../resource-tag-queries';

// The key pairs, S8 (issue 553, design task 5): every key pair of one `DescribeKeyPairs`, which answers all of them
// at once (the operation has no pages), so the table filters by name and pages what that answer holds itself, 25 a
// page. For the one selected key pair, "Delete"; the emulator answers 200 also for a key pair already gone, so the
// result says "Deleted key pair {name}" either way. Under the table are the selected key pair's tags as that answer
// gave them (issue 868): a key pair is told by its name and its ID, so one made again under the name is another.

/** The rows of one page of the table. */
const KEY_PAIRS_PAGE_SIZE = 25;

const SELECT_ONE = 'Select one key pair.';
const NO_ID = 'To change tags, the key pair must have a key pair ID.';

/** A name keeps room for 24 characters (`aws-area.md`, entry 4); 5 more hold the cell's padding. */
const NAME_MIN_WIDTH = '29ch';
/** An ID is always 21 characters, so it is whole on one line in less, which the fingerprint has at 1280. */
const ID_MIN_WIDTH = '27ch';
/** Half of the longest fingerprint, 20 pairs of digits: two lines, and the table still fits at 1280. */
const FINGERPRINT_MIN_WIDTH = '30ch';

/** What tells a key pair from every other one, one made later under its name included. */
type Identity = Pick<KeyPair, 'name' | 'id'>;

function isSame(one: Identity, other: Identity | undefined): boolean {
  return one.name === other?.name && one.id === other.id;
}

/** The key pairs whose name holds `text`, in either case; all of them for no text. */
function matching(keyPairs: readonly KeyPair[], text: string): KeyPair[] {
  const wanted = text.trim().toLowerCase();
  return wanted === '' ? [...keyPairs] : keyPairs.filter((keyPair) => keyPair.name.toLowerCase().includes(wanted));
}

/**
 * `/aws/ec2/key-pairs`. A failed read, or a list shown while the connection was not connected, is read again by
 * itself once the connection is connected again, so after an emulator restart it shows the empty emulator.
 */
export function KeyPairListPage({ connection }: ScreenPageProps) {
  useShowsResources(KEY_PAIRS_WORD);
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const engineOrigin = connection.engineOrigin;
  const listing = useKeyPairListing(engineOrigin);
  const remove = useDeleteKeyPair(engineOrigin);
  const { items, refresh } = listing;

  const [filterText, setFilterText] = useState('');
  const [pageIndex, setPageIndex] = useState(1);
  const [selection, setSelection] = useState<Identity>();
  const tagWrites = useResourceTagWrites(engineOrigin, EC2_KEYS.keyPairs(), pageSignal);
  const [deleteFor, setDeleteFor] = useState<string>();
  const [deleting, setDeleting] = useState(false);

  // Nothing can be read until the connection is back, and then the page reads again by itself.
  const outage = volumeOutage(connection, 'key pair list');
  const failure =
    listing.failure === undefined ? undefined : readFailureState(listing.failure, connection, 'key pair list');

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureLine = failure?.firstText;
  const [seenFailureLine, setSeenFailureLine] = useState<string>();
  const connected = connection.result?.kind === 'connected';
  const [seenConnected, setSeenConnected] = useState(connected);
  const down = connection.result !== undefined && !connected;
  const [wasDown, setWasDown] = useState(down);
  if (down && !wasDown) {
    setWasDown(true);
  }
  if (failureLine !== seenFailureLine) {
    setSeenFailureLine(failureLine);
    if (failureLine !== undefined) {
      announce(failureLine);
    }
  }
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected && (listing.failure !== undefined || wasDown)) {
      setWasDown(false);
      tagWrites.clearUnsupported();
      refresh();
    }
  }

  const readable = outage === undefined && listing.failure === undefined;
  const filtered = matching(items ?? [], filterText);
  const pagesCount = Math.max(1, Math.ceil(filtered.length / KEY_PAIRS_PAGE_SIZE));
  const page = Math.min(pageIndex, pagesCount);
  const rows = filtered.slice((page - 1) * KEY_PAIRS_PAGE_SIZE, page * KEY_PAIRS_PAGE_SIZE);
  const selected = readable ? rows.find((row) => isSame(row, selection)) : undefined;

  // Each new answer is acted on once: the selection follows its key pair to the page that now holds it, and ends with
  // a key pair that is gone.
  const [seenItems, setSeenItems] = useState(items);
  if (items !== seenItems) {
    setSeenItems(items);
    if (items !== undefined && selection !== undefined) {
      const place = filtered.findIndex((keyPair) => isSame(keyPair, selection));
      if (place < 0) setSelection(undefined);
      else setPageIndex(Math.floor(place / KEY_PAIRS_PAGE_SIZE) + 1);
    }
  }

  // The key pair of the open tag action, only while it is still the selected one under the ID it was opened with.
  const tagTarget = selected?.id !== undefined && selected.id === tagWrites.action?.target.id ? selected : undefined;

  /** What the developer selects. Unlike a reading that lost the key pair, it ends the tag action of any other. */
  const choose = (keyPair: Identity | undefined) => {
    setSelection(keyPair);
    if (tagWrites.action !== undefined && tagWrites.action.target.id !== keyPair?.id) tagWrites.abandon();
  };

  // The tags are under the table, out of view on a narrow screen. Only the developer's own choice makes a selection, so
  // a reading that keeps it moves nothing.
  const tagsHeading = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (selection !== undefined) tagsHeading.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selection]);

  // The page's title is there whatever the list's reading is.
  const title = useRef<HTMLSpanElement>(null);
  const holdTagButton = useResourceTagFocus(tagWrites.action, title);

  const handleRetry = useCallback(() => {
    refresh();
  }, [refresh]);

  const handleClearFilter = () => {
    setFilterText('');
    setPageIndex(1);
    choose(undefined);
  };

  const handleDelete = () => {
    if (deleteFor === undefined || deleting) {
      return;
    }
    const name = deleteFor;
    const signal = pageSignal();
    setDeleting(true);
    remove(name, signal).then(
      () => {
        if (signal.aborted) {
          return;
        }
        setDeleting(false);
        setDeleteFor(undefined);
        choose(undefined);
        flash.show([{ type: 'success', content: `Deleted key pair ${name}` }]);
      },
      (error: unknown) => {
        if (signal.aborted) {
          return;
        }
        setDeleting(false);
        setDeleteFor(undefined);
        flash.show([
          actionFailureItem(
            failureOf(error, KEY_PAIR_OPERATIONS.deleteKeyPair),
            `Deleting key pair ${name}`,
            engineOrigin,
          ),
        ]);
      },
    );
  };

  const columns: TableProps.ColumnDefinition<KeyPair>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: NAME_MIN_WIDTH,
      cell: (row) => <NameText name={row.name} />,
    },
    { id: 'type', header: 'Type', cell: (row) => <ValueText kind="fixed" value={row.type} none={NONE} /> },
    {
      id: 'fingerprint',
      header: 'Fingerprint',
      minWidth: FINGERPRINT_MIN_WIDTH,
      cell: (row) => <ValueText kind="address" value={row.fingerprint} none={NONE} />,
    },
    {
      id: 'id',
      header: 'Key pair ID',
      minWidth: ID_MIN_WIDTH,
      cell: (row) => <ValueText kind="name" value={row.id} none={NONE} />,
    },
    {
      id: 'created',
      header: 'Created',
      cell: (row) => <ValueText kind="fixed" value={creationDateText(row.createdAt)} />,
    },
  ];

  let empty = null;
  if (outage !== undefined) {
    empty = <VolumeOutage state={outage} />;
  } else if (listing.failure !== undefined && failure !== undefined) {
    empty = <Ec2ReadFailure failure={listing.failure} state={failure} onRetry={handleRetry} />;
  } else if (items !== undefined && items.length === 0) {
    empty = (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            No key pairs
          </Box>
          <Box variant="p" color="inherit">
            The emulator holds no key pair yet.
          </Box>
        </SpaceBetween>
        <Box margin={{ top: 's' }}>
          <Button href={CREATE_KEY_PAIR_PATH} onFollow={handleFollow}>
            Create key pair
          </Button>
        </Box>
      </Box>
    );
  } else if (items !== undefined) {
    empty = (
      <Box textAlign="center" color="inherit">
        <Box variant="strong" color="inherit">
          No key pairs match
        </Box>
        <Box margin={{ top: 's' }}>
          <Button onClick={handleClearFilter}>Clear filter</Button>
        </Box>
      </Box>
    );
  }

  // While the list cannot be read there is no key pair to select, so the reason is the list's own.
  const unread = (outage ?? failure)?.firstText;

  const shown = readable ? items : undefined;
  const loading = readable && items === undefined;

  return (
    <SpaceBetween size="l">
      <Table<KeyPair>
        variant="full-page"
        items={readable ? rows : []}
        trackBy="name"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          const [keyPair] = detail.selectedItems;
          choose(keyPair);
          if (keyPair !== undefined) announce(`Tags of ${nameIdentity(keyPair.name)} are shown below the table.`);
        }}
        ariaLabels={{
          selectionGroupLabel: 'Key pair selection',
          itemSelectionLabel: (_, row) => nameIdentity(row.name),
        }}
        columnDefinitions={columns}
        wrapLines
        loading={loading}
        loadingText="Loading key pairs"
        empty={empty}
        filter={
          <TextFilter
            filteringText={filterText}
            filteringPlaceholder="Find by name"
            filteringAriaLabel="Name"
            filteringClearAriaLabel="Clear the name filter"
            {...(shown !== undefined &&
              filterText !== '' && {
                countText: `${String(filtered.length)} ${filtered.length === 1 ? 'match' : 'matches'}`,
              })}
            onChange={({ detail }) => {
              setFilterText(detail.filteringText);
              setPageIndex(1);
              choose(undefined);
            }}
          />
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            description={readable && rows.length > 0 ? 'Select a key pair to see its tags.' : undefined}
            counter={shown === undefined ? undefined : `(${String(shown.length)})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                {outage === undefined ? (
                  <Ec2ReadButton
                    iconName="refresh"
                    ariaLabel="Refresh"
                    loading={listing.loading}
                    failure={listing.failure}
                    onRead={refresh}
                  />
                ) : (
                  <Button iconName="refresh" ariaLabel="Refresh" disabled />
                )}
                <Button
                  disabled={selected === undefined || deleting}
                  disabledReason={selected === undefined ? (unread ?? SELECT_ONE) : undefined}
                  onClick={() => {
                    if (selected !== undefined) {
                      setDeleteFor(selected.name);
                    }
                  }}
                >
                  Delete
                </Button>
                <Button variant="primary" href={CREATE_KEY_PAIR_PATH} onFollow={handleFollow}>
                  Create key pair
                </Button>
              </SpaceBetween>
            }
          >
            <span ref={title} tabIndex={-1}>
              {KEY_PAIRS_TITLE}
            </span>
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={page}
            pagesCount={pagesCount}
            disabled={shown === undefined}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (number) => `Page ${String(number)}`,
            }}
            onChange={({ detail }) => {
              choose(undefined);
              setPageIndex(detail.currentPageIndex);
            }}
          />
        }
      />
      {selected !== undefined && (
        <ResourceTagTable
          // Its buttons are this key pair's alone, so none that opened a dialog becomes another key pair's.
          key={JSON.stringify([selected.name, selected.id])}
          tags={selected.tags ?? []}
          target={selected.id === undefined ? NO_ID : { id: selected.id, name: selected.name }}
          description={
            <>
              Key pair <NameText name={selected.name} />
              {selected.id === undefined && <>. {NO_ID}</>}
            </>
          }
          headingRef={tagsHeading}
          writes={tagWrites}
          holdButton={holdTagButton}
        />
      )}
      <ResourceTagDialog
        writes={tagWrites}
        resource={{
          word: 'key pair',
          idLabel: 'Key pair ID',
          tags: tagTarget && (tagTarget.tags ?? []),
          gone: shown !== undefined && tagTarget === undefined,
          failure: listing.failure,
          onRetry: refresh,
        }}
        connection={connection}
      />
      <DeleteKeyPairDialog
        visible={deleteFor !== undefined}
        name={deleteFor ?? ''}
        pending={deleting}
        onConfirm={handleDelete}
        onDismiss={() => {
          setDeleteFor(undefined);
        }}
      />
      {announcement}
    </SpaceBetween>
  );
}
