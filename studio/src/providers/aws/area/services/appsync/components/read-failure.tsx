import Box from '@cloudscape-design/components/box';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import { GRAPHQL_APIS_PATH } from '../paths';

export function AppSyncReadFailure({
  failure,
  connection,
  resource,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  resource: string;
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

  let first = state.first;
  let detail = state.detail;
  switch (failure.kind) {
    case 'engine-did-not-answer':
      first = 'The EmuForge engine is not answering. Check the engine connection.';
      detail = `${failure.operation} failed.`;
      break;
    case 'emulator-did-not-answer':
      first = 'The emulator is not answering. Check the emulator connection.';
      detail = `${failure.operation} failed.${failure.message ? ` ${failure.message}` : ''}`;
      break;
    case 'other':
      first = `${failure.operation} failed.`;
      detail = (
        <>
          <Box variant="code">{failure.code}</Box>
          {failure.message && `: ${failure.message}`}
        </>
      );
      break;
  }

  return (
    <div role="alert">
      <ReadFailure state={{ ...state, first, detail }} onRetry={onRetry} />
    </div>
  );
}

export function MissingGraphqlApi({ id }: { id: string }) {
  const follow = useFollow();
  return (
    <SpaceBetween size="xs" alignItems="center">
      <Box nativeAttributes={{ role: 'status' }}>
        GraphQL API <NameText name={id} /> was not found.
      </Box>
      <Link href={GRAPHQL_APIS_PATH} onFollow={follow}>
        Back to GraphQL APIs
      </Link>
    </SpaceBetween>
  );
}
