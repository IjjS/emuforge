import Alert from '@cloudscape-design/components/alert';
import Header from '@cloudscape-design/components/header';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import { CopyValue } from '../../../components/copy-value';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { CodeAndMessage } from '../../../components/failure-states';
import { ValueText } from '../../../components/value-text';
import { useOverflowCue } from '../pages/list/use-overflow-cue';
import type { PutRecordBatchResult, RecordOutcome } from '../requests/records';
import { OVERFLOW_CUE } from './overflow-cue';

/** One accepted request's answer. A single record has no failed count. */
export type RecordResult = Pick<PutRecordBatchResult, 'outcomes' | 'encrypted' | 'failedCount'>;

interface ResultRow {
  record: number;
  outcome: RecordOutcome;
}

function Failure({ outcome }: { outcome: RecordOutcome }) {
  if (outcome.kind === 'accepted') return <>-</>;
  if (outcome.kind === 'unreported') return <>No result returned</>;
  return outcome.code === undefined ? (
    <ValueText kind="text" value={outcome.message} none="-" />
  ) : (
    <CodeAndMessage code={outcome.code} message={outcome.message} />
  );
}

const COLUMNS: readonly TableProps.ColumnDefinition<ResultRow>[] = [
  { id: 'record', header: 'Record', isRowHeader: true, cell: ({ record }) => String(record) },
  {
    id: 'id',
    header: 'Record ID',
    minWidth: '24ch',
    cell: ({ record, outcome }) => (
      <CopyValue
        label={`Record ${String(record)} ID`}
        kind="name"
        value={outcome.kind === 'accepted' ? outcome.recordId : undefined}
        none="-"
      />
    ),
  },
  { id: 'failure', header: 'Failure', minWidth: '20ch', cell: ({ outcome }) => <Failure outcome={outcome} /> },
];

/** What the emulator answered, each record in the order it was sent. It takes focus when it appears. */
export function RecordResults({ result }: { result: RecordResult }) {
  const { outcomes, encrypted, failedCount } = result;
  const { tableSection, overflows } = useOverflowCue(outcomes.length > 0);
  const allAccepted = (failedCount ?? 0) === 0 && outcomes.every(({ kind }) => kind === 'accepted');
  return (
    <>
      <DialogRefusal occurrence={result}>
        <Alert
          type={allAccepted ? 'success' : 'warning'}
          header={allAccepted ? 'The emulator accepted what you sent.' : 'Not every record was accepted.'}
        >
          {failedCount !== undefined && <div>Records that failed: {failedCount}</div>}
          {encrypted !== undefined && <div>Encrypted: {encrypted ? 'Yes' : 'No'}</div>}
          <div>A record ID confirms acceptance. Check the destination separately for delivery.</div>
          {!allAccepted && <div>Failed records are not sent again.</div>}
        </Alert>
      </DialogRefusal>
      <div ref={tableSection}>
        <Table
          variant="embedded"
          ariaLabels={{ tableLabel: overflows ? `Record results. ${OVERFLOW_CUE}` : 'Record results' }}
          header={
            <Header variant="h3" description={overflows ? OVERFLOW_CUE : undefined}>
              Record results
            </Header>
          }
          columnDefinitions={COLUMNS}
          items={outcomes.map((outcome, at) => ({ record: at + 1, outcome }))}
          trackBy={({ record }) => String(record)}
          wrapLines
        />
      </div>
    </>
  );
}
