import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, type ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { USER_POOLS_PATH } from '../paths';
import type { UserPool } from '../pool-api';
import { usePool } from '../use-pool';

// The pool gate (issue 134, design "The pool above"): every screen below a pool wraps its content in it. It reads the
// pool and draws, in the page's place, the states that are not the page: "Loading user pool", "User pool not found"
// and the read's failure states with "Retry". Once the pool is read the page's content is drawn, given the pool.

/** What the gate gives its content. */
export interface PoolContext {
  pool: UserPool;
  /** Reads the pool again. */
  refresh: () => void;
  /** A read of the pool is out. */
  refreshing: boolean;
}

interface PoolGateProps {
  connection: AreaConnection;
  /** The pool's id, as the address gave it. */
  poolId: string;
  /** The page's `h1` while its content is not drawn; the pool's id when not given. */
  heading?: ReactNode;
  children: (context: PoolContext) => ReactNode;
}

export function PoolGate({ connection, poolId, heading, children }: PoolGateProps) {
  const follow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const reading = usePool(connection.engineOrigin, poolId);
  const { read, failure } = reading;
  const state = failure && readFailureState(failure, connection, 'user pool');
  const missing = read?.kind === 'not-found';
  const message = state?.firstText ?? (missing ? 'User pool not found' : '');

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  if (read?.kind === 'found' && failure === undefined) {
    return (
      <>
        {children({ pool: read.pool, refresh: reading.refresh, refreshing: reading.fetching })}
        {announcement}
      </>
    );
  }
  return (
    <ContentLayout header={<Header variant="h1">{heading ?? <ValueText kind="name" value={poolId} />}</Header>}>
      <Container>
        {state === undefined && !missing && (
          <Box textAlign="center">
            <StatusIndicator type="loading">Loading user pool</StatusIndicator>
          </Box>
        )}
        {state !== undefined && <ReadFailure state={state} onRetry={reading.refresh} />}
        {missing && (
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <Box variant="strong">User pool not found</Box>
              <Link href={USER_POOLS_PATH} onFollow={follow}>
                User pools
              </Link>
            </SpaceBetween>
          </Box>
        )}
      </Container>
      {announcement}
    </ContentLayout>
  );
}
