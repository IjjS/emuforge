import Box from '@cloudscape-design/components/box';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';

export function IdentityReadFailure({
  failure,
  connection,
  resource,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  resource: 'email identity' | 'email identities';
  onRetry: () => void;
}) {
  const state = readFailureState(failure, connection, resource);
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="xs">
        <Box variant="strong">Could not load {resource}</Box>
        {failure.kind === 'not-implemented' ? (
          <div role="status">
            <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
            <Box variant="p" color="inherit">
              {state.detail}
            </Box>
          </div>
        ) : (
          <div role="alert">
            <ReadFailure state={state} onRetry={onRetry} />
          </div>
        )}
      </SpaceBetween>
    </Box>
  );
}
