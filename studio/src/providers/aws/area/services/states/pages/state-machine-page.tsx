import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DefinitionView } from '../components/definition-view';
import { DeleteStateMachineDialog } from '../components/delete-state-machine-dialog';
import { ExecutionsTable, type ExecutionsTableRef } from '../components/executions-table';
import { MachineDetails } from '../components/machine-details';
import { ManageTagsDialog } from '../components/manage-tags-dialog';
import { editHref, machinePageTitle, startHref, STATE_MACHINES_PATH } from '../format';
import type { StateMachine, TagWriteOperation } from '../machine-api';
import { OPERATIONS } from '../machines-api';
import { useDeleteStateMachine, useMachineTags, useStateMachine, type StatesRead } from '../queries';
import { STATE_MACHINES_TITLE } from './state-machine-list-page';

// A state machine's page, S3 (issue 86, requirement S3; design tasks 1 and 6): its details and its definition from
// `DescribeStateMachine`, its tags, and a Standard machine's executions a page at a time. From here: "Start execution"
// (S5), "Edit" (S4), "Manage tags" and "Delete". While the machine is deleting, the starts, the edit and the tags are
// unavailable, and its tags are not read: the emulator then answers with none. A delete leaves for S1 with its flash
// handed over and reads nothing more here.

/** Why "Start execution" and "Edit" are unavailable while the machine is deleting. */
export const DELETING_REASON = 'The state machine is being deleted.';

/** Why "Delete" is unavailable with no engine connection. */
export const NO_ENGINE_REASON = 'No engine connection';

/** What the tags' place says while the machine is deleting. */
export const TAGS_NOT_SHOWN =
  'Tags are not shown while the state machine is being deleted: the emulator then answers with no tags.';

/** What the executions' place says of an Express machine. */
export const EXPRESS_EXECUTIONS =
  'The emulator lists no executions of an Express state machine. Start one to see its result.';

function MachineTags({
  connection,
  tags,
  deleting,
  manageDisabled,
  onManage,
}: {
  connection: AreaConnection;
  tags: StatesRead<Record<string, string>>;
  deleting: boolean;
  manageDisabled: boolean;
  onManage: () => void;
}) {
  const failure = tags.failure && readFailureState(tags.failure, connection, 'state machine tags');
  let empty;
  if (deleting) {
    empty = (
      <Box textAlign="center" color="inherit">
        {TAGS_NOT_SHOWN}
      </Box>
    );
  } else if (failure !== undefined) {
    empty = <ReadFailure state={failure} onRetry={tags.refresh} />;
  } else {
    empty = (
      <Box textAlign="center" color="inherit">
        No tags
      </Box>
    );
  }
  return (
    <Table
      ariaLabels={{ tableLabel: 'Tags' }}
      header={
        <Header
          variant="h2"
          actions={
            <Button
              disabled={manageDisabled}
              disabledReason={deleting ? DELETING_REASON : undefined}
              onClick={onManage}
            >
              Manage tags
            </Button>
          }
        >
          Tags
        </Header>
      }
      items={deleting ? [] : Object.entries(tags.value ?? {}).map(([key, value]) => ({ key, value }))}
      trackBy="key"
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '28ch',
          cell: ({ key }) => <ValueText kind="name" value={key} />,
        },
        { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="text" value={value} none="-" /> },
      ]}
      wrapLines
      loading={!deleting && tags.loading}
      loadingText="Loading tags"
      empty={empty}
    />
  );
}

/** `/aws/states/state-machines/machine/{arn}`: the machine, read on every opening and "Refresh". */
export function StateMachinePage({ connection, params }: ScreenPageProps) {
  useShowsResources('state machines');
  const arn = params['arn'] ?? '';
  const name = machinePageTitle(arn);
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const { engineOrigin } = connection;
  const removeMachine = useDeleteStateMachine(engineOrigin);
  const executions = useRef<ExecutionsTableRef>(null);
  const deleteRef = useRef<ButtonProps.Ref>(null);

  // The machine as shown when a delete was sent: the reads are held from then on, so nothing answered after it is
  // shown, and after a delete that succeeded nothing more is read here.
  const [held, setHeld] = useState<StateMachine>();
  const [leaving, setLeaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<RequestFailure>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const [tagsOpen, setTagsOpen] = useState<Record<string, string>>();
  const [tagWriteUnavailable, setTagWriteUnavailable] = useState<TagWriteOperation>();

  const holding = held !== undefined || leaving;
  const read = useStateMachine(engineOrigin, arn, !holding);
  const found = read.value?.kind === 'found' ? read.value.machine : undefined;
  const machine = held ?? found;
  const deleting = machine?.status === 'DELETING';
  const express = machine?.type === 'EXPRESS';
  const tags = useMachineTags(engineOrigin, machine?.arn ?? arn, machine !== undefined && !deleting && !holding);

  const failure = !holding && read.failure ? readFailureState(read.failure, connection, 'state machine') : undefined;
  const missing = !holding && read.value?.kind === 'not-found' ? read.value : undefined;
  const [announcement, announce] = useAnnouncer();
  const message = failure?.firstText ?? (missing ? 'State machine not found' : '');
  useEffect(() => {
    announce(message);
  }, [announce, message]);

  const canAct = engineOrigin !== undefined && found !== undefined && !holding;
  const canManageTags = canAct && !deleting && tags.value !== undefined;

  const handleRefresh = () => {
    read.refresh();
    tags.refresh();
    executions.current?.refresh();
  };

  const handleDelete = () => {
    if (found === undefined) return;
    const signal = pageSignal();
    setHeld(found);
    setDeleteFailure(undefined);
    removeMachine(found.arn, found.creationDate, signal).then(
      () => {
        if (signal.aborted) return;
        setLeaving(true);
        flash.handOver(STATE_MACHINES_PATH, [
          {
            type: 'success',
            content: (
              <>
                State machine <NameText name={name} /> deleted.
              </>
            ),
          },
        ]);
      },
      (error: unknown) => {
        if (signal.aborted) return;
        const reason = failureOf(error, OPERATIONS.deleteStateMachine);
        if (reason.kind === 'not-implemented') setDeleteUnavailable(true);
        // The dialog stays open with the refusal; the page reads again from here.
        setHeld(undefined);
        setDeleteFailure(reason);
      },
    );
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            machine !== undefined && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh"
                  disabled={holding || read.fetching}
                  disabledReason="Reading the state machine"
                  onClick={handleRefresh}
                />
                <Button
                  ref={deleteRef}
                  disabled={!canAct && held === undefined}
                  disabledReason={NO_ENGINE_REASON}
                  onClick={() => {
                    setDeleteFailure(undefined);
                    setDeleteOpen(true);
                  }}
                >
                  Delete
                </Button>
                <Button
                  href={editHref(arn)}
                  onFollow={handleFollow}
                  disabled={deleting}
                  disabledReason={DELETING_REASON}
                >
                  Edit
                </Button>
                <Button
                  variant="primary"
                  href={startHref(arn)}
                  onFollow={handleFollow}
                  disabled={deleting}
                  disabledReason={DELETING_REASON}
                >
                  Start execution
                </Button>
              </SpaceBetween>
            )
          }
        >
          <ValueText kind="name" value={name} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {machine === undefined && read.loading && (
          <Container>
            <Box textAlign="center">
              <StatusIndicator type="loading">Loading state machine</StatusIndicator>
            </Box>
          </Container>
        )}
        {failure !== undefined && (
          <Container>
            <ReadFailure state={failure} onRetry={read.refresh} />
          </Container>
        )}
        {missing !== undefined && (
          <Container>
            <Box textAlign="center" color="inherit">
              <SpaceBetween size="xxs">
                <Box variant="strong" color="inherit">
                  State machine not found
                </Box>
                {missing.message !== undefined && (
                  <Box variant="p" color="inherit">
                    <ValueText kind="text" value={missing.message} />
                  </Box>
                )}
                <Link href={STATE_MACHINES_PATH} onFollow={handleFollow}>
                  View {STATE_MACHINES_TITLE.toLowerCase()}
                </Link>
              </SpaceBetween>
            </Box>
          </Container>
        )}
        {machine !== undefined && (
          <>
            <MachineDetails machine={machine} />
            {express ? (
              <Container header={<Header variant="h2">Executions</Header>}>
                <Box textAlign="center" color="inherit">
                  <SpaceBetween size="xs">
                    <Box variant="p" color="inherit">
                      {EXPRESS_EXECUTIONS}
                    </Box>
                    <Link href={startHref(arn)} onFollow={handleFollow}>
                      Start execution
                    </Link>
                  </SpaceBetween>
                </Box>
              </Container>
            ) : (
              <ExecutionsTable ref={executions} connection={connection} arn={machine.arn} enabled={!holding} />
            )}
            <MachineTags
              connection={connection}
              tags={tags}
              deleting={deleting}
              manageDisabled={!canManageTags}
              onManage={() => {
                if (canManageTags) setTagsOpen(tags.value);
              }}
            />
            {machine.definition !== undefined && <DefinitionView definition={machine.definition} />}
          </>
        )}
        {machine !== undefined && (
          <DeleteStateMachineDialog
            visible={deleteOpen}
            name={name}
            pending={held !== undefined}
            unavailable={deleteUnavailable}
            failure={deleteFailure}
            engineOrigin={engineOrigin}
            onConfirm={handleDelete}
            onDismiss={() => {
              setDeleteFailure(undefined);
              setDeleteOpen(false);
              deleteRef.current?.focus();
            }}
          />
        )}
        {engineOrigin !== undefined && machine !== undefined && tagsOpen !== undefined && (
          <ManageTagsDialog
            endpoint={engineOrigin}
            arn={machine.arn}
            initialTags={tagsOpen}
            unavailable={tagWriteUnavailable}
            onUnavailable={setTagWriteUnavailable}
            onDismiss={() => {
              setTagsOpen(undefined);
            }}
            onSaved={() => {
              setTagsOpen(undefined);
              flash.show([
                {
                  type: 'success',
                  content: (
                    <>
                      Tags of <NameText name={name} /> saved.
                    </>
                  ),
                },
              ]);
            }}
          />
        )}
        {announcement}
      </SpaceBetween>
    </ContentLayout>
  );
}
