import type { RRType } from '@aws-sdk/client-route-53';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useId, useRef, useState } from 'react';

import { refusalMessage, reportedNotImplementedMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem, CodeAndMessage } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { isMissingDnsAnswerZone, testDnsAnswer, TEST_DNS_ANSWER, type DnsAnswer } from '../dns-answer-api';
import { recordTypeOptions } from '../record-types';

interface DnsAnswerDialogProps {
  endpoint: string;
  zoneId: string;
  zoneName: string;
  onDismiss: () => void;
}

type Reading =
  { kind: 'pending' } | { kind: 'answer'; answer: DnsAnswer } | { kind: 'failure'; failure: RequestFailure };

const action = 'Test DNS answer';

export function DnsAnswerDialog({ endpoint, zoneId, zoneName, onDismiss }: DnsAnswerDialogProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<RRType>('A');
  const [reading, setReading] = useState<Reading>();
  const pendingRequest = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pendingRequest.current?.abort(), []);

  const failure = reading?.kind === 'failure' ? reading.failure : undefined;
  const unavailable = failure?.kind === 'not-implemented';
  const pending = reading?.kind === 'pending';

  function cancelRequest() {
    pendingRequest.current?.abort();
    pendingRequest.current = undefined;
  }

  function handleInputChange() {
    cancelRequest();
    if (!unavailable) setReading(undefined);
  }

  function handleDismiss() {
    cancelRequest();
    onDismiss();
  }

  async function handleSubmit() {
    if (pendingRequest.current !== undefined || unavailable) return;
    const controller = new AbortController();
    const { signal } = controller;
    const recordName = name === '' ? zoneName : `${name}.${zoneName}`;
    pendingRequest.current = controller;
    setReading({ kind: 'pending' });
    try {
      const answer = await testDnsAnswer(endpoint, zoneId, recordName, type, signal);
      if (!signal.aborted) setReading({ kind: 'answer', answer });
    } catch (error) {
      if (!signal.aborted) setReading({ kind: 'failure', failure: failureOf(error, TEST_DNS_ANSWER) });
    } finally {
      if (!signal.aborted) pendingRequest.current = undefined;
    }
  }

  return (
    <AreaModal
      visible
      header={action}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={handleDismiss}>
              Close
            </Button>
            <Button variant="primary" loading={pending} disabled={unavailable} onClick={() => void handleSubmit()}>
              {action}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">Ask the emulator for an answer by name and type.</Box>
        <FormField label="Record name" description="Leave empty for the zone's own name.">
          <SpaceBetween direction="horizontal" size="xs" alignItems="center">
            <Input
              value={name}
              onChange={({ detail }) => {
                handleInputChange();
                setName(detail.value);
              }}
            />
            <NameText name={zoneName} />
          </SpaceBetween>
        </FormField>
        <FormField label="Type">
          <Select
            options={recordTypeOptions}
            selectedOption={recordTypeOptions.find(({ value }) => value === type) ?? null}
            onChange={({ detail }) => {
              const nextType = recordTypeOptions.find(({ value }) => value === detail.selectedOption.value)?.value;
              if (nextType !== undefined && nextType !== type) {
                handleInputChange();
                setType(nextType);
              }
            }}
          />
        </FormField>
        {pending && <StatusIndicator type="loading">Testing DNS answer…</StatusIndicator>}
        {reading?.kind === 'answer' && <AnswerFields answer={reading.answer} />}
        {failure !== undefined && <AnswerFailure failure={failure} endpoint={endpoint} zoneId={zoneId} />}
      </SpaceBetween>
    </AreaModal>
  );
}

function AnswerFields({ answer }: { answer: DnsAnswer }) {
  const headingId = useId();
  const { RecordName, RecordType, ResponseCode, RecordData = [], Nameserver, Protocol } = answer;
  return (
    <section aria-labelledby={headingId}>
      <SpaceBetween size="s">
        <Box variant="h3" id={headingId}>
          Answer
        </Box>
        <KeyValuePairs
          columns={2}
          minColumnWidth={220}
          items={[
            {
              label: 'Response code',
              value: (
                <Box variant="strong">
                  <ValueText kind="fixed" value={ResponseCode} none="-" />
                </Box>
              ),
            },
            {
              label: <Box variant="strong">Values</Box>,
              value:
                RecordData.length === 0
                  ? 'No values returned.'
                  : RecordData.map((value, index) => (
                      <div key={index}>
                        <ValueText kind="text" value={value} />
                      </div>
                    )),
            },
            { label: 'Record name', value: <ValueText kind="name" value={RecordName} none="-" /> },
            { label: 'Type', value: <ValueText kind="fixed" value={RecordType} none="-" /> },
            { label: 'Nameserver', value: <ValueText kind="name" value={Nameserver} none="-" /> },
            { label: 'Protocol', value: <ValueText kind="fixed" value={Protocol} none="-" /> },
          ]}
        />
      </SpaceBetween>
    </section>
  );
}

function AnswerFailure({ failure, endpoint, zoneId }: { failure: RequestFailure; endpoint: string; zoneId: string }) {
  const handleFollow = useFollow();
  const item = actionFailureItem(failure, TEST_DNS_ANSWER, endpoint);
  const missingZone = isMissingDnsAnswerZone(failure);
  const connectionFailed = failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer';
  const unsupportedReason = reportedNotImplementedMessage(failure);
  const header = missingZone
    ? 'Hosted zone not found'
    : failure.kind === 'other'
      ? 'Could not test the DNS answer.'
      : item.header;

  return (
    <div role="alert">
      <Alert type={item.type} header={header}>
        <SpaceBetween size="xs">
          {missingZone && (
            <div>
              The emulator holds no hosted zone with the ID <ValueText kind="name" value={zoneId} />.
            </div>
          )}
          {failure.kind === 'other' ? (
            <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
          ) : (
            item.content
          )}
          {unsupportedReason !== undefined && <ValueText kind="text" value={unsupportedReason} />}
          {connectionFailed && (
            <>
              <div>Could not test the DNS answer. Try again when the connection is available.</div>
              <Link href="/" onFollow={handleFollow}>
                Connection status
              </Link>
            </>
          )}
        </SpaceBetween>
      </Alert>
    </div>
  );
}
