import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ReadFailure, type ReadFailureState } from '../../../components/failure-states';
import { unavailableRead, unavailableReason } from './ec2-read-unavailable';

interface Ec2ReadButtonProps extends Omit<ButtonProps, 'disabled' | 'disabledReason' | 'onClick'> {
  /** Why the read this button repeats failed last. */
  failure: RequestFailure | undefined;
  onRead: () => void;
}

/** A button that reads again ("Refresh", "Retry"), disabled with its reason once the emulator lacks the operation. */
export function Ec2ReadButton({ failure, onRead, ...props }: Ec2ReadButtonProps) {
  const unavailable = unavailableRead(failure);
  return (
    <Button
      {...props}
      {...(unavailable !== undefined && { disabled: true, disabledReason: unavailableReason(unavailable) })}
      onClick={onRead}
    />
  );
}

interface Ec2ReadFailureProps {
  failure: RequestFailure;
  /** `failure` as the page words it. */
  state: ReadFailureState;
  onRetry: () => void;
}

/** The area's `ReadFailure` in the place of a list, its Retry unavailable after a 501. */
export function Ec2ReadFailure({ failure, state, onRetry }: Ec2ReadFailureProps) {
  if (unavailableRead(failure) === undefined) return <ReadFailure state={state} onRetry={onRetry} />;
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p" color="inherit">
          {state.detail}
        </Box>
      </SpaceBetween>
      <Box margin={{ top: 's' }}>
        <Ec2ReadButton failure={failure} onRead={onRetry}>
          Retry
        </Ec2ReadButton>
      </Box>
    </Box>
  );
}
