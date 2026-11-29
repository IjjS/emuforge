import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { Execution } from '../execution-api';
import { executionStatusWord, machineHref, machineLabel, NONE } from '../format';
import { readingText } from '../json-text';

// "Details" of an execution on S6 (issue 86, requirement S6): the status, the state machine's name (a link to S3), the
// start and stop times, the error and cause, the redrive count and time, the version's and the alias's ARN when the
// execution has them; and its input and its output, each indented for reading with a copy control that copies the
// emulator's text. Every value is the emulator's.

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
  return type === undefined ? (
    <ValueText kind="fixed" value={word} />
  ) : (
    <StatusIndicator type={type}>{word}</StatusIndicator>
  );
}

function dateOrNone(date: Date | undefined): string {
  return date === undefined ? NONE : creationDateText(date);
}

export function ExecutionDetails({ execution }: { execution: Execution }) {
  const handleFollow = useFollow();
  const machineArn = execution.stateMachineArn;
  const items: KeyValuePairsProps.Item[] = [
    { label: 'ARN', value: <CopyValue label="ARN" value={execution.arn} none={NONE} /> },
    { label: 'Status', value: <Status status={execution.status} /> },
    {
      label: 'State machine',
      value:
        machineArn === undefined ? (
          NONE
        ) : (
          <Link href={machineHref(machineArn)} onFollow={handleFollow}>
            <ValueText kind="name" value={machineLabel({ arn: machineArn })} />
          </Link>
        ),
    },
    { label: 'Start time', value: <ValueText kind="fixed" value={dateOrNone(execution.startDate)} /> },
    { label: 'Stop time', value: <ValueText kind="fixed" value={dateOrNone(execution.stopDate)} /> },
  ];
  if (execution.error !== undefined) {
    items.push({ label: 'Error', value: <ValueText kind="text" value={execution.error} /> });
  }
  if (execution.cause !== undefined) {
    items.push({ label: 'Cause', value: <ValueText kind="text" value={execution.cause} /> });
  }
  if (execution.redriveCount !== undefined) {
    items.push({ label: 'Redrive count', value: <ValueText kind="fixed" value={String(execution.redriveCount)} /> });
  }
  if (execution.redriveDate !== undefined) {
    items.push({
      label: 'Redrive time',
      value: <ValueText kind="fixed" value={creationDateText(execution.redriveDate)} />,
    });
  }
  if (execution.versionArn !== undefined) {
    items.push({ label: 'Version ARN', value: <CopyValue label="Version ARN" value={execution.versionArn} /> });
  }
  if (execution.aliasArn !== undefined) {
    items.push({ label: 'Alias ARN', value: <CopyValue label="Alias ARN" value={execution.aliasArn} /> });
  }
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs columns={3} minColumnWidth={260} items={items} ariaLabel="Execution details" />
    </Container>
  );
}

/** An input or an output on S6: indented for reading, its copy control giving the text as the emulator stores it. */
export function ExecutionText({ title, text }: { title: string; text: string | undefined }) {
  const lower = title.toLowerCase();
  const { shown, copied } = readingText(text ?? '');
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            text === undefined ? undefined : (
              <CopyToClipboard
                variant="button"
                textToCopy={copied}
                copyButtonText={`Copy ${lower}`}
                copySuccessText={`${title} copied`}
                copyErrorText={`${title} could not be copied`}
                popoverRenderWithPortal={false}
              />
            )
          }
        >
          {title}
        </Header>
      }
    >
      {text === undefined ? (
        <ValueText kind="fixed" value={NONE} />
      ) : (
        <Box variant="code" display="block">
          <span style={{ whiteSpace: 'pre-wrap' }}>
            <ValueText kind="text" value={shown} />
          </span>
        </Box>
      )}
    </Container>
  );
}
