import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { noEndpoint } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { isReady } from '../format';
import { KINESIS_KEY } from '../queries';
import { isSequenceNumber, SEQUENCE_RULE } from '../record-input';
import { RECORD_OPERATIONS, type PutBatchEntry, type RecordStart, type ShardRecord } from '../records-api';
import { useRecordsReader } from '../records-reader';
import { recordShardChoices } from '../shard-choices';
import { listShards, type StreamShard } from '../stream-api';
import { PutResults } from './put-results';
import { RecordDataView } from './record-data-view';

const STARTS = [
  { value: 'oldest', label: 'Oldest record', description: 'Reads from the first record the shard holds.' },
  { value: 'new', label: 'New records only', description: 'Reads records put after this read starts.' },
  { value: 'time', label: 'From a time', description: 'Reads records that arrived at or after the time.' },
  {
    value: 'at-sequence',
    label: 'At sequence number',
    description: 'Start with the record at this sequence number.',
  },
  {
    value: 'after-sequence',
    label: 'After sequence number',
    description: 'Start with the next record after this sequence number.',
  },
] as const;

const EMPTY_TEXT = { first: 'No records', 'first-yet': 'No records yet', more: 'No more records yet' };
const SHARD_ERROR = 'Choose a shard.';
const TIME_ERROR = 'Enter a date and a time.';

const COLUMNS: TableProps.ColumnDefinition<ShardRecord>[] = [
  {
    id: 'sequence',
    header: 'Sequence number',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ sequenceNumber }) => <ValueText kind="name" value={sequenceNumber} none="-" />,
  },
  {
    id: 'partitionKey',
    header: 'Partition key',
    minWidth: '24ch',
    cell: ({ partitionKey }) => <ValueText kind="name" value={partitionKey} none="-" />,
  },
  {
    id: 'arrival',
    header: 'Arrived',
    cell: ({ arrival }) => <ValueText kind="fixed" value={creationDateText(arrival)} />,
  },
  { id: 'size', header: 'Size (bytes)', cell: ({ data }) => data.byteLength },
  { id: 'data', header: 'Data', width: '35%', minWidth: '32ch', cell: ({ data }) => <RecordDataView bytes={data} /> },
];

function readingStart(
  kind: RecordStart['kind'],
  date: string,
  time: string,
  sequenceNumber: string,
): RecordStart | 'date' | 'time' | 'sequence' {
  if (kind === 'at-sequence' || kind === 'after-sequence') {
    return isSequenceNumber(sequenceNumber) ? { kind, sequenceNumber } : 'sequence';
  }
  if (kind !== 'time') return { kind };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'date';
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time)) return 'time';

  const timestamp = new Date(`${date}T${time}`);
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  const localDate = [pad(timestamp.getFullYear(), 4), pad(timestamp.getMonth() + 1), pad(timestamp.getDate())].join(
    '-',
  );
  const localTime = [pad(timestamp.getHours()), pad(timestamp.getMinutes()), pad(timestamp.getSeconds())].join(':');
  if (localDate !== date) return 'date';
  if (localTime !== time) return 'time';
  return { kind, timestamp };
}

type Reader = ReturnType<typeof useRecordsReader>;

function ReadResults({ reader, connection, ready }: { reader: Reader; connection: AreaConnection; ready: boolean }) {
  const { records, status, nextIterator, childShardIds, empty, failure } = reader;
  const issue = failure && actionFailureItem(failure, failure.operation, connection.engineOrigin);
  const children = childShardIds?.join(', ');
  if (status === 'idle') return null;

  return (
    <SpaceBetween size="s">
      {records.length > 0 && (
        <Table
          variant="embedded"
          ariaLabels={{ tableLabel: 'Shard records' }}
          columnDefinitions={COLUMNS}
          items={records}
          wrapLines
        />
      )}
      {status === 'loading' && <StatusIndicator type="loading">Loading records</StatusIndicator>}
      {empty !== undefined && <Box nativeAttributes={{ role: 'status' }}>{EMPTY_TEXT[empty]}</Box>}
      {childShardIds !== undefined && (
        <Box nativeAttributes={{ role: 'status' }}>
          This shard is closed.
          {children && (
            <>
              {' '}
              Its records continue in <ValueText kind="name" value={children} />.
            </>
          )}
        </Box>
      )}
      {issue !== undefined && (
        <Alert
          type={issue.type === 'info' ? 'info' : 'error'}
          header={issue.header}
          action={
            <Button disabled={!ready || reader.unavailable} onClick={() => void reader.startAgain()}>
              Retry
            </Button>
          }
        >
          {(failure?.kind === 'engine-did-not-answer' || failure?.kind === 'emulator-did-not-answer') && (
            <>{failure.operation} got no answer. </>
          )}
          {issue.content}
        </Alert>
      )}
      {nextIterator !== undefined && (
        <Button disabled={!ready} onClick={() => void reader.more()}>
          Read more
        </Button>
      )}
    </SpaceBetween>
  );
}

export function RecordsSection({
  connection,
  name,
  status,
  shardGeneration = 0,
  putUnavailable,
  batchUnavailable,
  putResults,
  onOpenPut,
  onOpenBatch,
}: {
  connection: AreaConnection;
  name: string;
  status: string | undefined;
  shardGeneration?: number;
  putUnavailable: boolean;
  batchUnavailable: boolean;
  putResults?: PutBatchEntry[] | undefined;
  onOpenPut: () => void;
  onOpenBatch: () => void;
}) {
  const endpoint = connection.engineOrigin;
  const ready = isReady(status);
  const mount = useId();
  const reader = useRecordsReader(endpoint, name);
  const [chosen, setChosen] = useState<StreamShard>();
  const [autoShard, setAutoShard] = useState<StreamShard | null>();
  const [start, setStart] = useState<(typeof STARTS)[number]>(STARTS[0]);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [sequence, setSequence] = useState('');
  const [fieldError, setFieldError] = useState<'shard' | 'date' | 'time' | 'sequence'>();
  const shardSelectRef = useRef<SelectProps.Ref>(null);
  const sequenceRef = useRef<InputProps.Ref>(null);
  const writeDisabled = !ready || endpoint === undefined;
  const unsupportedWrites = [
    putUnavailable ? RECORD_OPERATIONS.putRecord : undefined,
    batchUnavailable ? RECORD_OPERATIONS.putRecords : undefined,
  ].filter(Boolean);
  const firstPage = useQuery({
    queryKey: [...KINESIS_KEY, 'records-first-shard-page', endpoint, name, mount, shardGeneration],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : listShards(endpoint, name, undefined, signal)),
    enabled: ready && endpoint !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  // A refresh can change the only open shard. Keep the original read identity, including a closed parent.
  if (autoShard === undefined && firstPage.data !== undefined) {
    const { items, next } = firstPage.data;
    setAutoShard(items.length === 1 && next === undefined ? (items[0] ?? null) : null);
  }
  const shard = chosen ?? autoShard ?? undefined;

  function resetRead() {
    setFieldError(undefined);
    reader.reset();
  }

  function handleRead() {
    if (shard === undefined) {
      flushSync(() => setFieldError('shard'));
      shardSelectRef.current?.focus();
      return;
    }
    const from = readingStart(start.value, date, time, sequence);
    if (from === 'sequence') {
      flushSync(() => setFieldError(from));
      sequenceRef.current?.focus();
      return;
    }
    if (typeof from === 'string') {
      setFieldError(from);
      return;
    }
    setFieldError(undefined);
    void reader.start(shard.id, from);
  }

  const readButton = (
    <Button
      disabled={!ready || endpoint === undefined || reader.unavailable}
      loading={reader.status === 'loading'}
      onClick={handleRead}
    >
      Read records
    </Button>
  );

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="primary" disabled={writeDisabled || putUnavailable} onClick={onOpenPut}>
                Put record
              </Button>
              <Button disabled={writeDisabled || batchUnavailable} onClick={onOpenBatch}>
                Put records
              </Button>
            </SpaceBetween>
          }
        >
          Records
        </Header>
      }
    >
      <SpaceBetween size="m">
        {unsupportedWrites.length > 0 && (
          <StatusIndicator type="info">
            Not implemented by the emulator: {unsupportedWrites.join(', ')}.
          </StatusIndicator>
        )}
        {putResults !== undefined && <PutResults entries={putResults} />}
        {ready ? (
          <>
            <ColumnLayout columns={2}>
              <FormField label="Shard" errorText={fieldError === 'shard' && !shard ? SHARD_ERROR : undefined}>
                <ChoiceSelect
                  ariaLabel="Shard"
                  invalid={fieldError === 'shard' && !shard}
                  selectRef={shardSelectRef}
                  source={recordShardChoices(endpoint, name, shardGeneration)}
                  connection={connection}
                  things="shards"
                  placeholder="Choose a shard"
                  value={shard}
                  onChange={(selected) => {
                    if (selected?.id !== shard?.id) resetRead();
                    setChosen(selected);
                  }}
                />
              </FormField>
              <FormField label="Start at">
                <Select
                  options={STARTS}
                  selectedOption={start}
                  onChange={({ detail }) => {
                    const selected = STARTS.find(({ value }) => value === detail.selectedOption.value);
                    if (selected !== undefined && selected !== start) {
                      setStart(selected);
                      resetRead();
                    }
                  }}
                />
              </FormField>
            </ColumnLayout>
            {(start.value === 'at-sequence' || start.value === 'after-sequence') && (
              <FormField
                label="Sequence number"
                constraintText={fieldError === 'sequence' ? undefined : SEQUENCE_RULE}
                errorText={fieldError === 'sequence' ? SEQUENCE_RULE : undefined}
                stretch={false}
              >
                <Input
                  ref={sequenceRef}
                  value={sequence}
                  inputMode="numeric"
                  onChange={({ detail }) => {
                    setSequence(detail.value);
                    resetRead();
                  }}
                />
              </FormField>
            )}
            {start.value === 'time' && (
              <ColumnLayout columns={2}>
                <FormField
                  label="Date"
                  constraintText="YYYY-MM-DD"
                  errorText={fieldError === 'date' ? TIME_ERROR : undefined}
                >
                  <Input
                    value={date}
                    onChange={({ detail }) => {
                      setDate(detail.value);
                      resetRead();
                    }}
                  />
                </FormField>
                <FormField
                  label="Time"
                  constraintText="HH:MM:SS (local time)"
                  errorText={fieldError === 'time' ? TIME_ERROR : undefined}
                >
                  <Input
                    value={time}
                    onChange={({ detail }) => {
                      setTime(detail.value);
                      resetRead();
                    }}
                  />
                </FormField>
              </ColumnLayout>
            )}
          </>
        ) : (
          <Box>Records are read once the stream is active.</Box>
        )}
        <div>{readButton}</div>
        <ReadResults reader={reader} connection={connection} ready={ready} />
      </SpaceBetween>
    </Container>
  );
}
