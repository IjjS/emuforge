import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';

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
  if (result.error !== undefined) {
    items.push({ label: 'Error', value: <ValueText kind="text" value={result.error} /> });
  }
  if (result.cause !== undefined) {
    items.push({ label: 'Cause', value: <ValueText kind="text" value={result.cause} /> });
  }
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header variant="h2" description={EXPRESS_RESULT_NOTE}>
            Execution {name === '' ? NONE : <NameText name={name} />}: {executionStatusWord(result.status)}
          </Header>
        }
      >
        <KeyValuePairs columns={2} minColumnWidth={260} items={items} ariaLabel="Express execution result" />
      </Container>
      {(result.output !== undefined || (result.error === undefined && result.cause === undefined)) && (
        <ExecutionText title="Output" text={result.output} />
      )}
    </SpaceBetween>
  );
}
