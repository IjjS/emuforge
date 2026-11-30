import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState } from 'react';

import { actionFailureItem, readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { ExecutionDetails, ExecutionText } from '../components/execution-details';
import { HistoryTable, type HistoryTableRef } from '../components/history-table';
import { StopExecutionDialog } from '../components/stop-execution-dialog';
import { EXECUTION_OPERATIONS } from '../execution-api';
import { executionPageTitle, executionStatusWord, STATE_MACHINES_PATH } from '../format';
import { isRunning, useExecution, useRedriveExecution } from '../queries';
import { STATE_MACHINES_TITLE } from './state-machine-list-page';

// An execution's page, S6 (issue 86, requirement S6; design tasks 3 and 5): the execution from `DescribeExecution` with
// its input and output for reading, and its history a page at a time. While it is running the screen reads it and its
// history again every 2 seconds. From here: "Stop" (only while running), "Redrive" (available only while the emulator
// says `REDRIVABLE`) and "Refresh". The result of a stop or a redrive is the area's flash, which no read takes away;
// after either the screen reads again, and what is shown is the read started after the change.

/** What "Redrive" says when it is unavailable and the emulator gave no reason. */
export const NO_REDRIVE_REASON = 'The emulator does not redrive this execution.';

/** Why "Redrive" is unavailable after the emulator answered 501. */
export const REDRIVE_NOT_IMPLEMENTED = `The emulator answered 501 Not Implemented for ${EXECUTION_OPERATIONS.redriveExecution}.`;

/** What the Output card says while a running execution has no output. */
export const NO_OUTPUT_YET = 'There is no output yet.';

/** What the Output card says once an execution has ended in failure, a timeout or an abort without output. */
export const ENDED_WITHOUT_OUTPUT = 'The execution ended without output.';

function emptyOutputText(status: string | undefined): string | undefined {
  if (status === 'RUNNING' || status === 'PENDING_REDRIVE') return NO_OUTPUT_YET;
  if (status === 'FAILED' || status === 'TIMED_OUT' || status === 'ABORTED') return ENDED_WITHOUT_OUTPUT;
  return undefined;
}

export function ExecutionPage({ connection, params }: ScreenPageProps) {
  useShowsResources('executions');
  const arn = params['arn'] ?? '';
  const name = executionPageTitle(arn);
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const { engineOrigin } = connection;
  const history = useRef<HistoryTableRef>(null);
  const redrive = useRedriveExecution(engineOrigin);

  const read = useExecution(engineOrigin, arn);
  const found = read.value?.kind === 'found' ? read.value.execution : undefined;
  const missing = read.value?.kind === 'not-found' ? read.value : undefined;
  const running = isRunning(read.value);
  const failure = read.failure ? readFailureState(read.failure, connection, 'execution') : undefined;

  const [stopOpen, setStopOpen] = useState(false);
  const [stopPending, setStopPending] = useState(false);
  const [stopUnavailable, setStopUnavailable] = useState(false);
  // The stop answered 200 and the read that follows it has not: what is said waits for that read's status.
  const [stopAnswered, setStopAnswered] = useState(false);
  const [redriving, setRedriving] = useState(false);
  const [redriveUnavailable, setRedriveUnavailable] = useState(false);
  const stopButton = useRef<{ focus: () => void }>(null);
  const refreshButton = useRef<{ focus: () => void }>(null);

  const [announcement, announce] = useAnnouncer();
  const message = failure?.firstText ?? (missing ? 'Execution not found' : '');
  useEffect(() => {
    announce(message);
  }, [announce, message]);

  // The history's own timer stops with the run, and its shown page may predate the end: when the execution turns from
  // running to not running, the shown page is read once more. An open stop dialog is not shown once the run has ended
  // (the "Stop" it came from is gone) and focus goes to "Refresh".
  // Closed for good when the run ends, so a redrive that runs the execution again does not bring the dialog back; the
  // effect below still sees that it was open, and says so, since the dialog would otherwise go without a word with what
  // was typed in it.
  const wasRunning = useRef(false);
  const stopWasOpen = useRef(false);
  const [wasRunningShown, setWasRunningShown] = useState(running);
  if (wasRunningShown !== running) {
    setWasRunningShown(running);
    // A stop in flight keeps its dialog: the stop's own answer decides what is said.
    if (!running && !stopPending) setStopOpen(false);
  }
  const foundStatus = found?.status;
  useEffect(() => {
    if (wasRunning.current && !running) {
      history.current?.refresh();
      if (stopWasOpen.current && !stopPending) {
        const word = executionStatusWord(foundStatus);
        announce(`Execution ${name} ended: ${word}. It can no longer be stopped.`);
        flash.show([
          {
            type: 'info',
            content: (
              <>
                Execution <NameText name={name} /> ended: {word}. It can no longer be stopped.
              </>
            ),
          },
        ]);
        refreshButton.current?.focus();
      }
    }
    wasRunning.current = running;
  }, [running, stopPending, announce, flash, foundStatus, name]);
  // A stop refused after the run ended: the dialog it was in is closed, and the end is said.
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !stopPending && !running && stopOpen) {
      setStopOpen(false);
      const word = executionStatusWord(foundStatus);
      announce(`Execution ${name} ended: ${word}. It can no longer be stopped.`);
      flash.show([
        {
          type: 'info',
          content: (
            <>
              Execution <NameText name={name} /> ended: {word}. It can no longer be stopped.
            </>
          ),
        },
      ]);
      refreshButton.current?.focus();
    }
    wasPending.current = stopPending;
  }, [stopPending, running, stopOpen, announce, flash, foundStatus, name]);
  useEffect(() => {
    stopWasOpen.current = stopOpen;
  }, [stopOpen]);

  // A stop the emulator accepted is told from the read that follows it, not from its 200: the run may have ended on
  // its own first, and then it stays what it ended as. Focus goes to "Refresh" since "Stop" is gone.
  useEffect(() => {
    if (!stopAnswered || read.fetching) return;
    setStopAnswered(false);
    if (foundStatus === undefined || foundStatus === 'ABORTED') {
      flash.show([
        {
          type: 'success',
          content: (
            <>
              Execution <NameText name={name} /> stopped.
            </>
          ),
        },
      ]);
    } else {
      const word = executionStatusWord(foundStatus);
      announce(`Execution ${name} ended: ${word}. It can no longer be stopped.`);
      flash.show([
        {
          type: 'info',
          content: (
            <>
              Execution <NameText name={name} /> ended: {word}. It can no longer be stopped.
            </>
          ),
        },
      ]);
    }
    refreshButton.current?.focus();
  }, [stopAnswered, read.fetching, foundStatus, announce, flash, name]);

  // Both reads start again, each under a key of its own: an answer of a read that was out before is never shown after.
  const readAgain = () => {
    setStopOpen(false);
    setStopPending(false);
    read.refresh();
    history.current?.refresh();
  };

  const handleRedrive = () => {
    if (found === undefined || redriving || redriveUnavailable) return;
    const signal = pageSignal();
    setRedriving(true);
    redrive(found.arn, signal).then(
      () => {
        if (signal.aborted) return;
        setRedriving(false);
        flash.show([
          {
            type: 'success',
            content: (
              <>
                Execution <NameText name={name} /> redriven.
              </>
            ),
          },
        ]);
        readAgain();
      },
      (error: unknown) => {
        if (signal.aborted) return;
        setRedriving(false);
        const reason = failureOf(error, EXECUTION_OPERATIONS.redriveExecution);
        if (reason.kind === 'not-implemented') setRedriveUnavailable(true);
        const item = actionFailureItem(reason, EXECUTION_OPERATIONS.redriveExecution, engineOrigin);
        const namesNoOperation = reason.kind === 'emulator-did-not-answer' || reason.kind === 'engine-did-not-answer';
        const shown: FlashItem = namesNoOperation
          ? {
              ...item,
              content: (
                <>
                  {EXECUTION_OPERATIONS.redriveExecution} failed. {item.content}
                </>
              ),
            }
          : item;
        flash.show([shown]);
      },
    );
  };

  let redriveReason: string | undefined;
  if (redriveUnavailable) {
    redriveReason = REDRIVE_NOT_IMPLEMENTED;
  } else if (found?.redriveStatus !== 'REDRIVABLE') {
    redriveReason = found?.redriveStatusReason ?? NO_REDRIVE_REASON;
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            found !== undefined && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  ref={refreshButton}
                  iconName="refresh"
                  ariaLabel="Refresh"
                  disabled={read.fetching && !running}
                  disabledReason="Reading the execution"
                  onClick={readAgain}
                />
                {running && (
                  <Button
                    ref={stopButton}
                    onClick={() => {
                      setStopOpen(true);
                    }}
                  >
                    Stop
                  </Button>
                )}
                <Button
                  loading={redriving}
                  disabled={redriveReason !== undefined}
                  disabledReason={redriveReason}
                  onClick={handleRedrive}
                >
                  Redrive
                </Button>
              </SpaceBetween>
            )
          }
        >
          <ValueText kind="name" value={name} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {found === undefined && read.loading && (
          <Container>
            <Box textAlign="center">
              <StatusIndicator type="loading">Loading execution</StatusIndicator>
            </Box>
          </Container>
        )}
        {failure !== undefined && (
          <Container>
            <ReadFailure state={failure} onRetry={read.refresh} />
          </Container>
        )}
        {missing !== undefined && (
          <Container>
            <Box textAlign="center" color="inherit">
              <SpaceBetween size="xxs">
                <Box variant="strong" color="inherit">
                  Execution not found
                </Box>
                {missing.message !== undefined && (
                  <Box variant="p" color="inherit">
                    <ValueText kind="text" value={missing.message} />
                  </Box>
                )}
                <Link href={STATE_MACHINES_PATH} onFollow={handleFollow}>
                  View {STATE_MACHINES_TITLE.toLowerCase()}
                </Link>
              </SpaceBetween>
            </Box>
          </Container>
        )}
        {found !== undefined && (
          <>
            <ExecutionDetails execution={found} />
            <ExecutionText title="Input" text={found.input} />
            <ExecutionText title="Output" text={found.output} empty={emptyOutputText(found.status)} />
            <HistoryTable ref={history} connection={connection} arn={found.arn} running={running} />
          </>
        )}
        {engineOrigin !== undefined && found !== undefined && stopOpen && (running || stopPending) && (
          <StopExecutionDialog
            endpoint={engineOrigin}
            arn={found.arn}
            name={name}
            unavailable={stopUnavailable}
            onUnavailable={() => {
              setStopUnavailable(true);
            }}
            onPendingChange={setStopPending}
            onDismiss={() => {
              setStopOpen(false);
              stopButton.current?.focus();
            }}
            onStopped={() => {
              setStopAnswered(true);
              readAgain();
            }}
          />
        )}
        {announcement}
      </SpaceBetween>
    </ContentLayout>
  );
}
