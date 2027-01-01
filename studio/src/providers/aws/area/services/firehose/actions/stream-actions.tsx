import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import type { StreamSlotProps } from '../pages/detail/detail-page';
import { useDeleteStream, usePutRecord, usePutRecordBatch, useStartEncryption, useStopEncryption } from '../queries';
import { canStartEncryption, canStopEncryption, readStreamEncryption, recordOperations } from '../requests/readings';
import type { StreamDescription } from '../requests/streams';
import { StartEncryptionDialog, StopEncryptionDialog } from './encryption-dialogs';
import { RecordsDialog } from './records-dialog';
import { clearRefusal, STREAM_MISSING, unavailableReason } from './unavailable-reason';
import { WriteFailure } from './write-failure';

const NOT_LOADED = 'The delivery stream is not loaded.';

export type StreamActionsProps = StreamSlotProps & {
  /**
   * The current description says that the stream does not exist. No action is offered then. Keep this mounted all the
   * same: a dialog that is open stays, sends nothing more, and still shows how its pending request ends.
   */
  missing?: boolean;
  /**
   * Leads to the list with the result: `flash.handOver(...deletionRequested(name))`. It is called once, when the
   * emulator takes the request, and also when these actions are gone by then, since the description can be missing
   * before the answer comes. Give it from what stays mounted for the whole visit of the stream's page, and let it do
   * nothing once that visit has ended.
   */
  onDeletionRequested: (name: string) => void;
};

/** Why the stream takes no test records here. */
function recordsBlocked(stream: StreamDescription): string | undefined {
  if (recordOperations(stream).length > 0) return undefined;
  if (stream.DeliveryStreamType !== 'DirectPut') return 'Only a stream with Direct PUT as its source takes records.';
  if (stream.DeliveryStreamStatus !== 'ACTIVE') return 'The stream is not active. Refresh to see its latest status.';
  return 'Test records need one S3 destination without partitioning, format conversion or processors other than a newline delimiter.';
}

function changingEncryption(stream: StreamDescription): string | undefined {
  const encryption = stream.DeliveryStreamEncryptionConfiguration;
  return readStreamEncryption(encryption).changing
    ? `Encryption is ${encryption?.Status ?? ''}. Refresh to see the latest state.`
    : undefined;
}

function startBlocked(stream: StreamDescription): string | undefined {
  if (!canStartEncryption(stream))
    return 'Only a stream with Direct PUT as its source can enable or change encryption.';
  return changingEncryption(stream);
}

function stopBlocked(stream: StreamDescription): string | undefined {
  return canStopEncryption(stream) ? undefined : (changingEncryption(stream) ?? 'Stream encryption is not enabled.');
}

/**
 * A stream's name with the end of its sentence in the same box, so that a long name does not push the end onto a line
 * of its own. A stream's name holds nothing that `NameText` would have to spell out.
 */
function NameAndEnd({ name, end }: { name: string; end: string }) {
  return <ValueText kind="name" value={`${name}${end}`} />;
}

const withReason = (reason: string | undefined) =>
  reason === undefined ? {} : { disabled: true, disabledReason: reason };

/** Test records, stream encryption and deletion, each from the current description alone. */
export function StreamActions(props: StreamActionsProps) {
  // Another stream or engine starts without the dialogs, results and refusals of this one.
  return <ActionsOfStream key={JSON.stringify([props.connection.engineOrigin, props.name])} {...props} />;
}

function ActionsOfStream({
  connection,
  name,
  stream,
  missing = false,
  onAccepted,
  onDeletionRequested,
}: StreamActionsProps) {
  const flash = usePageFlash();
  const single = usePutRecord(connection, name);
  const batch = usePutRecordBatch(connection, name);
  const start = useStartEncryption(connection, name);
  const stop = useStopEncryption(connection, name);
  const deletion = useDeleteStream(connection, name);
  /** `stop` keeps the description it was opened with, whose source decides the warning. */
  const [open, setOpen] = useState<
    { kind: 'records' | 'start' | 'delete' } | { kind: 'stop'; stream: StreamDescription }
  >();

  // The description from before an accepted encryption change says nothing of the change.
  const latest = useRef(stream);
  useLayoutEffect(() => {
    latest.current = stream;
  }, [stream]);
  const [outdated, setOutdated] = useState<StreamDescription>();
  const awaited =
    stream !== undefined && stream === outdated
      ? 'An encryption change was requested. Refresh to see the latest state.'
      : undefined;

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const failures = { PutRecord: single.failure, PutRecordBatch: batch.failure };
  const allowed = stream === undefined ? [] : recordOperations(stream);
  const operations = allowed.filter((operation) => unavailableReason(failures[operation]) === undefined);
  const noStream = missing ? STREAM_MISSING : NOT_LOADED;
  const noRecords = stream === undefined ? noStream : recordsBlocked(stream);
  const recordsReason =
    noRecords ??
    (operations.length > 0 ? undefined : allowed.map((operation) => unavailableReason(failures[operation])).join('. '));
  const startReason = (stream === undefined ? noStream : startBlocked(stream)) ?? awaited;
  const stopReason = (stream === undefined ? noStream : stopBlocked(stream)) ?? awaited;
  const encrypted = stream !== undefined && canStopEncryption(stream);
  const deleteUnavailable = unavailableReason(deletion.failure);

  const close = () => setOpen(undefined);

  function handleEncryptionAccepted() {
    flash.show([
      {
        type: 'success',
        content: (
          <>
            Encryption change requested for <NameText name={name} />.
          </>
        ),
      },
    ]);
    setOutdated(latest.current);
    onAccepted();
    close();
  }

  function handleDelete() {
    deletion.submit(undefined, (_, here) => {
      // Still shown but not `here`: the page reads another target by now.
      if (mounted.current && !here) return;
      close();
      onDeletionRequested(name);
    });
  }

  return (
    <>
      {!missing && (
        <SpaceBetween direction="horizontal" size="xs">
          <Button
            {...withReason(recordsReason)}
            onClick={() => {
              clearRefusal(single);
              clearRefusal(batch);
              setOpen({ kind: 'records' });
            }}
          >
            Send test records
          </Button>
          <ButtonDropdown
            items={[
              {
                id: 'start',
                text: encrypted ? 'Change encryption key' : 'Enable encryption',
                ...withReason(startReason ?? unavailableReason(start.failure)),
              },
              { id: 'stop', text: 'Stop encryption', ...withReason(stopReason ?? unavailableReason(stop.failure)) },
            ]}
            onItemClick={({ detail }) => {
              if (detail.id === 'start') {
                clearRefusal(start);
                setOpen({ kind: 'start' });
              } else if (stream !== undefined) {
                clearRefusal(stop);
                setOpen({ kind: 'stop', stream });
              }
            }}
          >
            Stream encryption
          </ButtonDropdown>
          <Button
            {...withReason(stream === undefined ? noStream : deleteUnavailable)}
            onClick={() => {
              clearRefusal(deletion);
              setOpen({ kind: 'delete' });
            }}
          >
            Delete
          </Button>
        </SpaceBetween>
      )}
      {open?.kind === 'records' && (
        <RecordsDialog
          name={name}
          operations={allowed}
          blocked={noRecords}
          single={single}
          batch={batch}
          onDismiss={close}
        />
      )}
      {open?.kind === 'start' && (
        <StartEncryptionDialog
          connection={connection}
          name={name}
          stream={stream}
          write={start}
          blocked={startReason}
          onAccepted={handleEncryptionAccepted}
          onDismiss={close}
        />
      )}
      {open?.kind === 'stop' && (
        <StopEncryptionDialog
          name={name}
          stream={stream ?? open.stream}
          write={stop}
          blocked={stopReason}
          onAccepted={handleEncryptionAccepted}
          onDismiss={close}
        />
      )}
      <ConfirmNameDialog
        visible={open?.kind === 'delete'}
        header={
          <>
            Delete delivery stream <NameAndEnd name={name} end="?" />
          </>
        }
        body={
          <>
            This removes the delivery stream from your local emulator. Type{' '}
            <NameAndEnd name={name} end=" to confirm." />
          </>
        }
        label="Delivery stream name"
        name={name}
        nameCopy={
          <CopyToClipboard
            variant="button"
            textToCopy={name}
            copyButtonText="Copy delivery stream name"
            copySuccessText="Delivery stream name copied"
            copyErrorText="Delivery stream name could not be copied"
            popoverRenderWithPortal={false}
          />
        }
        action="Delete"
        pending={deletion.pending}
        pendingText="Requesting deletion"
        unavailable={
          deletion.failure !== undefined && deleteUnavailable !== undefined ? (
            <WriteFailure failure={deletion.failure} />
          ) : stream === undefined ? (
            noStream
          ) : undefined
        }
        feedback={
          deletion.failure !== undefined &&
          deleteUnavailable === undefined && <WriteFailure failure={deletion.failure} />
        }
        onConfirm={handleDelete}
        onDismiss={close}
      />
    </>
  );
}
