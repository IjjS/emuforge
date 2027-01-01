import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useLayoutEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import { KMS_OPERATIONS } from '../../api';
import { keyPath } from '../../paths';
import { connectionFailure, readFailureState, useRelatedKeyStates } from '../../queries';
import type { KeyChanges } from '../../reconcile';
import { isPrimary, relatedKeys, takesRegionalChange, type RelatedKey } from '../../replica-api';
import { KeyState } from '../lifecycle/key-state';
import { useRotationRetryFocus } from '../rotation/use-rotation-retry-focus';
import { CHANGE_PRIMARY, ChangePrimaryDialog } from './change-primary-dialog';
import { CREATE_REPLICA, CreateReplicaDialog } from './create-replica-dialog';
import type { KeyPlace } from './regional-change';

const TITLE = 'Related keys';
const OVERFLOW_HINT = 'Scroll sideways to see all columns.';

type RelatedState = ReturnType<typeof useRelatedKeyStates>[number];

/** The state of a related key in its own Region, or why it is not known. */
function RelatedKeyState({
  region,
  state,
  connection,
  retryRegion,
}: {
  region: string;
  state: RelatedState;
  connection: AreaConnection;
  retryRegion: ReturnType<typeof useRotationRetryFocus>['retryRegion'];
}) {
  if (state.key !== undefined && state.key !== null) return <KeyState state={state.key.KeyState} />;
  if (state.failure === undefined && state.key === undefined) {
    return <StatusIndicator type="loading">Reading…</StatusIndicator>;
  }
  const place = `${KMS_OPERATIONS.describeKey} in ${region}`;
  const recovery =
    state.failure === undefined ? undefined : readFailureState(state.failure, connection, `key in ${region}`);
  return (
    <div ref={retryRegion}>
      <StatusIndicator type={recovery?.type ?? 'warning'}>
        {place}: {recovery?.first ?? 'the key was not found'}
      </StatusIndicator>
      {recovery?.detail !== undefined && <Box variant="small">{recovery.detail}</Box>}
      <div>
        <Button variant="inline-link" ariaLabel={`Retry ${place}`} loading={state.reading} onClick={state.retry}>
          Retry
        </Button>
      </div>
    </div>
  );
}

/** The regional keys of a multi-Region key, with what its Enabled primary can change of them. */
export function RelatedKeys({
  connection,
  metadata,
  place,
  changes,
  busy,
}: {
  connection: AreaConnection;
  metadata: KeyMetadata;
  place: KeyPlace;
  changes: KeyChanges;
  /** Another change of the key itself is in flight or not read back yet. */
  busy: boolean;
}) {
  const handleFollow = useFollow();
  const [dialog, setDialog] = useState<'replicate' | 'promote'>();
  const { heading, retryRegion } = useRotationRetryFocus();
  const { home } = place;
  const keys = relatedKeys(metadata);
  const others = keys.filter(({ region }) => region !== home);
  const states = useRelatedKeyStates(
    connection.engineOrigin,
    others,
    connectionFailure(connection, KMS_OPERATIONS.describeKey),
  );
  const primary = isPrimary(metadata);
  const items = primary && others.length === 0 ? [] : keys;
  const hasRows = items.length > 0;
  const section = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const showOverflow = hasRows && overflows;

  useLayoutEffect(() => {
    const table = section.current?.querySelector('table');
    const scrollPane = table?.parentElement;
    if (!hasRows || !table || !scrollPane) return;
    const measure = () => setOverflows(scrollPane.scrollWidth > scrollPane.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(scrollPane);
    return () => observer.disconnect();
  }, [hasRows]);

  if (keys.length === 0) return null;

  const primaryRegion = keys.find(({ role }) => role === 'primary')?.region;
  const stateReason = !primary
    ? `Only the primary key takes this action.${primaryRegion === undefined ? '' : ` Open the key in ${primaryRegion}.`}`
    : takesRegionalChange(metadata)
      ? undefined
      : `The primary key must be Enabled. It is ${metadata.KeyState ?? 'in an unknown state'}.`;
  const blockedReason =
    changes.held ??
    stateReason ??
    (busy ? 'Wait for Studio to confirm the current key state.' : undefined) ??
    (changes.disconnected ? 'Reconnect to the emulator to use this action.' : undefined);

  const action = (label: string, next: 'replicate' | 'promote') => (
    <Button
      disabled={blockedReason !== undefined}
      {...(blockedReason === undefined ? {} : { disabledReason: blockedReason })}
      onClick={() => {
        changes.clearFailure();
        setDialog(next);
      }}
    >
      {label}
    </Button>
  );
  const dialogProps = {
    connection,
    metadata,
    place,
    changes,
    blockedReason,
    onDismiss: () => setDialog(undefined),
  };

  return (
    <>
      <div ref={section}>
        <Table<RelatedKey>
          variant="container"
          ariaLabels={{ tableLabel: showOverflow ? `${TITLE}. ${OVERFLOW_HINT}` : TITLE }}
          trackBy="arn"
          wrapLines
          items={items}
          empty={
            <Box textAlign="center" color="inherit">
              No replicas yet.
            </Box>
          }
          header={
            <Header
              variant="h2"
              description={`Each Region has its own key, with its own state, description, tags and policy.${showOverflow ? ` ${OVERFLOW_HINT}` : ''}`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  {action(CHANGE_PRIMARY, 'promote')}
                  {action(CREATE_REPLICA, 'replicate')}
                </SpaceBetween>
              }
            >
              <span ref={heading} tabIndex={-1}>
                {TITLE}
              </span>
            </Header>
          }
          columnDefinitions={[
            {
              id: 'region',
              header: 'Region',
              isRowHeader: true,
              cell: ({ region, keyId }) =>
                region === home ? (
                  <>
                    <ValueText kind="fixed" value={region} />
                    <Box variant="small" display="block">
                      This key
                    </Box>
                  </>
                ) : (
                  <Link href={keyPath(keyId, region)} onFollow={handleFollow}>
                    <ValueText kind="fixed" value={region} />
                  </Link>
                ),
            },
            { id: 'role', header: 'Role', cell: ({ role }) => (role === 'primary' ? 'Primary' : 'Replica') },
            {
              id: 'status',
              header: 'Status',
              cell: ({ arn, region }) => {
                const state = states[others.findIndex((other) => other.arn === arn)];
                return state === undefined ? (
                  <KeyState state={metadata.KeyState} />
                ) : (
                  <RelatedKeyState region={region} state={state} connection={connection} retryRegion={retryRegion} />
                );
              },
            },
            { id: 'arn', header: 'ARN', minWidth: '24ch', cell: ({ arn }) => <ValueText kind="address" value={arn} /> },
          ]}
        />
      </div>
      {dialog === 'replicate' && <CreateReplicaDialog {...dialogProps} />}
      {dialog === 'promote' && <ChangePrimaryDialog {...dialogProps} />}
    </>
  );
}
