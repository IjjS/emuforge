import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { refusalMessage } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { CodeAndMessage, readFailureState } from '../../../components/failure-states';
import { StatusText } from './parts';
import { updateStatusType } from './status';
import type { UpdateRead } from './update-reads';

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
  const { failure, value } = read;
  if (failure !== undefined) {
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
        {failure.kind !== 'not-implemented' && (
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
