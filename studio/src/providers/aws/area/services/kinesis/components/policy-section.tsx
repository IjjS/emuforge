import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { POLICY_OPERATIONS } from '../policy-api';
import type { useStreamPolicy } from '../queries';
import { StreamReadFailure } from './stream-details';

export type PolicyAction = 'Add policy' | 'Edit policy' | 'Delete policy';
type PolicyWriteOperation = typeof POLICY_OPERATIONS.put | typeof POLICY_OPERATIONS.delete;
export type PolicyFailures = Partial<Record<PolicyWriteOperation, RequestFailure>>;

export function PolicySection({
  connection,
  policy,
  unavailableReason,
  failures,
  onOpen,
}: {
  connection: AreaConnection;
  policy: ReturnType<typeof useStreamPolicy>;
  unavailableReason: string | undefined;
  failures: PolicyFailures;
  onOpen: (action: PolicyAction) => void;
}) {
  function action(label: PolicyAction, operation: PolicyWriteOperation) {
    const failure = failures[operation] ?? (policy.failure?.kind === 'not-implemented' ? policy.failure : undefined);
    const reason =
      failure === undefined ? unavailableReason : `${failure.operation} is not implemented by the emulator.`;
    return (
      <Button disabled={reason !== undefined} disabledReason={reason} onClick={() => onOpen(label)}>
        {label}
      </Button>
    );
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            policy.value?.kind === 'none' ? (
              action('Add policy', POLICY_OPERATIONS.put)
            ) : (
              <SpaceBetween size="xs" direction="horizontal">
                {action('Edit policy', POLICY_OPERATIONS.put)}
                {action('Delete policy', POLICY_OPERATIONS.delete)}
              </SpaceBetween>
            )
          }
        >
          Resource policy
        </Header>
      }
    >
      <SpaceBetween size="xs">
        {policy.loading ? (
          <StatusIndicator type="loading">Loading resource policy</StatusIndicator>
        ) : policy.failure !== undefined ? (
          <StreamReadFailure
            resource="resource policy"
            connection={connection}
            failure={policy.failure}
            onRetry={policy.refresh}
          />
        ) : policy.value?.kind === 'set' ? (
          <Box variant="pre" nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}>
            {policy.value.text}
          </Box>
        ) : (
          <Box>{policy.value?.kind === 'none' ? 'No resource policy' : 'Resource policy is unavailable.'}</Box>
        )}
        {unavailableReason === 'Available once the stream is active.' && <Box>{unavailableReason}</Box>}
      </SpaceBetween>
    </Container>
  );
}
