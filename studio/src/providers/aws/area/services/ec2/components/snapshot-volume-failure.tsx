import Box from '@cloudscape-design/components/box';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { ReadFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { Ec2ReadButton } from './ec2-read-action';

interface SnapshotVolumeFailureProps {
  failure: RequestFailure;
  /** `failure` as the page words it. */
  state: ReadFailureState;
  /** A read asked for here is in flight. */
  retrying: boolean;
  onRetry: () => void;
}

/**
 * The volumes could not be read while the connection is down, or the Retry here was answered with 501: said with the
 * field, which stays when its list closes.
 */
export function SnapshotVolumeFailure({ failure, state, retrying, onRetry }: SnapshotVolumeFailureProps) {
  const handleFollow = useFollow();
  return (
    <SpaceBetween size="xxs">
      <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
      <Box variant="small">{state.detail}</Box>
      <SpaceBetween direction="horizontal" size="s">
        <Ec2ReadButton variant="inline-link" formAction="none" loading={retrying} failure={failure} onRead={onRetry}>
          Retry
        </Ec2ReadButton>
        {state.recovery && (
          <Link href="/" onFollow={handleFollow}>
            Connection status
          </Link>
        )}
      </SpaceBetween>
    </SpaceBetween>
  );
}
