import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SegmentedControl from '@cloudscape-design/components/segmented-control';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import TextFilter from '@cloudscape-design/components/text-filter';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import {
  actionFailureItem,
  readFailureState,
  useAnnouncer,
  type ReadFailureState,
} from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, noEndpoint, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { Ec2ReadButton, Ec2ReadFailure } from '../components/ec2-read-action';
import { unavailableRead, unavailableReason } from '../components/ec2-read-unavailable';
import { ImageDeregisterDialog } from '../components/image-deregister-dialog';
import { ImageDetails } from '../components/image-details';
import { NONE } from '../format';
import { deregisterImage, IMAGE_OPERATIONS, type CatalogueImage } from '../image-api';
import {
  CREATE_IMAGE_PATH,
  CREATE_IMAGE_TITLE,
  IMAGES_TITLE,
  IMAGES_WORD,
  OWN_IMAGES,
  OWNER_PARAMETER,
  REGISTER_IMAGE_PATH,
  REGISTER_IMAGE_TITLE,
} from '../image-format';
import { invalidateImages, useImageListing } from '../image-queries';

// The images (issue 565): every image the emulator offers, or the account's own, a page of `DescribeImages` at a time
// on its own tokens. The scope is in the address, so a form can lead to the account's own. Only there is an image
// chosen, to deregister it.

const ALL_IMAGES = 'all';
const SCOPES = [
  { id: ALL_IMAGES, text: 'All images' },
  { id: OWN_IMAGES, text: 'My images' },
];

function visibility(isPublic: boolean | undefined): string | undefined {
  if (isPublic === undefined) return undefined;
  return isPublic ? 'Public' : 'Private';
}

const COLUMNS: TableProps.ColumnDefinition<CatalogueImage>[] = [
  // First, so that it is in view at every width, and what it opens stands beside the image's name, ID and state.
  { id: 'details', header: 'More', minWidth: '15ch', cell: (image) => <ImageDetails image={image} /> },
  {
    id: 'name',
    header: 'Name',
    minWidth: '28ch',
    cell: ({ name }) => <ValueText kind="name" value={name} none={NONE} />,
  },
  {
    id: 'image-id',
    header: 'Image ID',
    isRowHeader: true,
    minWidth: '26ch',
    cell: ({ id }) => <ValueText kind="name" value={id} />,
  },
  { id: 'state', header: 'State', cell: ({ state }) => <ValueText kind="fixed" value={state} none={NONE} /> },
  {
    id: 'owner',
    header: 'Owner',
    cell: ({ ownerId, ownerAlias }) => (
      <>
        <ValueText kind="fixed" value={ownerId} none={ownerAlias === undefined ? NONE : null} />
        {ownerAlias !== undefined && (
          <Box color="text-body-secondary" fontSize="body-s">
            <ValueText kind="fixed" value={ownerAlias} />
          </Box>
        )}
      </>
    ),
  },
  {
    id: 'architecture',
    header: 'Architecture',
    cell: ({ architecture }) => <ValueText kind="fixed" value={architecture} none={NONE} />,
  },
  {
    id: 'visibility',
    header: 'Visibility',
    cell: ({ isPublic }) => <ValueText kind="fixed" value={visibility(isPublic)} none={NONE} />,
  },
  {
    id: 'root-device-type',
    header: 'Root device type',
    cell: ({ rootDeviceType }) => <ValueText kind="fixed" value={rootDeviceType} none={NONE} />,
  },
];

function listFailure(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'image list');
  const first = `Could not load ${IMAGES_WORD}.`;
  return failure.kind === 'other' && !state.recovery ? { ...state, first, firstText: first } : state;
}

/**
 * `/aws/ec2/images`. A failed read, or a list shown while the connection was not connected, is read again by itself
 * once the connection is connected again. After a 501 nothing on the page asks for the images again until a lost
 * connection is back.
 */
export function ImageListPage({ connection }: ScreenPageProps) {
  useShowsResources(IMAGES_WORD);
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const client = useQueryClient();
  const [announcement, announce] = useAnnouncer();
  const { engineOrigin } = connection;

  const [parameters, setParameters] = useSearchParams();
  const own = parameters.get(OWNER_PARAMETER) === OWN_IMAGES;
  const [nameText, setNameText] = useState('');
  const [name, setName] = useState('');
  const listing = useImageListing(engineOrigin, own, name);
  const { items, refresh } = listing;

  const [selectedId, setSelectedId] = useState<string>();
  // The image as it was when its dialog opened: a read behind the dialog does not change it.
  const [deregistering, setDeregistering] = useState<CatalogueImage>();
  const [pending, setPending] = useState(false);
  const [dialogFailure, setDialogFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  const inFlight = useRef(false);

  const readFailure = listing.failure && {
    failure: listing.failure,
    state: listFailure(listing.failure, connection),
  };
  // A scope, a name and a page are each another `DescribeImages`.
  const unreadable = unavailableRead(listing.failure);

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureLine = readFailure?.state.firstText;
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
    if (failureLine !== undefined) announce(failureLine);
  }
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected && ((listing.failure !== undefined && unreadable === undefined) || wasDown)) {
      setWasDown(false);
      refresh();
    }
  }

  const selected = own ? items?.find(({ id }) => id === selectedId) : undefined;
  let blocked: string | undefined;
  if (unavailable) blocked = 'Not implemented by the emulator.';
  else if (selected === undefined) blocked = 'Select one image.';

  const handleScope = (scope: string) => {
    setSelectedId(undefined);
    setParameters(scope === OWN_IMAGES ? { [OWNER_PARAMETER]: OWN_IMAGES } : {}, { replace: true });
  };

  const changeName = (next: string) => {
    setSelectedId(undefined);
    setName(next);
  };

  const handleDeregister = async ({ id }: CatalogueImage) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setDialogFailure(undefined);
    try {
      await deregisterImage(engineOrigin ?? noEndpoint(), id, signal);
      if (signal.aborted) return;
      setDeregistering(undefined);
      setSelectedId(undefined);
      flash.show([{ type: 'success', content: `Deregistered image ${id}.` }]);
      invalidateImages(client);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, IMAGE_OPERATIONS.deregisterImage);
      const item = actionFailureItem(reason, 'Deregister image', engineOrigin);
      if (reason.kind === 'not-implemented') {
        // Nothing in the dialog can be corrected: the action becomes unavailable on the page, which says why.
        setUnavailable(true);
        setDeregistering(undefined);
        flash.show([item]);
      } else {
        setDialogFailure(item);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  };

  let empty: ReactNode;
  if (readFailure !== undefined) {
    empty = <Ec2ReadFailure {...readFailure} onRetry={refresh} />;
  } else {
    let text = 'No images found.';
    if (listing.pastEnd) text = 'No more images.';
    else if (listing.openEnd) text = 'No images on this page.';
    else if (name !== '') text = 'No images match this name.';
    empty = (
      <Box textAlign="center" color="inherit">
        <Box variant="strong" color="inherit">
          {text}
        </Box>
        {name !== '' && (
          <Box margin={{ top: 's' }}>
            <Button
              onClick={() => {
                setNameText('');
                changeName('');
              }}
            >
              Clear filter
            </Button>
          </Box>
        )}
      </Box>
    );
  }

  return (
    <>
      <Table<CatalogueImage>
        variant="full-page"
        trackBy="id"
        items={items ?? []}
        columnDefinitions={COLUMNS}
        wrapLines
        stickyColumns={{ first: 2 }}
        {...(own && {
          selectionType: 'single' as const,
          selectedItems: selected === undefined ? [] : [selected],
          onSelectionChange: ({ detail }) => setSelectedId(detail.selectedItems[0]?.id),
        })}
        ariaLabels={{
          selectionGroupLabel: 'Image selection',
          itemSelectionLabel: (_, image) => (image.name === undefined ? image.id : `${image.name} (${image.id})`),
        }}
        loading={listing.loading}
        loadingText={`Loading ${IMAGES_WORD}…`}
        empty={empty}
        filter={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl
              label="Owner"
              selectedId={own ? OWN_IMAGES : ALL_IMAGES}
              options={
                unreadable === undefined
                  ? SCOPES
                  : SCOPES.map((scope) => ({ ...scope, disabled: true, disabledReason: unavailableReason(unreadable) }))
              }
              onChange={({ detail }) => handleScope(detail.selectedId)}
            />
            <TextFilter
              filteringText={nameText}
              disabled={unreadable !== undefined}
              filteringPlaceholder="Filter by name"
              filteringAriaLabel="Filter by name"
              filteringClearAriaLabel="Clear the name filter"
              onChange={({ detail }) => setNameText(detail.filteringText)}
              onDelayedChange={({ detail }) => {
                // Text typed just before a 501 arrives here after it.
                if (unreadable !== undefined) setNameText(name);
                else if (detail.filteringText !== name) changeName(detail.filteringText);
              }}
            />
          </SpaceBetween>
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            description="The name filter is case-sensitive. Use * to match any number of characters."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Ec2ReadButton
                  iconName="refresh"
                  ariaLabel="Refresh"
                  loading={listing.loading}
                  failure={listing.failure}
                  onRead={refresh}
                />
                {own && (
                  <Button
                    disabled={blocked !== undefined}
                    {...(blocked !== undefined && { disabledReason: blocked })}
                    onClick={() => {
                      setDialogFailure(undefined);
                      setDeregistering(selected);
                    }}
                  >
                    Deregister image
                  </Button>
                )}
                <Button href={CREATE_IMAGE_PATH} onFollow={handleFollow}>
                  {CREATE_IMAGE_TITLE}
                </Button>
                <Button variant="primary" href={REGISTER_IMAGE_PATH} onFollow={handleFollow}>
                  {REGISTER_IMAGE_TITLE}
                </Button>
              </SpaceBetween>
            }
          >
            {IMAGES_TITLE}
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={listing.loading || unreadable !== undefined}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => {
              setSelectedId(undefined);
              listing.goToPage(detail.currentPageIndex);
            }}
          />
        }
      />
      {deregistering !== undefined && (
        <ImageDeregisterDialog
          image={deregistering}
          pending={pending}
          failure={dialogFailure}
          onConfirm={() => void handleDeregister(deregistering)}
          onDismiss={() => setDeregistering(undefined)}
        />
      )}
      {announcement}
    </>
  );
}
