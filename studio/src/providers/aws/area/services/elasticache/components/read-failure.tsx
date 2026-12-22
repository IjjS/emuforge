import Box from '@cloudscape-design/components/box';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';

export function ClusterReadFailure({
  failure,
  connection,
  resource,
  title,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  resource: string;
  title: ReactNode;
  onRetry: () => void;
}) {
  const state = readFailureState(failure, connection, resource);
  if (failure.kind === 'not-implemented') {
    return (
      <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p">{state.detail}</Box>
      </Box>
    );
  }
  return (
    <div role="alert">
      <ReadFailure
        state={failure.kind === 'other' && !state.recovery ? { ...state, first: title } : state}
        onRetry={onRetry}
      />
    </div>
  );
}

export function ClusterReadEmpty({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <SpaceBetween size="xs" alignItems="center">
      <strong>{title}</strong>
      {children}
    </SpaceBetween>
  );
}
