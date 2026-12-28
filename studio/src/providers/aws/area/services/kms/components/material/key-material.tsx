import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import Table from '@cloudscape-design/components/table';
import { useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { ReadFailure } from '../../../../components/failure-states';
import { creationDateText } from '../../../../components/format-date';
import { ValueText } from '../../../../components/value-text';
import {
  hasMaterialRecords,
  holdsImportedMaterial,
  isExternal,
  MATERIAL_OPERATIONS,
  stateTakesMaterialDeletion,
  type KeyMaterial as MaterialRecord,
} from '../../material-api';
import { connectionFailure, readFailureState, useKeyMaterials } from '../../queries';
import type { KeyChanges } from '../../reconcile';
import { useRotationRetryFocus } from '../rotation/use-rotation-retry-focus';
import { DELETE_MATERIAL, DeleteMaterialDialog, KEY_ALONE } from './delete-material-dialog';
import type { MaterialPlace } from './material-change';

const TITLE = 'Key material';

/** A returned word with its date below, each only when it was returned. */
function WordAndDate({ word, date }: { word: string | undefined; date: Date | undefined }) {
  if (word === undefined && date === undefined) return <>–</>;
  return (
    <>
      <ValueText kind="fixed" value={word} />
      {date !== undefined && (
        <Box variant="small" display="block">
          <ValueText kind="fixed" value={creationDateText(date)} />
        </Box>
      )}
    </>
  );
}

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
  const [retried, setRetried] = useState(false);
  const { heading, retryRegion } = useRotationRetryFocus();
  const offline = connectionFailure(connection, MATERIAL_OPERATIONS.list);
  const records = useKeyMaterials(connection.engineOrigin, keyId, offline === undefined || retried, revision, region);
  const failure = records.failure ?? (retried ? undefined : offline);
  const recovery =
    failure === undefined ? undefined : readFailureState(failure, connection, `key material (${failure.operation})`);

  return (
    <>
      <div className="aws-area-announcer" role="status" aria-label="Key material read status" aria-atomic="true">
        {recovery === undefined ? '' : `${recovery.firstText}.`}
      </div>
      {/* Records can repeat an ID or have none, so no value of a row tells it apart. */}
      <Table<MaterialRecord>
        variant="container"
        ariaLabels={{ tableLabel: TITLE }}
        wrapLines
        items={failure === undefined ? (records.items ?? []) : []}
        loading={failure === undefined && records.loading}
        loadingText="Loading key material…"
        header={
          <Header variant="h2" description="Material records and key status are reported separately." actions={actions}>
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
            header: 'Material ID',
            minWidth: '24ch',
            cell: ({ KeyMaterialId }) => <ValueText kind="name" value={KeyMaterialId} none="–" />,
          },
          {
            id: 'description',
            header: 'Description',
            cell: ({ KeyMaterialDescription }) => <ValueText kind="text" value={KeyMaterialDescription} none="–" />,
          },
          {
            id: 'state',
            header: 'Material state',
            cell: ({ KeyMaterialState }) => <ValueText kind="fixed" value={KeyMaterialState} none="–" />,
          },
          {
            id: 'import',
            header: 'Import state',
            cell: ({ ImportState }) => <ValueText kind="fixed" value={ImportState} none="–" />,
          },
          {
            id: 'expiration',
            header: 'Expiration',
            cell: ({ ExpirationModel, ValidTo }) => <WordAndDate word={ExpirationModel} date={ValidTo} />,
          },
          {
            id: 'rotation',
            header: 'Rotation',
            cell: ({ RotationType, RotationDate }) => <WordAndDate word={RotationType} date={RotationDate} />,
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
    </>
  );
}

/** The imported material of a key. A key whose material KMS generates shows nothing here. */
export function KeyMaterial({
  connection,
  metadata,
  place,
  changes,
  revision,
  busy,
}: {
  connection: AreaConnection;
  metadata: KeyMetadata;
  place: MaterialPlace;
  changes: KeyChanges;
  /** Another number reads the records again from their first page. */
  revision: number;
  /** Another change of the key itself is in flight or not read back yet. */
  busy: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  if (!isExternal(metadata)) return null;

  const records = hasMaterialRecords(metadata);
  const stateReason = !stateTakesMaterialDeletion(metadata.KeyState)
    ? `The key must be Enabled or Disabled. It is ${metadata.KeyState ?? 'in an unknown state'}.`
    : holdsImportedMaterial(metadata)
      ? undefined
      : 'KMS returns no imported material for this key.';
  const blockedReason =
    changes.held ??
    stateReason ??
    (busy ? 'Wait for Studio to confirm the current key state.' : undefined) ??
    (changes.disconnected ? 'Reconnect to the emulator to use this action.' : undefined);
  const unavailable =
    !records && changes.isUnavailable({ operation: MATERIAL_OPERATIONS.delete, configuration: KEY_ALONE });
  const openReason =
    blockedReason ?? (unavailable ? `Not implemented by the emulator (${MATERIAL_OPERATIONS.delete}).` : undefined);

  const actions = (
    <Button
      disabled={openReason !== undefined}
      {...(openReason === undefined ? {} : { disabledReason: openReason })}
      onClick={() => {
        changes.clearFailure();
        setDeleting(true);
      }}
    >
      {DELETE_MATERIAL}
    </Button>
  );

  return (
    <>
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
          KMS keeps no material records for this key spec. The key status and key configuration show what it returns of
          the imported material.
        </Container>
      )}
      {deleting && (
        <DeleteMaterialDialog
          connection={connection}
          metadata={metadata}
          place={place}
          changes={changes}
          blockedReason={blockedReason}
          onDismiss={() => setDeleting(false)}
        />
      )}
    </>
  );
}
