import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { AreaModal } from '../../../../components/area-modal';
import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { NameText } from '../../../../components/name-text';
import { usePageFlash } from '../../../../components/page-flash';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import { STREAMS_PATH, STREAMS_TITLE } from '../../entries';
import { same, under } from '../../forms/common/contract';
import { DESTINATION_FORMS, destinationUpdate } from '../../forms/destination/families';
import { WriteForm } from '../../forms/destination/write-form';
import { KeyLossDialog } from '../../forms/endpoints/http-fields';
import { destinationIdFrom, EDIT_DESTINATION_TITLE, streamNameFrom, streamPath } from '../../paths';
import { useStream, useUpdateDestination, type FirehoseRead } from '../../queries';
import { isStaleVersion } from '../../requests/failures';
import type { DestinationKind } from '../../requests/readings';
import type { StreamRead } from '../../requests/streams';
import { destinationUpdateAccepted } from '../detail/outcomes';
import { destinationLabel } from '../list/labels';
import { FirehoseReadFailure } from '../list/read-failure';
import { openDestination, type NotOpened, type OpenedDestination } from './opening';
import { TargetVisit } from './target-visit';

interface Subject {
  connection: AreaConnection;
  name: string;
  destinationId: string;
}

function LoadingStream() {
  return (
    <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
      <StatusIndicator type="loading">Loading delivery stream…</StatusIndicator>
    </Box>
  );
}

function NotOpenedMessage({ reason, name, destinationId }: Omit<Subject, 'connection'> & { reason: NotOpened }) {
  const follow = useFollow();
  const [text, href, link]: [ReactNode, string, ReactNode] =
    reason === 'missing-stream'
      ? [
          <>
            Delivery stream <NameText name={name} /> was not found.
          </>,
          STREAMS_PATH,
          STREAMS_TITLE,
        ]
      : [
          reason === 'missing-destination' ? (
            <>
              Destination <NameText name={destinationId} /> was not found.
            </>
          ) : (
            'The emulator did not return one kind of destination and a version, so this destination cannot be edited.'
          ),
          streamPath(name),
          <NameText key="name" name={name} />,
        ];
  return (
    <SpaceBetween size="xs" alignItems="center">
      <Box nativeAttributes={{ role: 'status' }}>{text}</Box>
      <Link href={href} onFollow={follow}>
        {link}
      </Link>
    </SpaceBetween>
  );
}

/** A read of the current state in place of an open draft. `ended` once it brought nothing to edit. */
interface Reload {
  before: Pick<FirehoseRead<StreamRead>, 'value' | 'failure'>;
  ended?: NotOpened | RequestFailure;
}

function ReloadState({ reload: { ended }, onRetry, ...subject }: Subject & { reload: Reload; onRetry: () => void }) {
  if (ended === undefined) return <LoadingStream />;
  if (typeof ended === 'string') return <NotOpenedMessage {...subject} reason={ended} />;
  return (
    <FirehoseReadFailure failure={ended} connection={subject.connection} item="delivery stream" onRetry={onRetry} />
  );
}

function ReloadDialog({
  visible,
  onCancel,
  onReload,
}: {
  visible: boolean;
  onCancel: () => void;
  onReload: () => void;
}) {
  return (
    <AreaModal
      visible={visible}
      header="Reload the destination?"
      closeAriaLabel="Close"
      onDismiss={onCancel}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button formAction="none" variant="link" onClick={onCancel}>
              Cancel
            </Button>
            <Button formAction="none" variant="primary" onClick={onReload}>
              Reload
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      Reloading replaces your edits.
    </AreaModal>
  );
}

interface DestinationFormProps<Kind extends DestinationKind> extends Subject {
  opened: OpenedDestination<Kind>;
  reload: Reload | undefined;
  onReload: () => void;
  /** A save starts: an ended reload no longer matters. */
  onSend: () => void;
}

function DestinationForm<Kind extends DestinationKind>({
  connection,
  name,
  destinationId,
  opened: { kind, settings, versionId },
  reload,
  onReload,
  onSend,
}: DestinationFormProps<Kind>) {
  const { Fields, ...form } = DESTINATION_FORMS[kind];
  const flash = usePageFlash();
  const write = useUpdateDestination(connection, name);
  const [start] = useState(() => form.draft(settings));
  const [draft, setDraft] = useState(start);
  const [dialog, setDialog] = useState<'key' | 'reload'>();
  const update = destinationUpdate(kind, draft, settings);
  const changed = !same(draft, start);
  const { failure } = write;
  const reloading = reload !== undefined && reload.ended === undefined;

  function send() {
    if (update === undefined) return;
    onSend();
    write.submit({ versionId, destinationId, update }, (_, here) => {
      if (here) flash.handOver(...destinationUpdateAccepted(name));
    });
  }

  return (
    <>
      <WriteForm
        connection={connection}
        action="Save changes"
        pendingText="Requesting the update"
        errors={under('Destination', form.errors(draft, start))}
        changed={changed}
        write={write}
        blocked={
          reloading ? 'The current version is loading.' : update === undefined ? 'No changes to save.' : undefined
        }
        locked={reloading}
        lost="The request may have been accepted. Reload to check before you retry."
        leaveTo={streamPath(name)}
        recovery={
          failure !== undefined &&
          failure.kind !== 'not-implemented' && (
            <SpaceBetween size="s">
              {isStaleVersion(failure) && <Box>The stream has changed. Reload to edit the current version.</Box>}
              <Button
                formAction="none"
                iconName="refresh"
                loading={reloading}
                loadingText="Loading the current version"
                onClick={() => {
                  if (changed) setDialog('reload');
                  else onReload();
                }}
              >
                Reload
              </Button>
              {reload !== undefined && (
                <ReloadState
                  connection={connection}
                  name={name}
                  destinationId={destinationId}
                  reload={reload}
                  onRetry={onReload}
                />
              )}
            </SpaceBetween>
          )
        }
        onSubmit={() => {
          if (form.losesKey?.(draft, start) === true) setDialog('key');
          else send();
        }}
      >
        <Container header={<Header variant="h2">Destination settings</Header>}>
          <Fields path="Destination" start={start} draft={draft} onChange={setDraft} creating={false} />
        </Container>
      </WriteForm>
      <KeyLossDialog
        visible={dialog === 'key'}
        onCancel={() => setDialog(undefined)}
        onConfirm={() => {
          setDialog(undefined);
          send();
        }}
      />
      <ReloadDialog
        visible={dialog === 'reload'}
        onCancel={() => setDialog(undefined)}
        onReload={() => {
          setDialog(undefined);
          onReload();
        }}
      />
    </>
  );
}

function Editing({
  opened,
  revision,
  ...props
}: Omit<DestinationFormProps<DestinationKind>, 'opened'> & {
  opened: OpenedDestination;
  /** Grows with each reload, whose form starts anew. */
  revision: number;
}) {
  const summary = useRef<HTMLDivElement>(null);
  // The button that asked for the reload is gone with the draft it replaced.
  useEffect(() => {
    if (revision > 0) summary.current?.focus();
  }, [revision]);
  return (
    <SpaceBetween size="l">
      <div ref={summary} role="group" aria-label="Destination being edited" tabIndex={-1}>
        <Container>
          <KeyValuePairs
            columns={4}
            minColumnWidth={260}
            items={[
              { label: 'Delivery stream', value: <NameText name={props.name} /> },
              { label: 'Destination', value: destinationLabel(opened.kind) },
              { label: 'Destination ID', value: <CopyValue label="Destination ID" value={props.destinationId} /> },
              { label: 'Version', value: <ValueText kind="fixed" value={opened.versionId} /> },
            ]}
          />
        </Container>
      </div>
      <DestinationForm key={revision} {...props} opened={opened} />
    </SpaceBetween>
  );
}

/** Reads the stream for the form, which keeps what it opened with whatever a later read answers. */
function EditDestination(subject: Subject) {
  const { connection, name, destinationId } = subject;
  const read = useStream(connection, name);
  const { value, failure } = read;
  const [editing, setEditing] = useState<{ opened: OpenedDestination; revision: number }>();
  const [reload, setReload] = useState<Reload>();

  const found = value === undefined ? undefined : openDestination(value, destinationId);
  if (editing === undefined) {
    if (typeof found === 'object') setEditing({ opened: found, revision: 0 });
  } else if (reload !== undefined && reload.ended === undefined) {
    if (found !== undefined && value !== reload.before.value) {
      if (typeof found === 'object') {
        setEditing({ opened: found, revision: editing.revision + 1 });
        setReload(undefined);
      } else setReload({ ...reload, ended: found });
    } else if (failure !== undefined && failure !== reload.before.failure) {
      setReload({ ...reload, ended: failure });
    }
  }

  if (editing !== undefined) {
    return (
      <Editing
        {...subject}
        {...editing}
        reload={reload}
        onReload={() => {
          setReload({ before: { value, failure } });
          read.refresh();
        }}
        onSend={() => setReload(undefined)}
      />
    );
  }
  return (
    <Container>
      {failure !== undefined ? (
        <FirehoseReadFailure failure={failure} connection={connection} item="delivery stream" onRetry={read.refresh} />
      ) : typeof found === 'string' ? (
        <NotOpenedMessage reason={found} name={name} destinationId={destinationId} />
      ) : (
        <LoadingStream />
      )}
    </Container>
  );
}

export function EditDestinationPage({ connection, params }: ScreenPageProps) {
  useShowsResources('delivery streams');
  const name = streamNameFrom(params);
  const destinationId = destinationIdFrom(params);
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Settings you leave unchanged stay as they are.">
        {EDIT_DESTINATION_TITLE}
      </Header>
      <TargetVisit connection={connection} subject={JSON.stringify([name, destinationId])}>
        <EditDestination connection={connection} name={name} destinationId={destinationId} />
      </TargetVisit>
    </SpaceBetween>
  );
}
