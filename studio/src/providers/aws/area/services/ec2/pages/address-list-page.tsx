import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useRef, useState } from 'react';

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
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { ADDRESS_OPERATIONS, type ElasticAddress } from '../address-api';
import {
  ADDRESSES_TITLE,
  ADDRESSES_WORD,
  addressIdentity,
  addressKey,
  addressName,
  ALLOCATE_ADDRESS_PATH,
  ALLOCATE_ADDRESS_TITLE,
  RELEASE_BLOCKED,
} from '../address-format';
import { useAddressChanges, useAddressesReading, useAddressListing, useReadAddressesAgain } from '../address-queries';
import { AddressAssociateDialog } from '../components/address-associate-dialog';
import { useAddressConnection } from '../components/address-connection';
import { AddressDetails } from '../components/address-details';
import { AddressDisassociateDialog } from '../components/address-disassociate-dialog';
import { AddressDisplaced } from '../components/address-displaced';
import { AddressInstanceIp } from '../components/address-instance-ip';
import { AddressReleaseDialog } from '../components/address-release-dialog';
import { Ec2ReadButton, Ec2ReadFailure } from '../components/ec2-read-action';
import { unavailableRead } from '../components/ec2-read-unavailable';
import { instanceHref, NONE } from '../format';

// The Elastic IP addresses (issue 560): every address of one `DescribeAddresses`, which has no pages, so the table
// pages what that answer holds. The selected address shows the rest of its values under the table and takes the
// actions: associate it with an instance while it is free, disassociate it while it is bound, release it while free.

/** The rows of one page of the table. */
const ADDRESSES_PAGE_SIZE = 25;

const SELECT_ONE = 'Select one address.';
const ALREADY_ASSOCIATED = 'Disassociate this address before associating it again.';
const NOT_ASSOCIATED = 'This address is not associated.';
const NO_ALLOCATION = 'The emulator gave no allocation ID for this address.';
const NOT_IMPLEMENTED = 'Not implemented by the emulator.';

type Action = 'associate' | 'disassociate' | 'release';

const ACTIONS: Readonly<Record<Action, { operation: string; label: string }>> = {
  associate: { operation: ADDRESS_OPERATIONS.associateAddress, label: 'Associate address' },
  disassociate: { operation: ADDRESS_OPERATIONS.disassociateAddress, label: 'Disassociate address' },
  release: { operation: ADDRESS_OPERATIONS.releaseAddress, label: 'Release address' },
};

/** Why `action` cannot be taken on the selected address; `undefined` when it can. */
function blockedReason(action: Action, address: ElasticAddress | undefined): string | undefined {
  if (address === undefined) return SELECT_ONE;
  const bound = address.associationId !== undefined;
  if (action === 'disassociate') return bound ? undefined : NOT_ASSOCIATED;
  if (bound) return action === 'associate' ? ALREADY_ASSOCIATED : RELEASE_BLOCKED;
  return address.allocationId === undefined ? NO_ALLOCATION : undefined;
}

/** The state of a failed list read: the area's own, a refusal under the words of the list. */
function listFailure(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'Elastic IP address list');
  const first = `Could not load ${ADDRESSES_WORD}.`;
  return failure.kind === 'other' && !state.recovery ? { ...state, first, firstText: first } : state;
}

/**
 * `/aws/ec2/addresses`. A failed read, or a list shown while the connection was not connected, is read again by itself
 * once the connection is connected again.
 */
export function AddressListPage({ connection }: ScreenPageProps) {
  useShowsResources(ADDRESSES_WORD);
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const { engineOrigin } = connection;
  const currentConnection = useAddressConnection(connection);
  const listing = useAddressListing(engineOrigin);
  const reading = useAddressesReading();
  const readAgain = useReadAddressesAgain();
  const changes = useAddressChanges(engineOrigin);
  const { items, refresh } = listing;

  const [pageIndex, setPageIndex] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string>();
  // The address as it was when its dialog opened: a read behind the dialog changes neither.
  const [dialog, setDialog] = useState<{ action: Action; address: ElasticAddress }>();
  const [pending, setPending] = useState(false);
  const [dialogFailure, setDialogFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState<readonly Action[]>([]);
  const inFlight = useRef(false);

  const readFailure =
    listing.failure === undefined
      ? undefined
      : { failure: listing.failure, state: listFailure(listing.failure, connection) };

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
    if (failureLine !== undefined) {
      announce(failureLine);
    }
  }
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    const failed = listing.failure !== undefined && unavailableRead(listing.failure) === undefined;
    if (connected && (failed || wasDown)) {
      setWasDown(false);
      refresh();
    }
  }

  const all = items ?? [];
  const pagesCount = Math.max(1, Math.ceil(all.length / ADDRESSES_PAGE_SIZE));
  const page = Math.min(pageIndex, pagesCount);
  const rows = all.slice((page - 1) * ADDRESSES_PAGE_SIZE, page * ADDRESSES_PAGE_SIZE);
  const selected = rows.find((row) => addressKey(row) === selectedKey);

  const closeDialog = () => {
    setDialog(undefined);
    setDialogFailure(undefined);
  };

  const run = async (action: Action, send: (signal: AbortSignal) => Promise<void>, success: FlashItem) => {
    if (inFlight.current || unavailable.includes(action)) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setDialogFailure(undefined);
    try {
      await send(signal);
      if (signal.aborted) return;
      closeDialog();
      flash.show([success]);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, ACTIONS[action].operation);
      const item = actionFailureItem(reason, ACTIONS[action].label, engineOrigin);
      if (reason.kind === 'not-implemented') {
        // Nothing in the dialog can be corrected: the action becomes unavailable on the page, which says why.
        setUnavailable((current) => [...current, action]);
        closeDialog();
        flash.show([item]);
      } else {
        setDialogFailure(item);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  };

  const handleAssociate = (address: ElasticAddress, instanceId: string, displaced: ElasticAddress | undefined) => {
    const { allocationId } = address;
    if (allocationId === undefined) return;
    void run('associate', (signal) => changes.associate({ allocationId, instanceId }, signal), {
      type: 'success',
      content: (
        <>
          {`Associated ${addressName(address)} with ${instanceId}.`}
          {displaced !== undefined && (
            <>
              {' '}
              <AddressDisplaced source={currentConnection} displaced={displaced} />
            </>
          )}
        </>
      ),
    });
  };

  const handleDisassociate = (address: ElasticAddress) => {
    const { associationId, instanceId } = address;
    if (associationId === undefined) return;
    void run('disassociate', (signal) => changes.disassociate(associationId, instanceId, signal), {
      type: 'success',
      content: (
        <>
          {`Disassociated ${addressName(address)}.`}
          {instanceId !== undefined && (
            <>
              {' '}
              <AddressInstanceIp source={currentConnection} id={instanceId} />
            </>
          )}
        </>
      ),
    });
  };

  const handleRelease = (address: ElasticAddress) => {
    const { allocationId } = address;
    if (allocationId === undefined) return;
    void run('release', (signal) => changes.release(allocationId, signal), {
      type: 'success',
      content: `Released ${addressIdentity(address)}.`,
    });
  };

  const actionButton = (action: Action) => {
    const reason = unavailable.includes(action) ? NOT_IMPLEMENTED : blockedReason(action, selected);
    return (
      <Button
        disabled={reason !== undefined}
        disabledReason={reason}
        onClick={() => {
          if (selected !== undefined) {
            setDialogFailure(undefined);
            setDialog({ action, address: selected });
            // What an association displaces is said from the addresses as they are now, not as the page last read them.
            if (action === 'associate') readAgain();
          }
        }}
      >
        {ACTIONS[action].label}
      </Button>
    );
  };

  const columns: TableProps.ColumnDefinition<ElasticAddress>[] = [
    {
      id: 'public-ip',
      header: 'Public IP address',
      isRowHeader: true,
      cell: (row) => <ValueText kind="fixed" value={row.publicIp} none={NONE} />,
    },
    {
      id: 'allocation-id',
      header: 'Allocation ID',
      minWidth: '26ch',
      cell: (row) => <ValueText kind="name" value={row.allocationId} none={NONE} />,
    },
    {
      id: 'instance-id',
      header: 'Instance ID',
      minWidth: '24ch',
      cell: ({ instanceId }) =>
        instanceId === undefined ? (
          NONE
        ) : (
          <Link href={instanceHref(instanceId)} onFollow={handleFollow}>
            <ValueText kind="name" value={instanceId} />
          </Link>
        ),
    },
    {
      id: 'private-ip',
      header: 'Private IP address',
      cell: (row) => <ValueText kind="fixed" value={row.privateIp} none={NONE} />,
    },
    {
      id: 'association-id',
      header: 'Association ID',
      minWidth: '26ch',
      cell: (row) => <ValueText kind="name" value={row.associationId} none={NONE} />,
    },
  ];

  const allocateLink = (
    <Button variant="primary" href={ALLOCATE_ADDRESS_PATH} onFollow={handleFollow}>
      {ALLOCATE_ADDRESS_TITLE}
    </Button>
  );
  const status = { pending, failure: dialogFailure, onDismiss: closeDialog };

  return (
    <SpaceBetween size="l">
      <Table<ElasticAddress>
        variant="full-page"
        items={rows}
        trackBy={addressKey}
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          const [chosen] = detail.selectedItems;
          setSelectedKey(chosen === undefined ? undefined : addressKey(chosen));
        }}
        ariaLabels={{
          selectionGroupLabel: 'Elastic IP address selection',
          itemSelectionLabel: (_, row) => addressIdentity(row),
        }}
        columnDefinitions={columns}
        wrapLines
        loading={listing.loading}
        loadingText={`Loading ${ADDRESSES_WORD}…`}
        empty={
          readFailure === undefined ? (
            <Box textAlign="center" variant="strong" color="inherit">
              {`No ${ADDRESSES_WORD} found.`}
            </Box>
          ) : (
            <Ec2ReadFailure {...readFailure} onRetry={refresh} />
          )
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={items === undefined ? undefined : `(${String(items.length)})`}
            description="Select an address to see its network details and tags."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Ec2ReadButton
                  iconName="refresh"
                  ariaLabel="Refresh"
                  loading={listing.loading}
                  failure={listing.failure}
                  onRead={refresh}
                />
                {actionButton('associate')}
                {actionButton('disassociate')}
                {actionButton('release')}
                {allocateLink}
              </SpaceBetween>
            }
          >
            {ADDRESSES_TITLE}
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={page}
            pagesCount={pagesCount}
            disabled={items === undefined}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (number) => `Page ${String(number)}`,
            }}
            onChange={({ detail }) => {
              setSelectedKey(undefined);
              setPageIndex(detail.currentPageIndex);
            }}
          />
        }
      />
      {selected !== undefined && <AddressDetails address={selected} />}
      {dialog?.action === 'associate' && (
        <AddressAssociateDialog
          {...status}
          connection={connection}
          endpoint={engineOrigin}
          address={dialog.address}
          addresses={connected && !reading ? items : undefined}
          reading={reading}
          readFailure={readFailure}
          onReadAgain={readAgain}
          onConfirm={(instanceId, displaced) => {
            handleAssociate(dialog.address, instanceId, displaced);
          }}
        />
      )}
      {dialog?.action === 'disassociate' && (
        <AddressDisassociateDialog
          {...status}
          address={dialog.address}
          onConfirm={() => {
            handleDisassociate(dialog.address);
          }}
        />
      )}
      {dialog?.action === 'release' && dialog.address.allocationId !== undefined && (
        <AddressReleaseDialog
          {...status}
          publicIp={dialog.address.publicIp}
          allocationId={dialog.address.allocationId}
          onConfirm={() => {
            handleRelease(dialog.address);
          }}
        />
      )}
      {announcement}
    </SpaceBetween>
  );
}
