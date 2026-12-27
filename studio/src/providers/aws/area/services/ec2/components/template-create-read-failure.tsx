import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';

interface TemplateReadFailureProps {
  failure: RequestFailure;
  connection: AreaConnection;
  /** What could not be read, as the state names it. */
  thing: string;
  onRetry: () => void;
}

/** A failed read a field depends on, shown with the field. An operation the emulator lacks has nothing to retry. */
export function TemplateReadFailure({ failure, connection, thing, onRetry }: TemplateReadFailureProps) {
  const state = readFailureState(failure, connection, thing);
  return (
    <SpaceBetween size="xxs">
      <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
      {state.detail !== undefined && <Box variant="small">{state.detail}</Box>}
      {failure.kind !== 'not-implemented' && (
        <Button variant="inline-link" formAction="none" onClick={onRetry}>
          Retry
        </Button>
      )}
    </SpaceBetween>
  );
}
