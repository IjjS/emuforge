import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { identityFrom, listPath, QUERY_EXECUTIONS_PATH, workGroupFrom } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { AthenaReadFailure } from '../shared/read-failure';
import { useAthenaPage } from '../shared/visit';
import { ExecutionDetails } from './execution-details';
import { useQueryExecution } from './reads';
import { QueryResults } from './results';
import { RuntimeStatistics } from './statistics';
import { StopExecution } from './stop';

function Execution({ id }: { id: string }) {
  const { value, failure, loading, reading, refresh } = useQueryExecution(id);
  const refreshButton = useRef<ButtonProps.Ref>(null);
  // Once the execution was read, the sections with reads of their own stay, whatever becomes of this one.
  const [found, setFound] = useState(false);
  if (value !== undefined && !found) setFound(true);

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              ref={refreshButton}
              iconName="refresh"
              ariaLabel="Refresh"
              loading={reading && !loading}
              loadingText="Refreshing query execution"
              disabled={failure?.kind === 'not-implemented'}
              onClick={refresh}
            />
            <StopExecution id={id} state={value?.Status?.State} onAccepted={() => refreshButton.current?.focus()} />
          </SpaceBetween>
        }
      >
        <ValueText kind="name" value={id} />
      </Header>
      {value === undefined ? (
        <Container>
          {loading && (
            <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
              <StatusIndicator type="loading">Loading query execution…</StatusIndicator>
            </Box>
          )}
          {failure !== undefined && <AthenaReadFailure failure={failure} things="query execution" onRetry={refresh} />}
        </Container>
      ) : (
        <ExecutionDetails execution={value} />
      )}
      {found && (
        <>
          <QueryResults id={id} />
          <RuntimeStatistics id={id} />
        </>
      )}
    </SpaceBetween>
  );
}

function UnreadableAddress() {
  const follow = useFollow();
  const [query] = useSearchParams();
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Query execution</Header>
      <Container>
        <SpaceBetween size="xs" alignItems="center">
          <Box>This address names no query execution.</Box>
          <Link href={listPath(QUERY_EXECUTIONS_PATH, workGroupFrom(query))} onFollow={follow}>
            Query executions
          </Link>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

function ExecutionVisit({ id }: { id: string | undefined }) {
  const { visit } = useAthenaPage();
  // Another visit starts with nothing revealed, opened or typed.
  return id === undefined ? <UnreadableAddress /> : <Execution key={visit.id} id={id} />;
}

/** One execution, by the ID in the address. */
export function QueryExecutionPage({ connection, params }: ScreenPageProps) {
  useShowsResources('query executions');
  return (
    <AthenaVisit connection={connection}>
      <ExecutionVisit id={identityFrom(params)} />
    </AthenaVisit>
  );
}
