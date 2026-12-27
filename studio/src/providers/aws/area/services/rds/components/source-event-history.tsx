import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useImperativeHandle, useState, type ReactNode, type Ref } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState, useAnnouncer, type ReadFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import { NONE } from '../format';
import { DESCRIBE_EVENTS, type EventSource, type SourceEvent } from '../source-event-api';
import { useSourceEvents } from '../source-event-queries';

// "Events" of one DB instance or DB cluster (issue 585): its whole history as the emulator returns it, or none of it
// with the reason. Its reads and failures are the section's own and touch nothing else on the page.

const LOAD_FAILED = 'Could not load events.';

// Date and Message fit the table's box together at 390 wide, each wrapping at its spaces; Categories follows them.
const columns: TableProps.ColumnDefinition<SourceEvent>[] = [
  {
    id: 'date',
    header: 'Date',
    minWidth: '16ch',
    cell: ({ date }) => <ValueText kind="fixed" value={creationDateText(date)} />,
  },
  {
    id: 'message',
    header: 'Message',
    isRowHeader: true,
    minWidth: '22ch',
    cell: ({ message }) => <ValueText kind="text" value={message} none={NONE} />,
  },
  {
    id: 'categories',
    header: 'Categories',
    minWidth: '20ch',
    cell: ({ categories }) => <ValueText kind="fixed" value={categories.join(', ')} none={NONE} />,
  },
];

export interface SourceEventsRef {
  /** Reads the events again, as the page's own "Refresh" does. */
  refresh: () => void;
}

interface SourceEventsProps {
  source: EventSource;
  connection: AreaConnection;
  ref?: Ref<SourceEventsRef> | undefined;
}

function eventsFailure(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'events');
  return failure.kind === 'other' && !state.recovery ? { ...state, first: LOAD_FAILED, firstText: LOAD_FAILED } : state;
}

/** The emulator lacks the operation, so nothing is offered that would ask for it again. */
function Unsupported({ state }: { state: ReadFailureState }) {
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p" color="inherit">
          {state.detail}
        </Box>
      </SpaceBetween>
    </Box>
  );
}

function EventsSection({ source, connection, ref }: SourceEventsProps) {
  const { value: events, failure, loading, refresh } = useSourceEvents(connection.engineOrigin, source);
  const [announcement, announce] = useAnnouncer();
  useImperativeHandle(ref, () => ({ refresh }), [refresh]);

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureState = failure === undefined ? undefined : eventsFailure(failure, connection);
  const failureLine = failureState?.firstText;
  const [seenFailure, setSeenFailure] = useState<string>();
  if (seenFailure !== failureLine) {
    setSeenFailure(failureLine);
    if (failureLine !== undefined) announce(failureLine);
  }
  const connectionKind = connection.result?.kind;
  const [seenConnection, setSeenConnection] = useState(connectionKind);
  if (seenConnection !== connectionKind) {
    setSeenConnection(connectionKind);
    if (connectionKind === 'connected' && (seenConnection !== undefined || failure !== undefined)) refresh();
  }

  const unsupported = failure?.kind === 'not-implemented';
  let empty: ReactNode;
  if (failureState === undefined) {
    empty = (
      <Box textAlign="center" variant="strong" color="inherit">
        No events returned for this identifier.
      </Box>
    );
  } else if (unsupported) {
    empty = <Unsupported state={failureState} />;
  } else {
    empty = <ReadFailure state={failureState} onRetry={refresh} />;
  }

  return (
    <>
      {/* No `trackBy`: the API gives an event no identity, and two alike are two events. */}
      <Table<SourceEvent>
        variant="container"
        items={events ?? []}
        ariaLabels={{ tableLabel: 'Events' }}
        columnDefinitions={columns}
        wrapLines
        loading={loading}
        loadingText="Loading events"
        empty={empty}
        header={
          <Header
            variant="h2"
            counter={events === undefined ? undefined : `(${String(events.length)})`}
            description="Events for this identifier, newest first."
            actions={
              <Button
                iconName="refresh"
                ariaLabel="Refresh events"
                loading={loading}
                disabled={unsupported}
                {...(unsupported ? { disabledReason: `The emulator does not implement ${DESCRIBE_EVENTS}.` } : {})}
                onClick={() => {
                  if (!unsupported) refresh();
                }}
              />
            }
          >
            Events
          </Header>
        }
      />
      {announcement}
    </>
  );
}

/** The events of `source`, mounted afresh for each one, so no read of one reaches another. */
export function SourceEvents(props: SourceEventsProps) {
  return <EventsSection key={JSON.stringify([props.source.type, props.source.id])} {...props} />;
}
