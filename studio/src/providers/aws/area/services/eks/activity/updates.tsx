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
import {
  useCancelUpdate,
  useUpdate,
  useUpdateClusterVersion,
  useUpdateListing,
  useVisit,
  type EksRead,
} from '../queries';
import { OPERATIONS } from '../requests/client';
import { canCancelRollback } from '../requests/readings';
import type { UpdateRecord } from '../requests/updates';
import { ChangeVersionDialog, type VersionChange } from './change-version';
import { EmptyList, ListPagination, RecordState } from './parts';
import { CancellationFields, UpdateFields } from './update-detail';
import { useRefreshes, useUnavailable } from './use-activity';
import { WriteDialog } from './write-dialog';

type UpdateRead = ReturnType<typeof useUpdate>['value'];

/** An accepted cancellation, and the read shown when it came. That read is out of date until another replaces it. */
interface CancellationAnswer {
  update: UpdateRecord;
  replaces: UpdateRead;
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

  const listing = useUpdateListing(endpoint, name);
  const read = useUpdate(endpoint, name, selected);
  const refresh = () => {
    listing.refresh();
    read.refresh();
  };
  useRefreshes(refreshes, refresh);

  const [changing, setChanging] = useState(false);
  const change = useUpdateClusterVersion(endpoint, name);
  const changeUnavailable = useUnavailable(OPERATIONS.updateClusterVersion, change.failure);

  const [cancelling, setCancelling] = useState<string>();
  const cancel = useCancelUpdate(endpoint, name, cancelling);
  const cancelUnavailable = useUnavailable(OPERATIONS.cancelUpdate, cancel.failure);
  const [answer, setAnswer] = useState<CancellationAnswer>();
  const detail = useRef<HTMLDivElement>(null);
  // The button that opened the dialog goes with the rollback, so focus moves to what the cancellation changed.
  useEffect(() => {
    if (answer !== undefined) detail.current?.focus();
  }, [answer]);

  const answered = answer?.update.id === selected ? answer : undefined;
  const shown: EksRead<NonNullable<UpdateRead>> =
    answered !== undefined && read.value !== undefined && read.value === answered.replaces
      ? { ...read, value: { found: true, value: answered.update } }
      : read;
  const update = shown.value?.found ? shown.value.value : undefined;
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
      setAnswer({ update: cancelled, replaces: read.value });
      onResult([{ type: 'success', content: `Cancellation requested for ${id}.` }]);
    });
  }

  const rows = listing.items ?? [];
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
          columnDefinitions={[
            {
              id: 'id',
              header: 'Update ID',
              isRowHeader: true,
              cell: (id) => <ValueText kind="name" value={id} />,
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
            />
          }
          pagination={<ListPagination listing={listing} of="updates" />}
        />
        {selected === undefined ? (
          rows.length > 0 && <Box color="text-body-secondary">Choose an update to see what it changed.</Box>
        ) : (
          <div ref={detail} tabIndex={-1} role="group" aria-label={`Update ${selected}`}>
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
              <RecordState
                read={shown}
                connection={connection}
                resource="update"
                clusterName={name}
                missing={`Update ${selected} was not found.`}
              >
                {(value) => <UpdateFields update={value} />}
              </RecordState>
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
