import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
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
import { usePageFlash } from '../../../components/page-flash';
import { noEndpoint } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { isReady } from '../format';
import { KINESIS_KEY } from '../queries';
import type { RecordStart, ShardRecord } from '../records-api';
import { useRecordsReader } from '../records-reader';
import { listShards, STREAM_OPERATIONS, type StreamShard } from '../stream-api';
import { shardStatusText } from '../stream-format';
import { PutRecordDialog } from './put-record-dialog';
import { RecordDataView } from './record-data-view';

const STARTS = [
  { value: 'oldest', label: 'Oldest record', description: 'Reads from the first record the shard holds.' },
  { value: 'new', label: 'New records only', description: 'Reads records put after this read starts.' },
  { value: 'time', label: 'From a time', description: 'Reads records that arrived at or after the time.' },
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

function readingStart(kind: RecordStart['kind'], date: string, time: string): RecordStart | 'date' | 'time' {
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
              Start again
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
}: {
  connection: AreaConnection;
  name: string;
  status: string | undefined;
}) {
  const endpoint = connection.engineOrigin;
  const ready = isReady(status);
  const mount = useId();
  const reader = useRecordsReader(endpoint, name);
  const flash = usePageFlash();
  const [chosen, setChosen] = useState<StreamShard>();
  const [start, setStart] = useState<(typeof STARTS)[number]>(STARTS[0]);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [fieldError, setFieldError] = useState<'shard' | 'date' | 'time'>();
  const shardSelectRef = useRef<SelectProps.Ref>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [putUnavailable, setPutUnavailable] = useState(false);
  const firstPage = useQuery({
    queryKey: [...KINESIS_KEY, 'records-first-shard-page', endpoint, name, mount],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : listShards(endpoint, name, undefined, signal)),
    enabled: ready && endpoint !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const autoShard =
    firstPage.data?.items.length === 1 && firstPage.data.next === undefined ? firstPage.data.items[0] : undefined;
  const shard = chosen ?? autoShard;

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
    const from = readingStart(start.value, date, time);
    if (typeof from === 'string') {
      setFieldError(from);
      return;
    }
    setFieldError(undefined);
    void reader.start(shard.id, from);
  }

  function handlePut(message: string) {
    setDialogOpen(false);
    flash.show([{ type: 'success', content: message }]);
  }

  const readButton = (
    <Button disabled={!ready || endpoint === undefined || reader.unavailable} onClick={handleRead}>
      Read records
    </Button>
  );

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <Button disabled={!ready || endpoint === undefined || putUnavailable} onClick={() => setDialogOpen(true)}>
              Put record
            </Button>
          }
        >
          Records
        </Header>
      }
    >
      <SpaceBetween size="m">
        {ready ? (
          <>
            <ColumnLayout columns={2}>
              <FormField label="Shard" errorText={fieldError === 'shard' && !shard ? SHARD_ERROR : undefined}>
                <ChoiceSelect
                  ariaLabel="Shard"
                  invalid={fieldError === 'shard' && !shard}
                  selectRef={shardSelectRef}
                  source={{
                    key: [...KINESIS_KEY, 'record-shard-choices', name],
                    endpoint,
                    operation: STREAM_OPERATIONS.listShards,
                    readAgainOnOpen: true,
                    read: (at, _text, token, signal) => listShards(at, name, token, signal),
                    optionOf: ({ id, closed }) => ({ label: id, value: id, description: shardStatusText(closed) }),
                  }}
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
      {dialogOpen && (
        <PutRecordDialog
          connection={connection}
          name={name}
          ready={ready}
          onPut={handlePut}
          onUnavailable={() => setPutUnavailable(true)}
          onDismiss={() => setDialogOpen(false)}
        />
      )}
    </Container>
  );
}
