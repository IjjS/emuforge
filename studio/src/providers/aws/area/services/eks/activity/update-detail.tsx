import type { Cancellation, ErrorDetail, UpdateParam } from '@aws-sdk/client-eks';
import Box from '@cloudscape-design/components/box';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';

import { CopyValue } from '../../../components/copy-value';
import { ValueText } from '../../../components/value-text';
import { IDENTITY_COLUMNS } from '../detail/columns';
import type { UpdateRecord } from '../requests/updates';
import { DateText, EmptyRecordList, NONE, StatusText } from './parts';
import { updateStatusType } from './status';

function Parameters({ params }: { params: readonly UpdateParam[] }) {
  if (params.length === 0) return <EmptyRecordList title="Parameters" none="No parameters" />;
  return (
    <Table
      variant="embedded"
      ariaLabels={{ tableLabel: 'Update parameters' }}
      header={<Box variant="h4">Parameters</Box>}
      items={params}
      wrapLines
      columnDefinitions={[
        {
          id: 'type',
          header: 'Parameter',
          isRowHeader: true,
          cell: ({ type }) => <ValueText kind="fixed" value={type} none={NONE} />,
        },
        // A value can be JSON without a space. As a name it breaks where the line ends, so the table fits at 390.
        { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="name" value={value} none={NONE} /> },
      ]}
    />
  );
}

function Errors({ errors }: { errors: readonly ErrorDetail[] }) {
  if (errors.length === 0) return <EmptyRecordList title="Errors" none="No errors" />;
  return (
    <Table
      variant="embedded"
      ariaLabels={{ tableLabel: 'Update errors' }}
      header={<Box variant="h4">Errors</Box>}
      items={errors}
      wrapLines
      columnDefinitions={[
        {
          id: 'code',
          header: 'Code',
          isRowHeader: true,
          cell: ({ errorCode }) => <ValueText kind="fixed" value={errorCode} none={NONE} />,
        },
        {
          id: 'message',
          header: 'Message',
          cell: ({ errorMessage }) => <ValueText kind="text" value={errorMessage} none={NONE} />,
        },
        {
          id: 'resources',
          header: 'Resources',
          cell: ({ resourceIds }) =>
            resourceIds?.length
              ? resourceIds.map((id, index) => (
                  <div key={index}>
                    <ValueText kind="address" value={id} />
                  </div>
                ))
              : NONE,
        },
      ]}
    />
  );
}

export function CancellationFields({ cancellation }: { cancellation: Cancellation }) {
  return (
    <KeyValuePairs
      columns={2}
      minColumnWidth={200}
      items={[
        { label: 'Cancellation status', value: <StatusText status={cancellation.status} typeOf={updateStatusType} /> },
        { label: 'Cancellation reason', value: <ValueText kind="text" value={cancellation.reason} none={NONE} /> },
      ]}
    />
  );
}

/** One update as returned. A list the emulator left out is not shown as an empty one. */
export function UpdateFields({ update }: { update: UpdateRecord }) {
  return (
    <SpaceBetween size="m">
      <KeyValuePairs
        {...IDENTITY_COLUMNS}
        items={[
          { label: 'Update ID', value: <CopyValue label="Update ID" kind="name" value={update.id} /> },
          { label: 'Type', value: <ValueText kind="fixed" value={update.type} none={NONE} /> },
          { label: 'Status', value: <StatusText status={update.status} typeOf={updateStatusType} /> },
          { label: 'Created', value: <DateText date={update.createdAt} /> },
        ]}
      />
      {update.params !== undefined && <Parameters params={update.params} />}
      {update.errors !== undefined && <Errors errors={update.errors} />}
    </SpaceBetween>
  );
}
