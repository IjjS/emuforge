import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ReadFailure, type ReadFailureState } from '../../../components/failure-states';
import { unsupportedControl } from '../db-snapshot-unsupported';

/**
 * A failed read of an RDS screen in the place of its data: the area's `ReadFailure`, and the same with its "Retry"
 * unavailable when the emulator does not implement the read.
 */
export function RdsReadFailure({
  failure,
  state,
  guidance,
  onRetry,
}: {
  failure: RequestFailure;
  /** `failure` in the screen's words. */
  state: ReadFailureState;
  guidance?: string | undefined;
  onRetry: () => void;
}) {
  if (failure.kind !== 'not-implemented') return <ReadFailure state={state} guidance={guidance} onRetry={onRetry} />;
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p" color="inherit">
          {state.detail}
        </Box>
        {guidance !== undefined && (
          <Box variant="p" color="inherit">
            {guidance}
          </Box>
        )}
      </SpaceBetween>
      <Box margin={{ top: 's' }}>
        <Button {...unsupportedControl(failure)}>Retry</Button>
      </Box>
    </Box>
  );
}
