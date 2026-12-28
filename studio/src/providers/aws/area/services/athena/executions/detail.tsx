import type { QueryExecutionStatus } from '@aws-sdk/client-athena';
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
import { Diagnostics, ExecutionStatistics, Overview, ResultSettings, Sql } from './execution-details';
import { useQueryExecution, useStopQueryExecution } from './reads';
import { canStopQueryExecution, executionPhase, hasDiagnostics, queryExecutionDraft } from './requests';
import { QueryResults } from './results';
import { RuntimeStatistics } from './statistics';
import { StopButton, StopDialog } from './stop';
import { unavailableReason } from './unavailable';

/** Back to the history of the group that the address names. */
function HistoryLink() {
  const follow = useFollow();
  const [query] = useSearchParams();
  return (
    <Link href={listPath(QUERY_EXECUTIONS_PATH, workGroupFrom(query))} onFollow={follow}>
      Query executions
    </Link>
  );
}

/** What to expect of the results of an execution that failed, and where its cause is when it came with one. */
function failedResultsText(status: QueryExecutionStatus | undefined): string | undefined {
  if (executionPhase(status?.State) !== 'failed') return undefined;
  const expected = 'This query execution failed, so it may have no results.';
  return hasDiagnostics(status) ? `${expected} Diagnostics shows what went wrong.` : expected;
}

/** How far the execution was seen to get on this visit. `ended` is the state it was seen to end in, not to be in. */
interface Progress {
  step: 'unread' | 'pending' | 'settled';
  ended?: string | undefined;
}

function Execution({ id }: { id: string }) {
  const { visit } = useAthenaPage();
  const { value, failure, loading, refreshing, refresh, watchClosely } = useQueryExecution(id);
  const unavailable = unavailableReason(failure);
  const state = value?.Status?.State;
  const stoppable = canStopQueryExecution(state);
  const draft = value && queryExecutionDraft(value);

  // Kept from the last answer, whatever becomes of the reads after it.
  const [progress, setProgress] = useState<Progress>({ step: 'unread' });
  const step = stoppable ? 'pending' : 'settled';
  if (value !== undefined && step !== progress.step) {
    setProgress({ step, ...(progress.step === 'pending' && { ended: state ?? 'not returned' }) });
  }
  const found = progress.step !== 'unread';
  const pending = progress.step === 'pending';

  const stop = useStopQueryExecution();
  const [stopping, setStopping] = useState(false);
  const refreshButton = useRef<ButtonProps.Ref>(null);
  const focusRefresh = () => refreshButton.current?.focus();

  return (
    <>
      <SpaceBetween size="l">
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                ref={refreshButton}
                iconName="refresh"
                ariaLabel="Refresh"
                loading={refreshing}
                loadingText="Refreshing query execution"
                disabled={unavailable !== undefined}
                disabledReason={unavailable}
                onClick={refresh}
              />
              {stoppable && (
                <StopButton
                  stop={stop}
                  onOpen={() => {
                    stop.clear();
                    setStopping(true);
                  }}
                  onFocusLost={focusRefresh}
                />
              )}
              {draft !== undefined && <Button onClick={() => visit.openInEditor(draft)}>Open in query editor</Button>}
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
            {failure !== undefined && (
              <SpaceBetween size="s" alignItems="center">
                <AthenaReadFailure failure={failure} things="query execution" onRetry={refresh} />
                <HistoryLink />
              </SpaceBetween>
            )}
          </Container>
        ) : (
          <Overview execution={value} />
        )}
        {value?.Status !== undefined && <Diagnostics status={value.Status} />}
        {/* The sections with reads of their own stay once the execution was found. */}
        {found && <QueryResults id={id} pending={pending} failed={value && failedResultsText(value.Status)} />}
        {value !== undefined && <Sql sql={value.Query} parameters={value.ExecutionParameters} />}
        {value !== undefined && <ResultSettings execution={value} />}
        {value !== undefined && <ExecutionStatistics statistics={value.Statistics} />}
        {found && <RuntimeStatistics id={id} pending={pending} />}
      </SpaceBetween>
      <div className="aws-area-announcer" role="status" aria-atomic="true">
        {progress.ended !== undefined && `Query execution ended. State: ${progress.ended}.`}
      </div>
      <StopDialog
        id={id}
        state={state}
        stop={stop}
        open={stopping}
        onClose={() => setStopping(false)}
        onAccepted={watchClosely}
        onFocusLost={focusRefresh}
      />
    </>
  );
}

function UnreadableAddress() {
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Query execution</Header>
      <Container>
        <SpaceBetween size="xs" alignItems="center">
          <Box>This address names no query execution.</Box>
          <HistoryLink />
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
