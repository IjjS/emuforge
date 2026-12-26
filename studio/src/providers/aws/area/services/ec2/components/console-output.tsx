import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { reportedNotImplementedMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState, useAnnouncer, type ReadFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import type { ConsoleLog, ConsoleOutput } from '../console-api';
import { useConsoleOutput } from '../console-queries';

const NOT_LOADED = 'Could not load console output.';

/** The area's state of a failed read, in this section's words when the emulator refused it for a reason of its own. */
function failureState(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'console output');
  return failure.kind === 'other' && !state.recovery ? { ...state, first: NOT_LOADED, firstText: NOT_LOADED } : state;
}

function Failure({
  failure,
  connection,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  onRetry: () => void;
}) {
  const state = failureState(failure, connection);
  if (failure.kind !== 'not-implemented') {
    return <ReadFailure state={state} onRetry={onRetry} actionLabel="Retry console output" />;
  }
  // Reading it again gives the same answer, so nothing is offered but the state.
  const message = reportedNotImplementedMessage(failure);
  return (
    <SpaceBetween size="xxs">
      <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
      <Box variant="p">{state.detail}</Box>
      {message !== undefined && <ValueText kind="text" value={message} />}
    </SpaceBetween>
  );
}

function Log({ log }: { log: ConsoleLog }) {
  switch (log.kind) {
    case 'text':
      return (
        <Box
          variant="pre"
          data-testid="console-output"
          nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}
        >
          {log.text}
        </Box>
      );
    case 'none':
      return <Box>No console output was returned.</Box>;
    case 'undecodable':
      return <StatusIndicator type="error">Could not decode the console output.</StatusIndicator>;
  }
}

function Output({ output }: { output: ConsoleOutput }) {
  return (
    <SpaceBetween size="s">
      {output.timestamp !== undefined && (
        <Box variant="small">
          Last updated <ValueText kind="fixed" value={creationDateText(output.timestamp)} />
        </Box>
      )}
      <Log log={output.log} />
    </SpaceBetween>
  );
}

/**
 * "Console output" of an instance (issue 563): the log as plain text, read by itself, so its failure and its refresh
 * leave the rest of the page as it is. The log shown stays while it is read again.
 */
export function InstanceConsoleOutput({ id, connection }: { id: string; connection: AreaConnection }) {
  const { value, failure, reading, refresh } = useConsoleOutput(connection.engineOrigin, id);
  const [announcement, announce] = useAnnouncer();
  const unavailable = failure?.kind === 'not-implemented';

  const handleRefresh = () => {
    void refresh().then((ended) => {
      if (ended !== undefined) {
        announce(
          ended.kind === 'refreshed' ? 'Console output refreshed.' : failureState(ended.failure, connection).firstText,
        );
      }
    });
  };

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <Button
              iconName="refresh"
              loading={reading}
              loadingText="Loading console output"
              disabled={unavailable}
              disabledReason={unavailable ? `The emulator does not implement ${failure.operation}.` : undefined}
              onClick={handleRefresh}
            >
              Refresh console output
            </Button>
          }
        >
          Console output
        </Header>
      }
    >
      {failure !== undefined ? (
        <Failure failure={failure} connection={connection} onRetry={handleRefresh} />
      ) : value === undefined ? (
        <StatusIndicator type="loading">Loading console output…</StatusIndicator>
      ) : (
        <Output output={value} />
      )}
      {announcement}
    </Container>
  );
}
