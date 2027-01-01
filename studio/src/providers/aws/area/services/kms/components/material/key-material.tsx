import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { ReadFailure } from '../../../../components/failure-states';
import { creationDateText } from '../../../../components/format-date';
import { ValueText } from '../../../../components/value-text';
import { IMPORT_NOT_IMPLEMENTED, importRefusal, importsKeySpec, takesPrimaryMaterial } from '../../import-api';
import {
  hasMaterialRecords,
  hasMaterialToDelete,
  holdsImportedMaterial,
  isExternal,
  MATERIAL_OPERATIONS,
  stateTakesMaterialDeletion,
  type KeyMaterial as MaterialRecord,
} from '../../material-api';
import { connectionFailure, readFailureState, useKeyMaterials, useMaterialInventory } from '../../queries';
import type { KeyChanges } from '../../reconcile';
import { useRotationRetryFocus } from '../rotation/use-rotation-retry-focus';
import { DELETE_MATERIAL, DeleteMaterialDialog, KEY_ALONE, NO_MATERIAL } from './delete-material-dialog';
import { PrimaryMaterialNote } from './import-guidance';
import { ImportMaterialDialog } from './import-material-dialog';
import type { MaterialPlace } from './material-change';
import { IMPORT_MATERIAL } from './material-text';
import { needsPrimaryMaterial } from './primary-material';
import { importAction, type ReplicaAction } from './replica-actions';
import { ReplicaImportDialog } from './replica-import-dialog';
import { ReplicaTarget } from './replica-target';
import type { ReplicaMaterialRead } from './use-replica-material';

const TITLE = 'Key material';
const COMPACT_TABLE_WIDTH = 480;
const OVERFLOW_HINT = 'Scroll sideways to see all columns.';

/** A returned word with a second one below, each only when it was returned. */
function WordAndBelow({ word, below }: { word: string | undefined; below: string | undefined }) {
  if (word === undefined && below === undefined) return <>–</>;
  return (
    <>
      <ValueText kind="fixed" value={word} />
      {below !== undefined && (
        <Box variant="small" display="block">
          <ValueText kind="fixed" value={below} />
        </Box>
      )}
    </>
  );
}

const dateText = (date: Date | undefined) => (date === undefined ? undefined : creationDateText(date));

const materialState = ({ KeyMaterialState, ImportState }: MaterialRecord) => (
  <WordAndBelow word={KeyMaterialState} below={ImportState} />
);
const STATE_COLUMN: TableProps.ColumnDefinition<MaterialRecord> = {
  id: 'state',
  header: 'State',
  cell: materialState,
};

/** The records of a symmetric key's imported material, each row as it was returned. */
function MaterialRecords({
  connection,
  place,
  revision,
  actions,
}: {
  connection: AreaConnection;
  place: MaterialPlace;
  revision: number;
  actions: ReactNode;
}) {
  const { keyId, region } = place.source;
  const section = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const [retried, setRetried] = useState(false);
  const { heading, retryRegion } = useRotationRetryFocus();
  const offline = connectionFailure(connection, MATERIAL_OPERATIONS.list);
  const records = useKeyMaterials(connection.engineOrigin, keyId, offline === undefined || retried, revision, region);
  const failure = records.failure ?? (retried ? undefined : offline);
  const recovery =
    failure === undefined ? undefined : readFailureState(failure, connection, `key material (${failure.operation})`);

  const hasRows = failure === undefined && (records.items?.length ?? 0) > 0;
  const showOverflow = hasRows && overflows;

  useLayoutEffect(() => {
    const table = section.current?.querySelector('table');
    const scrollPane = table?.parentElement;
    if (!table || !scrollPane) return;
    const measure = () => {
      const width = scrollPane.clientWidth;
      setCompact(width > 0 && width <= COMPACT_TABLE_WIDTH);
      setOverflows(scrollPane.scrollWidth > width);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(scrollPane);
    return () => observer.disconnect();
  }, [compact, hasRows]);

  return (
    <div ref={section}>
      <div className="aws-area-announcer" role="status" aria-label="Key material read status" aria-atomic="true">
        {recovery === undefined ? '' : `${recovery.firstText}.`}
      </div>
      {/* Records can repeat an ID or have none, so no value of a row tells it apart. */}
      <Table<MaterialRecord>
        variant="container"
        ariaLabels={{ tableLabel: showOverflow ? `${TITLE}. ${OVERFLOW_HINT}` : TITLE }}
        wrapLines
        items={failure === undefined ? (records.items ?? []) : []}
        loading={failure === undefined && records.loading}
        loadingText="Loading key material…"
        header={
          <Header
            variant="h2"
            description={`Material records and key status are reported separately.${showOverflow ? ` ${OVERFLOW_HINT}` : ''}`}
            actions={actions}
          >
            <span ref={heading} tabIndex={-1}>
              {TITLE}
            </span>
          </Header>
        }
        empty={
          recovery === undefined ? (
            <Box textAlign="center" color="inherit">
              {records.pastEnd ? 'No more material records.' : 'No material records returned.'}
            </Box>
          ) : (
            <div ref={retryRegion}>
              <ReadFailure
                state={recovery}
                onRetry={() => {
                  setRetried(true);
                  records.refresh();
                }}
              />
            </div>
          )
        }
        columnDefinitions={[
          {
            id: 'id',
            header: compact ? 'Material ID and state' : 'Material ID',
            minWidth: '24ch',
            cell: (record) => (
              <>
                <ValueText kind="name" value={record.KeyMaterialId} none="–" />
                {compact && <div>{materialState(record)}</div>}
              </>
            ),
          },
          {
            id: 'description',
            header: 'Description',
            cell: ({ KeyMaterialDescription }) => <ValueText kind="text" value={KeyMaterialDescription} none="–" />,
          },
          // A narrow table has the state with the ID, where it shows without scrolling.
          ...(compact ? [] : [STATE_COLUMN]),
          {
            id: 'expiration',
            header: 'Expiration',
            cell: ({ ExpirationModel, ValidTo }) => <WordAndBelow word={ExpirationModel} below={dateText(ValidTo)} />,
          },
          {
            id: 'rotation',
            header: 'Rotation',
            cell: ({ RotationType, RotationDate }) => (
              <WordAndBelow word={RotationType} below={dateText(RotationDate)} />
            ),
          },
        ]}
        pagination={
          (records.pagesCount > 1 || records.openEnd) && (
            <Pagination
              currentPageIndex={records.currentPage}
              pagesCount={records.pagesCount}
              openEnd={records.openEnd}
              onChange={({ detail }) => records.goToPage(detail.currentPageIndex)}
              ariaLabels={{
                nextPageLabel: 'Next page of key material',
                previousPageLabel: 'Previous page of key material',
                pageLabel: (page) => `Key material page ${String(page)}`,
              }}
            />
          )
        }
      />
    </div>
  );
}

/** The imported material of a key. A key whose material KMS generates shows nothing here. */
export function KeyMaterial({
  connection,
  metadata,
  place,
  changes,
  replica,
  revision,
  busy,
}: {
  connection: AreaConnection;
  metadata: KeyMetadata;
  place: MaterialPlace;
  changes: KeyChanges;
  /** What the primary of an Enabled symmetric replica lets it take. */
  replica: ReplicaMaterialRead;
  /** Another number reads the records again from their first page. */
  revision: number;
  /** Another change of the key itself is in flight or not read back yet. */
  busy: boolean;
}) {
  const [open, setOpen] = useState<'import' | 'delete' | ReplicaAction>();
  const records = hasMaterialRecords(metadata);
  const takesDeletion = stateTakesMaterialDeletion(metadata.KeyState);
  // Where DescribeKey names no current material, the records alone tell whether a version is left to delete.
  const undescribed = records && takesDeletion && !holdsImportedMaterial(metadata);
  const inventory = useMaterialInventory(
    connection.engineOrigin,
    place.source.keyId,
    undescribed && connectionFailure(connection, MATERIAL_OPERATIONS.list) === undefined,
    revision,
    place.source.region,
  );
  if (!isExternal(metadata)) return null;

  const stateReason = takesDeletion
    ? undefined
    : `The key must be Enabled or Disabled. It is ${metadata.KeyState ?? 'in an unknown state'}.`;
  const inventoryRead = !undescribed || inventory.materials !== undefined;
  // The dialog reads the records itself, so after a failed read it opens to name the failure and to offer Retry.
  const materialReason =
    inventory.failed || hasMaterialToDelete(metadata, inventory.materials ?? [])
      ? undefined
      : inventoryRead
        ? NO_MATERIAL
        : 'Wait for Studio to read the key material.';
  const waitReason =
    (busy ? 'Wait for Studio to confirm the current key state.' : undefined) ??
    (changes.disconnected ? 'Reconnect to the emulator to use this action.' : undefined);
  const blockedReason = changes.held ?? stateReason ?? waitReason;
  const importReason = changes.held ?? importRefusal(metadata) ?? waitReason;
  const fromPrimary = takesPrimaryMaterial(metadata);
  const offered = importAction(fromPrimary ? replica.decision : undefined, place.home);
  const offeredReason =
    changes.held ??
    (offered.action === undefined ? (offered.reason ?? importRefusal(metadata)) : undefined) ??
    waitReason;
  const unavailable =
    !records && changes.isUnavailable({ operation: MATERIAL_OPERATIONS.delete, configuration: KEY_ALONE });
  const openReason =
    blockedReason ??
    materialReason ??
    (unavailable ? `Not implemented by the emulator (${MATERIAL_OPERATIONS.delete}).` : undefined);

  const action = (label: string, disabledReason: string | undefined, onOpen: () => void) => (
    <Button
      disabled={disabledReason !== undefined}
      {...(disabledReason === undefined ? {} : { disabledReason })}
      onClick={() => {
        changes.clearFailure();
        onOpen();
      }}
    >
      {label}
    </Button>
  );
  const actions = (
    <SpaceBetween direction="horizontal" size="xs">
      {action(DELETE_MATERIAL, openReason, () => setOpen('delete'))}
      {!fromPrimary && action(IMPORT_MATERIAL, importReason, () => setOpen('import'))}
    </SpaceBetween>
  );
  const dialogProps = { connection, metadata, place, changes, onDismiss: () => setOpen(undefined) };

  return (
    <>
      <SpaceBetween size="l">
        {fromPrimary && (
          <ReplicaTarget
            connection={connection}
            keyId={place.source.keyId}
            home={place.home}
            metadata={metadata}
            read={replica}
            action={action(offered.label, offeredReason, () => {
              // The dialog decides from the read of its own opening.
              replica.startOver();
              setOpen(offered.action);
            })}
          />
        )}
        {needsPrimaryMaterial(metadata) && <PrimaryMaterialNote metadata={metadata} />}
        {records ? (
          <MaterialRecords connection={connection} place={place} revision={revision} actions={actions} />
        ) : (
          <Container
            header={
              <Header variant="h2" actions={actions}>
                {TITLE}
              </Header>
            }
          >
            {importsKeySpec(metadata) ? (
              'KMS keeps no material records for this key spec. The key status and key configuration show what it returns of the imported material.'
            ) : (
              <>
                <StatusIndicator type="info">{IMPORT_NOT_IMPLEMENTED}.</StatusIndicator>
                <Box variant="p">
                  The emulator imports no material for the key spec <ValueText kind="fixed" value={metadata.KeySpec} />,
                  so this key cannot get any.
                </Box>
              </>
            )}
          </Container>
        )}
      </SpaceBetween>
      {open === 'import' && <ImportMaterialDialog {...dialogProps} blockedReason={importReason} />}
      {(open === 'stage' || open === 'sync' || open === 'reimport') && (
        <ReplicaImportDialog {...dialogProps} read={replica} action={open} blockedReason={changes.held ?? waitReason} />
      )}
      {open === 'delete' && <DeleteMaterialDialog {...dialogProps} blockedReason={blockedReason} />}
    </>
  );
}
