import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { replicationStatusText, signingStatusText } from '../image-format';
import { useReplicationStatus, useSigningStatus } from '../image-page-queries';
import {
  DESCRIBE_IMAGE_REPLICATION_STATUS,
  DESCRIBE_IMAGE_SIGNING_STATUS,
  type ReplicationStatusRow,
  type SigningStatusRow,
} from '../image-status-api';

interface ImageSectionProps {
  connection: AreaConnection;
  name: string;
  digest: string;
}

const SIGNING_COLUMNS: TableProps.ColumnDefinition<SigningStatusRow>[] = [
  {
    id: 'profile',
    header: 'Signing profile',
    isRowHeader: true,
    cell: ({ signingProfileArn }) => <ValueText kind="address" value={signingProfileArn} none="-" />,
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ status }) => <ValueText kind="fixed" value={signingStatusText(status)} />,
  },
  {
    id: 'failureCode',
    header: 'Failure code',
    cell: ({ failureCode }) => <ValueText kind="name" value={failureCode} none="-" />,
  },
  {
    id: 'failureReason',
    header: 'Failure reason',
    cell: ({ failureReason }) => <ValueText kind="text" value={failureReason} none="-" />,
  },
];

const REPLICATION_COLUMNS: TableProps.ColumnDefinition<ReplicationStatusRow>[] = [
  {
    id: 'region',
    header: 'Region',
    isRowHeader: true,
    cell: ({ region }) => <ValueText kind="fixed" value={region} none="-" />,
  },
  {
    id: 'registry',
    header: 'Registry',
    cell: ({ registryId }) => <ValueText kind="name" value={registryId} none="-" />,
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ status }) => <ValueText kind="fixed" value={replicationStatusText(status)} />,
  },
  {
    id: 'failureCode',
    header: 'Failure code',
    cell: ({ failureCode }) => <ValueText kind="name" value={failureCode} none="-" />,
  },
];

interface StatusTableProps<T> {
  connection: AreaConnection;
  title: string;
  operation: string;
  read: UseQueryResult<T[]>;
  columns: TableProps.ColumnDefinition<T>[];
}

function StatusTable<T>({ connection, title, operation, read, columns }: StatusTableProps<T>) {
  const thing = title.toLowerCase();
  const failure = read.isError ? readFailureState(failureOf(read.error, operation), connection, thing) : undefined;
  const failureText = failure?.firstText;
  const [announcement, announce] = useAnnouncer();

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  return (
    <>
      <Table
        header={<Header variant="h2">{title}</Header>}
        ariaLabels={{ tableLabel: title }}
        columnDefinitions={columns}
        items={failure ? [] : (read.data ?? [])}
        wrapLines
        loading={read.isPending}
        loadingText={`Loading ${thing}`}
        empty={
          failure ? (
            <ReadFailure state={failure} onRetry={() => void read.refetch()} />
          ) : (
            <Box textAlign="center" variant="strong">
              No {thing}
            </Box>
          )
        }
      />
      {announcement}
    </>
  );
}

export function SigningStatusSection({ connection, name, digest }: ImageSectionProps) {
  const read = useSigningStatus(connection.engineOrigin, name, digest);
  return (
    <StatusTable
      connection={connection}
      title="Signing status"
      operation={DESCRIBE_IMAGE_SIGNING_STATUS}
      read={read}
      columns={SIGNING_COLUMNS}
    />
  );
}

export function ReplicationStatusSection({ connection, name, digest }: ImageSectionProps) {
  const read = useReplicationStatus(connection.engineOrigin, name, digest);
  return (
    <StatusTable
      connection={connection}
      title="Replication status"
      operation={DESCRIBE_IMAGE_REPLICATION_STATUS}
      read={read}
      columns={REPLICATION_COLUMNS}
    />
  );
}
