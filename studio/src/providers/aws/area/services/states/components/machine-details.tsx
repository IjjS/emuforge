import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import {
  encryptionTypeWord,
  loggingLevelWord,
  machineStatusWord,
  NONE,
  reusePeriodText,
  tracingWord,
  typeWord,
} from '../format';
import type { StateMachine } from '../machine-api';

// "Details" of a state machine on S3 (issue 86, requirement S3): its ARN and its role's ARN with their copy controls,
// the type, the status, the creation time, the revision ID when the emulator gives one, the encryption (the key's ARN
// and the reuse period when set), the logging level and tracing, read-only. Every value is the emulator's.

/** What a deleting machine's status says. */
export const DELETING_DESCRIPTION =
  'The state machine is being deleted. The emulator removes it once its running executions stop.';

function Status({ status }: { status: string | undefined }) {
  const word = machineStatusWord(status);
  if (status === 'DELETING') {
    return (
      <SpaceBetween size="xxs">
        <StatusIndicator type="in-progress">{word}</StatusIndicator>
        <Box variant="small" color="text-body-secondary">
          {DELETING_DESCRIPTION}
        </Box>
      </SpaceBetween>
    );
  }
  if (status === 'ACTIVE') {
    return <StatusIndicator type="success">{word}</StatusIndicator>;
  }
  return <ValueText kind="fixed" value={word} />;
}

export function MachineDetails({ machine }: { machine: StateMachine }) {
  const { encryption } = machine;
  const items: KeyValuePairsProps.Item[] = [
    { label: 'ARN', value: <CopyValue label="ARN" value={machine.arn} none={NONE} /> },
    { label: 'Type', value: <ValueText kind="fixed" value={typeWord(machine.type)} /> },
    { label: 'Status', value: <Status status={machine.status} /> },
    { label: 'Role ARN', value: <CopyValue label="Role ARN" value={machine.roleArn} none={NONE} /> },
    { label: 'Creation time', value: <ValueText kind="fixed" value={creationDateText(machine.creationDate)} /> },
  ];
  if (machine.revisionId !== undefined) {
    items.push({ label: 'Revision ID', value: <ValueText kind="address" value={machine.revisionId} /> });
  }
  items.push({ label: 'Encryption', value: <ValueText kind="fixed" value={encryptionTypeWord(encryption?.type)} /> });
  if (encryption?.kmsKeyId !== undefined) {
    items.push({ label: 'KMS key ARN', value: <CopyValue label="KMS key ARN" value={encryption.kmsKeyId} /> });
  }
  if (encryption?.reusePeriodSeconds !== undefined) {
    items.push({
      label: 'Data key reuse period',
      value: <ValueText kind="fixed" value={reusePeriodText(encryption.reusePeriodSeconds)} />,
    });
  }
  items.push(
    { label: 'Logging level', value: <ValueText kind="fixed" value={loggingLevelWord(machine.loggingLevel)} /> },
    { label: 'Tracing', value: <ValueText kind="fixed" value={tracingWord(machine.tracingEnabled)} /> },
  );
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs columns={3} minColumnWidth={260} items={items} ariaLabel="State machine details" />
    </Container>
  );
}
