import Alert from '@cloudscape-design/components/alert';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import { executionName, executionStatusWord, NONE } from '../format';
import type { ExpressResult } from '../start-api';
import { ExecutionText } from './execution-details';

// The result of an Express start on S5 (issue 86, requirement S5): the status, the start and stop times and the output,
// or the error and cause, as `StartSyncExecution` gave them. The emulator keeps no Express execution, so the result is
// shown once, and the page says so.

/** What the result says of itself. */
const EXPRESS_RESULT_NOTE = 'This result is shown once: the emulator keeps no Express execution to read again.';

// The indicator S6 draws for an execution's status (`execution-details.tsx`), so a status reads the same on both.
const STATUS_TYPES: Readonly<Record<string, StatusIndicatorProps.Type>> = {
  RUNNING: 'in-progress',
  SUCCEEDED: 'success',
  FAILED: 'error',
  TIMED_OUT: 'error',
  ABORTED: 'stopped',
  PENDING_REDRIVE: 'pending',
};

function Status({ status }: { status: string | undefined }) {
  const type = status === undefined ? undefined : STATUS_TYPES[status];
  const word = executionStatusWord(status);
  return type === undefined ? word : <StatusIndicator type={type}>{word}</StatusIndicator>;
}

function dateOrNone(date: Date | undefined): string {
  return date === undefined ? NONE : creationDateText(date);
}

/** The execution's name: the answer's, else the one its ARN ends with, else the name typed. */
function resultName(result: ExpressResult, typed: string): string {
  return result.name ?? (result.arn === undefined ? undefined : executionName(result.arn)?.name) ?? typed;
}

export function ExpressResultView({ result, typed }: { result: ExpressResult; typed: string }) {
  const name = resultName(result, typed);
  const items: KeyValuePairsProps.Item[] = [
    { label: 'Start time', value: <ValueText kind="fixed" value={dateOrNone(result.startDate)} /> },
    { label: 'Stop time', value: <ValueText kind="fixed" value={dateOrNone(result.stopDate)} /> },
  ];
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header variant="h2" description={EXPRESS_RESULT_NOTE}>
            Execution {name === '' ? NONE : <NameText name={name} />}: <Status status={result.status} />
          </Header>
        }
      >
        <KeyValuePairs columns={2} minColumnWidth={260} items={items} ariaLabel="Express execution result" />
      </Container>
      {(result.error !== undefined || result.cause !== undefined) && (
        <Alert
          type="error"
          header={result.error === undefined ? 'Error' : <ValueText kind="text" value={result.error} />}
        >
          {result.cause !== undefined && <ValueText kind="text" value={result.cause} />}
        </Alert>
      )}
      {(result.output !== undefined || (result.error === undefined && result.cause === undefined)) && (
        <ExecutionText title="Output" text={result.output} />
      )}
    </SpaceBetween>
  );
}
