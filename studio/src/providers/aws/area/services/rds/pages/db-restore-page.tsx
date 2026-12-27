import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DbRestoreForm } from '../components/db-restore-form';
import { RdsReadFailure } from '../components/db-snapshot-read-failure';
import { StatusValue } from '../components/status';
import { RESTORE_OPERATIONS, type RestoreSettings } from '../db-restore-api';
import { useDbSnapshot, useRestoreDbSnapshot } from '../db-restore-queries';
import { acceptedNote } from '../db-snapshot-accepted';
import type { DbSnapshot } from '../db-snapshot-api';
import {
  DB_SNAPSHOTS_PATH,
  DB_SNAPSHOTS_TITLE,
  engineText,
  instanceHref,
  INSTANCES_PATH,
  NONE,
  RESTORE_DB_SNAPSHOT_TITLE,
} from '../format';

// "Restore DB snapshot" (issue 579): the DB snapshot of the address, read by its exact identifier, above what the new
// DB instance is given. Without the snapshot there is nothing to restore, so no form is shown.

const NOT_FOUND: readonly string[] = ['DBSnapshotNotFound', 'DBSnapshotNotFoundFault'];

const isMissing = (failure: RequestFailure | undefined) =>
  failure?.kind === 'other' && NOT_FOUND.includes(failure.code);

function storageText({ allocatedStorage, storageType }: DbSnapshot): string | undefined {
  const size = allocatedStorage === undefined ? undefined : `${String(allocatedStorage)} GiB`;
  return [size, storageType].filter(Boolean).join(' ') || undefined;
}

function Summary({ snapshot }: { snapshot: DbSnapshot }) {
  return (
    <Container header={<Header variant="h2">DB snapshot</Header>}>
      <KeyValuePairs
        columns={3}
        minColumnWidth={220}
        ariaLabel="DB snapshot"
        items={[
          { label: 'DB snapshot name', value: <ValueText kind="name" value={snapshot.id} /> },
          { label: 'Status', value: <StatusValue status={snapshot.status} /> },
          { label: 'Source DB instance', value: <ValueText kind="name" value={snapshot.sourceId} none={NONE} /> },
          {
            label: 'Engine',
            value: <ValueText kind="fixed" value={engineText(snapshot.engine, snapshot.engineVersion)} none={NONE} />,
          },
          { label: 'Storage', value: <ValueText kind="fixed" value={storageText(snapshot)} none={NONE} /> },
          { label: 'Created', value: <ValueText kind="fixed" value={creationDateText(snapshot.createdAt)} /> },
        ]}
      />
    </Container>
  );
}

function NotFound() {
  const handleFollow = useFollow();
  return (
    <Container>
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            DB snapshot not found
          </Box>
          <Box variant="p" color="inherit">
            The emulator holds no DB snapshot with this identifier.
          </Box>
          <Link href={DB_SNAPSHOTS_PATH} onFollow={handleFollow}>
            View {DB_SNAPSHOTS_TITLE}
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

/** `/aws/rds/db-snapshots/restore/{id}`. */
export function DbRestorePage({ connection, params }: ScreenPageProps) {
  useShowsResources(DB_SNAPSHOTS_TITLE);
  const id = params['id'] ?? '';
  const { engineOrigin } = connection;
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const restore = useRestoreDbSnapshot(engineOrigin);
  const { value: snapshot, failure: readFailure, refresh } = useDbSnapshot(engineOrigin, id);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  // A press while an earlier one is in flight sends nothing.
  const inFlight = useRef(false);

  // Kept from the previous render, as React's own pattern for it, so a return of the connection is acted on once.
  const connected = connection.result?.kind === 'connected';
  const [seenConnected, setSeenConnected] = useState(connected);
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected && readFailure !== undefined) refresh();
  }

  const handleRestore = async (identifier: string, settings: RestoreSettings) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      const restoredId = await restore({ identifier, snapshotId: id, ...settings }, signal);
      if (signal.aborted) return;
      const note = acceptedNote(RESTORE_OPERATIONS.restore);
      if (restoredId === undefined) {
        // Accepted, but nothing says what the new DB instance is called: the list shows what the emulator holds.
        flash.handOver(
          INSTANCES_PATH,
          [
            { type: 'success', content: `Restore requested from DB snapshot ${id}.` },
            { type: 'info', content: 'The emulator did not return the identifier of the new DB instance.' },
          ],
          note,
        );
      } else {
        flash.handOver(
          instanceHref(restoredId),
          [{ type: 'success', content: `Restore requested for ${restoredId}.` }],
          note,
        );
      }
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, RESTORE_OPERATIONS.restore);
      if (refused.kind === 'not-implemented') setUnavailable(true);
      setFailure(actionFailureItem(refused, `Restore DB snapshot ${id}`, engineOrigin));
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  };

  let content;
  if (snapshot === null || isMissing(readFailure)) {
    content = <NotFound />;
  } else if (readFailure !== undefined) {
    content = (
      <Container>
        <RdsReadFailure
          failure={readFailure}
          state={readFailureState(readFailure, connection, 'DB snapshot')}
          onRetry={refresh}
        />
      </Container>
    );
  } else if (snapshot === undefined) {
    content = (
      <Container>
        <Box textAlign="center" color="inherit">
          <StatusIndicator type="loading">Loading DB snapshot</StatusIndicator>
        </Box>
      </Container>
    );
  } else {
    content = (
      <SpaceBetween size="l">
        <Summary snapshot={snapshot} />
        <DbRestoreForm
          connection={connection}
          snapshot={snapshot}
          pending={pending}
          failure={failure}
          unavailable={unavailable}
          onTry={() => setFailure(undefined)}
          onRestore={(identifier, settings) => void handleRestore(identifier, settings)}
        />
      </SpaceBetween>
    );
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={
          <>
            Create a new DB instance from <ValueText kind="name" value={id} />.
          </>
        }
      >
        {RESTORE_DB_SNAPSHOT_TITLE}
      </Header>
      {content}
    </SpaceBetween>
  );
}
