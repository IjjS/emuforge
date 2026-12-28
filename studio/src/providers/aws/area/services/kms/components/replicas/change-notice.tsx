import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { readFailureState } from '../../queries';
import type { OutstandingChange, UnverifiedRead } from '../../reconcile';

const PENDING = 'The change is still pending. Refresh to check its status.';
const UNVERIFIED = 'Could not verify the change. Retry the read before submitting again.';

/** Why one read says nothing of the change, with its operation and Region. */
function UnverifiedReason({ read, connection }: { read: UnverifiedRead; connection: AreaConnection }) {
  const place = `${read.operation} in ${read.region}`;
  if (read.failure === undefined) return <div>{place}: the key was not found.</div>;
  const state = readFailureState(read.failure, connection, `key in ${read.region}`);
  return (
    <div>
      {place}: {state.first}. {state.detail}
    </div>
  );
}

/**
 * An accepted change that is not confirmed, with a way to read it again. It belongs above the key's panels, so it
 * stays when the key it was asked of is missing.
 */
export function ChangeNotice({
  change,
  connection,
  onResume,
}: {
  change: OutstandingChange;
  connection: AreaConnection;
  onResume: () => void;
}) {
  const notice = useRef<HTMLDivElement>(null);
  const reading = change.phase === 'reading';
  useEffect(() => {
    // The dialog that asked gives focus back to its opener first, which can be far below.
    const frame = requestAnimationFrame(() => notice.current?.scrollIntoView?.({ block: 'center', inline: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, []);

  const showsAction = !reading || change.resumed;
  return (
    <div ref={notice} role="group" aria-label="Requested change">
      <Alert
        type={change.phase === 'unverified' ? 'warning' : 'info'}
        header={change.requested}
        action={
          showsAction && (
            <Button loading={reading} loadingText="Reading the change again" onClick={onResume}>
              {change.phase === 'pending' ? 'Refresh' : 'Retry'}
            </Button>
          )
        }
      >
        <SpaceBetween size="xxs">
          {reading && <StatusIndicator type="in-progress">Confirming the change…</StatusIndicator>}
          {change.phase === 'pending' && <div>{PENDING}</div>}
          {change.phase === 'unverified' && <div>{UNVERIFIED}</div>}
          {change.observed !== undefined && <div>{change.observed}</div>}
          {change.reads.map((read) => (
            <UnverifiedReason key={`${read.operation} ${read.region}`} read={read} connection={connection} />
          ))}
        </SpaceBetween>
      </Alert>
    </div>
  );
}

/** What is said of an outstanding change: that it was accepted, then how its reads ended. */
// eslint-disable-next-line react-refresh/only-export-components -- the notice and what is said of it are one text
export function changeAnnouncement(change: OutstandingChange | undefined): string {
  if (change === undefined) return '';
  if (change.phase === 'pending') return `${change.requested} ${PENDING}`;
  return change.phase === 'unverified' ? `${change.requested} ${UNVERIFIED}` : change.requested;
}
