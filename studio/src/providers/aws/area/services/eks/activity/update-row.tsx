import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { CodeAndMessage, readFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { StatusText } from './parts';
import { updateStatusType } from './status';
import type { UpdateRead } from './update-reads';

/** Why an update could not be read, in the words of its row. */
function Reason({ failure, connection }: { failure: RequestFailure; connection: AreaConnection }) {
  const state = readFailureState(failure, connection, 'update');
  return (
    <>
      <StatusIndicator type={state.type}>
        {failure.kind === 'other' ? `${failure.operation} failed.` : state.first}
      </StatusIndicator>
      <Box variant="small" display="block">
        {failure.kind === 'other' ? (
          <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
        ) : (
          state.detail
        )}
      </Box>
    </>
  );
}

/** What stands in place of Retry once a 501 to another update stopped the operation. */
const noRetry = (operation: string) =>
  `The emulator answered 501 Not Implemented for ${operation}, so Studio cannot read this update again.`;

/**
 * The failure of the selected update that cannot be read again. It says what `EksReadFailure` says, with the way to
 * the connection while that is down, and in place of Retry why there is none.
 */
export function StoppedUpdate({
  failure,
  operation,
  connection,
}: {
  failure: RequestFailure;
  operation: string;
  connection: AreaConnection;
}) {
  const follow = useFollow();
  const state = readFailureState(failure, connection, 'update');
  let { first, detail } = state;
  // The read's own failure, and not what the connection has come to since.
  switch (failure.kind) {
    case 'engine-did-not-answer':
      first = 'The engine is not answering. Start the engine and retry.';
      detail = `${failure.operation} failed.`;
      break;
    case 'emulator-did-not-answer':
      first = 'The emulator is not answering. Check the emulator and retry.';
      detail = `${failure.operation} failed.${failure.message ? ` ${failure.message}` : ''}`;
      break;
    case 'other':
      first = `${failure.operation} failed.`;
      detail = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
      break;
  }
  return (
    <Box textAlign="center" nativeAttributes={{ role: 'alert' }}>
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{first}</StatusIndicator>
        <Box variant="p">{detail}</Box>
        <Box variant="p">{noRetry(operation)}</Box>
        {state.recovery && (
          <Link href="/" onFollow={follow}>
            Connection status
          </Link>
        )}
      </SpaceBetween>
    </Box>
  );
}

/**
 * The status of a listed update, or in its place that it is still read, is missing or could not be read. A failure
 * here is no alert, since each row of a page can have one. The selected update shows its own as one.
 */
export function UpdateRowStatus({
  id,
  read,
  connection,
}: {
  id: string;
  read: UpdateRead;
  connection: AreaConnection;
}) {
  const { failure, stopped, value } = read;
  if (failure !== undefined) {
    return (
      <>
        <Reason failure={failure} connection={connection} />
        {stopped !== undefined && (
          <Box variant="small" display="block">
            {noRetry(stopped)}
          </Box>
        )}
        {stopped === undefined && failure.kind !== 'not-implemented' && (
          <Button variant="inline-link" ariaLabel={`Retry update ${id}`} onClick={read.refresh}>
            Retry
          </Button>
        )}
      </>
    );
  }
  if (value === undefined) return <StatusIndicator type="loading">Loading update</StatusIndicator>;
  if (!value.found) return <StatusIndicator type="warning">Not found</StatusIndicator>;
  return <StatusText status={value.value.status} typeOf={updateStatusType} />;
}
