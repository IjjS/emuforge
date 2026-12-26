import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { ReadFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';

interface SnapshotVolumeFailureProps {
  state: ReadFailureState;
  /** A read asked for here is in flight. */
  retrying: boolean;
  onRetry: () => void;
}

/** The volumes could not be read while the connection is down: said with the field, which stays when its list closes. */
export function SnapshotVolumeFailure({ state, retrying, onRetry }: SnapshotVolumeFailureProps) {
  const handleFollow = useFollow();
  return (
    <SpaceBetween size="xxs">
      <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
      <Box variant="small">{state.detail}</Box>
      <SpaceBetween direction="horizontal" size="s">
        <Button variant="inline-link" formAction="none" loading={retrying} onClick={onRetry}>
          Retry
        </Button>
        <Link href="/" onFollow={handleFollow}>
          Connection status
        </Link>
      </SpaceBetween>
    </SpaceBetween>
  );
}
