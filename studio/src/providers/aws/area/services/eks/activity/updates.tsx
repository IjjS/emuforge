import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import type { ActivitySectionProps } from '../contracts';
import { EKS_KEYS, useCancelUpdate, useUpdateClusterVersion, useUpdateListing, useVisit } from '../queries';
import { LIST_PAGE_SIZE, OPERATIONS } from '../requests/client';
import { canCancelRollback } from '../requests/readings';
import type { UpdateRecord } from '../requests/updates';
import { ChangeVersionDialog, type VersionChange } from './change-version';
import { DateText, EmptyList, ListPagination, ListPreferences, NONE, RecordState } from './parts';
import { CancellationFields, UpdateFields } from './update-detail';
import { useUpdateReads, type UpdateRead } from './update-reads';
import { StoppedUpdate, UpdateRowStatus } from './update-row';
import {
  REVEAL_MARGIN,
  useHeldAnswers,
  useKeptUnavailable,
  useRefreshes,
  useReveal,
  useRowActivation,
  useUnavailable,
} from './use-activity';
import { WriteDialog } from './write-dialog';

/** An accepted cancellation, shown in place of the answers from before it. */
interface CancellationAnswer {
  update: UpdateRecord;
  replaces: ReadonlySet<unknown>;
}

/** The changes of the cluster itself: its version, the updates EKS keeps, and the cancellation of a rollback. */
export function Updates({
  connection,
  cluster,
  refreshes,
  onRefreshCluster,
  onResult,
  submittedUpdateId,
}: ActivitySectionProps) {
  const endpoint = connection.engineOrigin;
  const { name } = cluster;
  const beginVisit = useVisit(name);

  const [selected, setSelected] = useState(submittedUpdateId);
  const [submitted, setSubmitted] = useState(submittedUpdateId);
  if (submitted !== submittedUpdateId) {
    setSubmitted(submittedUpdateId);
    if (submittedUpdateId !== undefined) setSelected(submittedUpdateId);
  }

  const [pageSize, setPageSize] = useState(LIST_PAGE_SIZE);
  const list = useKeptUnavailable();
  const listing = list.kept(useUpdateListing(list.unavailable ? undefined : endpoint, name, pageSize));
  const rows = listing.items ?? [];
  const reads = useUpdateReads(endpoint, name, selected === undefined ? rows : [...rows, selected]);
  const refresh = () => {
    // The rows go until the list answers, and then each is read again. The selected update stays, so it is read here.
    listing.refresh();
    if (selected !== undefined) reads.get(selected)?.refresh();
  };
  useRefreshes(refreshes, refresh);

  const table = useRef<HTMLDivElement>(null);
  function handleRetryList() {
    // Retry goes while the list is read, so focus moves to the list around it.
    table.current?.focus({ preventScroll: true });
    listing.refresh();
    // What kept the list from answering can have failed the selected update too. An answer it has is not read anew.
    const chosen = selected === undefined ? undefined : reads.get(selected);
    if (chosen?.failure === undefined || chosen.stopped !== undefined) return;
    if (chosen.failure.kind !== 'not-implemented') chosen.refresh();
  }

  const [changing, setChanging] = useState(false);
  const change = useUpdateClusterVersion(endpoint, name);
  const changeUnavailable = useUnavailable(OPERATIONS.updateClusterVersion, change.failure);

  const [cancelling, setCancelling] = useState<string>();
  const cancel = useCancelUpdate(endpoint, name, cancelling);
  const cancelUnavailable = useUnavailable(OPERATIONS.cancelUpdate, cancel.failure);
  const heldAnswers = useHeldAnswers();
  const [answer, setAnswer] = useState<CancellationAnswer>();

  function shownRead(id: string): UpdateRead | undefined {
    const read = reads.get(id);
    return answer?.update.id === id && read?.value !== undefined && answer.replaces.has(read.value)
      ? { ...read, value: { found: true, value: answer.update } }
      : read;
  }
  function shownUpdate(id: string): UpdateRecord | undefined {
    const value = shownRead(id)?.value;
    return value?.found ? value.value : undefined;
  }
  const answered = answer?.update.id === selected ? answer : undefined;
  const shown = selected === undefined ? undefined : shownRead(selected);
  const update = selected === undefined ? undefined : shownUpdate(selected);
  const { target: detail, reveal } = useReveal(shown !== undefined && !shown.loading);
  const activation = useRowActivation(reveal);
  // The button that opened the dialog goes with the rollback, so focus moves to what the cancellation changed.
  useEffect(() => {
    if (answer !== undefined) detail.current?.focus();
  }, [answer, detail]);
  const cancellation = update?.cancellation ?? answered?.update.cancellation;
  const cancellable = update !== undefined && canCancelRollback(cluster, update);
  const settled = update !== undefined && update.id === cancelling && !cancellable;

  function handleChange(input: VersionChange) {
    const isCurrent = beginVisit();
    change.submit(input, ({ id }) => {
      if (!isCurrent()) return;
      setChanging(false);
      setSelected(id);
      onResult([
        {
          type: 'success',
          content: (
            <>
              Update {id} requested for <NameText name={name} />.
            </>
          ),
        },
      ]);
    });
  }

  function handleCancel(id: string) {
    const isCurrent = beginVisit();
    cancel.submit(id, (cancelled) => {
      if (!isCurrent()) return;
      setCancelling(undefined);
      setAnswer({ update: cancelled, replaces: heldAnswers(EKS_KEYS.update(name, id)) });
      onResult([{ type: 'success', content: `Cancellation requested for ${id}.` }]);
    });
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                onClick={() => {
                  refresh();
                  onRefreshCluster();
                }}
              >
                Refresh updates
              </Button>
              <Button
                disabled={changeUnavailable !== undefined}
                disabledReason={changeUnavailable}
                onClick={() => {
                  change.clear();
                  setChanging(true);
                }}
              >
                Change version
              </Button>
            </SpaceBetween>
          }
        >
          Updates
        </Header>
      }
    >
      <SpaceBetween size="l">
        <div {...activation} ref={table} tabIndex={-1} role="group" aria-label="List of updates">
          <Table
            variant="borderless"
            ariaLabels={{
              tableLabel: 'Updates',
              selectionGroupLabel: 'Choose an update',
              itemSelectionLabel: (_selection, id) => `Update ${id}`,
            }}
            items={rows}
            trackBy={(id) => id}
            selectionType="single"
            selectedItems={rows.filter((id) => id === selected)}
            onSelectionChange={({ detail: { selectedItems } }) => setSelected(selectedItems[0])}
            // The widths keep the ID and the status in view at 390, and the words of a failed read whole.
            columnDefinitions={[
              {
                id: 'id',
                header: 'Update ID',
                isRowHeader: true,
                minWidth: 130,
                cell: (id) => <ValueText kind="name" value={id} />,
              },
              {
                id: 'status',
                header: 'Status',
                minWidth: 150,
                cell: (id) => {
                  const listed = shownRead(id);
                  return listed && <UpdateRowStatus id={id} read={listed} connection={connection} />;
                },
              },
              {
                id: 'type',
                header: 'Type',
                cell: (id) => {
                  const listed = shownUpdate(id);
                  return listed && <ValueText kind="fixed" value={listed.type} none={NONE} />;
                },
              },
              {
                id: 'created',
                header: 'Created',
                minWidth: 180,
                cell: (id) => {
                  const listed = shownUpdate(id);
                  return listed && <DateText date={listed.createdAt} />;
                },
              },
            ]}
            wrapLines
            loading={listing.loading}
            loadingText="Loading updates"
            empty={
              <EmptyList
                listing={listing}
                connection={connection}
                things="updates"
                resource="update list"
                none="No cluster updates"
                onRetry={handleRetryList}
              />
            }
            pagination={<ListPagination listing={listing} of="updates" />}
            preferences={
              <ListPreferences
                title="Update list preferences"
                things="updates"
                pageSize={pageSize}
                disabled={list.unavailable !== undefined}
                onChange={setPageSize}
              />
            }
          />
        </div>
        {selected === undefined ? (
          rows.length > 0 && <Box color="text-body-secondary">Choose an update to see what it changed.</Box>
        ) : (
          <div ref={detail} tabIndex={-1} style={REVEAL_MARGIN} role="group" aria-label={`Update ${selected}`}>
            <SpaceBetween size="m">
              <Header
                variant="h3"
                actions={
                  cancellable && (
                    <Button
                      disabled={cancelUnavailable !== undefined}
                      disabledReason={cancelUnavailable}
                      onClick={() => {
                        cancel.clear();
                        setCancelling(selected);
                      }}
                    >
                      Cancel rollback
                    </Button>
                  )
                }
              >
                Selected update
              </Header>
              {shown?.failure !== undefined && shown.stopped !== undefined && (
                <StoppedUpdate failure={shown.failure} operation={shown.stopped} connection={connection} />
              )}
              {shown !== undefined && shown.stopped === undefined && (
                <RecordState
                  read={shown}
                  connection={connection}
                  resource="update"
                  clusterName={name}
                  missing={`Update ${selected} was not found.`}
                >
                  {(value) => <UpdateFields update={value} />}
                </RecordState>
              )}
              {cancellation !== undefined && <CancellationFields cancellation={cancellation} />}
            </SpaceBetween>
          </div>
        )}
      </SpaceBetween>
      {changing && (
        <ChangeVersionDialog
          connection={connection}
          cluster={cluster}
          write={change}
          unavailable={changeUnavailable}
          onSubmit={handleChange}
          onDismiss={() => setChanging(false)}
        />
      )}
      {cancelling !== undefined && (
        <WriteDialog
          header="Cancel rollback"
          action="Cancel rollback"
          pendingText="Requesting the cancellation"
          failedTitle="Could not cancel the rollback."
          pending={cancel.pending}
          failure={cancel.failure}
          blocked={
            cancelUnavailable ?? (settled ? 'This rollback is no longer in progress with Auto Mode on.' : undefined)
          }
          dismissText="Close"
          onSubmit={() => handleCancel(cancelling)}
          onDismiss={() => setCancelling(undefined)}
        >
          <div>
            Request cancellation of rollback {cancelling} for <NameText name={name} /> in your local emulator?
          </div>
        </WriteDialog>
      )}
    </Container>
  );
}
