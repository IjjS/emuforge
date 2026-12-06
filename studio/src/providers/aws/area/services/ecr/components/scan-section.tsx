import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { scanStatusText, severityText } from '../image-format';
import { useScan } from '../image-page-queries';
import {
  DESCRIBE_IMAGE_SCAN_FINDINGS,
  START_IMAGE_SCAN,
  isScanRunning,
  type ScanFinding,
  type ScanRead,
} from '../scan-api';

interface ImageSectionProps {
  connection: AreaConnection;
  name: string;
  digest: string;
}

interface ScanSectionProps extends ImageSectionProps {
  findingsRevision: number;
  starting: boolean;
  unavailable: boolean;
  onStart: () => void;
}

type Scan = Extract<ScanRead, { kind: 'scan' }>;

const FINDING_COLUMNS: TableProps.ColumnDefinition<ScanFinding>[] = [
  {
    id: 'name',
    header: 'Name',
    isRowHeader: true,
    cell: ({ name }) => <ValueText kind="name" value={name} none="-" />,
  },
  {
    id: 'severity',
    header: 'Severity',
    cell: ({ severity }) => <ValueText kind="fixed" value={severityText(severity)} />,
  },
  {
    id: 'package',
    header: 'Package',
    cell: ({ attributes }) =>
      attributes.length === 0 ? (
        '-'
      ) : (
        <SpaceBetween size="xxxs">
          {attributes.map(({ key, value }, index) => (
            <div key={index}>
              <ValueText kind="name" value={key} />: <ValueText kind="text" value={value} />
            </div>
          ))}
        </SpaceBetween>
      ),
  },
  {
    id: 'description',
    header: 'Description',
    cell: ({ description }) => <ValueText kind="text" value={description} none="-" />,
  },
  { id: 'uri', header: 'URI', cell: ({ uri }) => <ValueText kind="address" value={uri} none="-" /> },
];

function Findings({ connection, name, digest, first }: ImageSectionProps & { first: Scan }) {
  const [position, setPosition] = useState<{ page: number; tokens: string[] }>({ page: 1, tokens: [] });
  const { page, tokens } = position;
  const token = tokens[page - 2];
  const read = useScan(connection.engineOrigin, token === undefined ? undefined : name, digest, token);
  const data = token === undefined ? first : read.data?.kind === 'scan' ? read.data : undefined;
  const failure = read.isError
    ? readFailureState(failureOf(read.error, DESCRIBE_IMAGE_SCAN_FINDINGS), connection, 'scan')
    : undefined;
  const failureText = failure?.firstText;
  const [announcement, announce] = useAnnouncer();

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  function handlePage(nextPage: number) {
    if (nextPage <= page) {
      setPosition({ page: nextPage, tokens });
    } else if (data?.next !== undefined && nextPage === page + 1) {
      setPosition({ page: nextPage, tokens: [...tokens.slice(0, page - 1), data.next] });
    }
  }

  const loading = token !== undefined && read.isPending;
  return (
    <>
      <Table
        variant="embedded"
        ariaLabels={{ tableLabel: 'Findings' }}
        items={failure ? [] : (data?.findings ?? [])}
        columnDefinitions={FINDING_COLUMNS}
        wrapLines
        loading={loading}
        loadingText="Loading scan"
        empty={
          failure ? (
            <ReadFailure state={failure} onRetry={() => void read.refetch()} />
          ) : (
            <Box textAlign="center" variant="strong">
              No findings
            </Box>
          )
        }
        pagination={
          (page > 1 || data?.next !== undefined) && (
            <Pagination
              currentPageIndex={page}
              pagesCount={page}
              openEnd={!failure && data?.next !== undefined}
              disabled={loading}
              onChange={({ detail }) => handlePage(detail.currentPageIndex)}
              ariaLabels={{
                nextPageLabel: 'Next findings page',
                previousPageLabel: 'Previous findings page',
                pageLabel: (index) => `Findings page ${index}`,
              }}
            />
          )
        }
      />
      {announcement}
    </>
  );
}

export function ScanSection({
  connection,
  name,
  digest,
  findingsRevision,
  starting,
  unavailable,
  onStart,
}: ScanSectionProps) {
  const read = useScan(connection.engineOrigin, name, digest, undefined);
  const failure = read.isError
    ? readFailureState(failureOf(read.error, DESCRIBE_IMAGE_SCAN_FINDINGS), connection, 'scan')
    : undefined;
  const failureText = failure?.firstText;
  const [announcement, announce] = useAnnouncer();
  const scan = read.data?.kind === 'scan' ? read.data : undefined;
  const status = scan?.status.kind === 'known' ? scan.status.value : undefined;
  const running = scan !== undefined && isScanRunning(scan.status);
  const complete = status === 'COMPLETE';
  const indicator = running ? 'in-progress' : complete ? 'success' : status === 'FAILED' ? 'error' : 'info';

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <Button
              loading={starting}
              disabled={unavailable || connection.engineOrigin === undefined}
              disabledReason={unavailable ? `${START_IMAGE_SCAN} is not implemented by the emulator.` : undefined}
              onClick={onStart}
            >
              Start scan
            </Button>
          }
        >
          Scan
        </Header>
      }
    >
      {failure ? (
        <ReadFailure state={failure} onRetry={() => void read.refetch()} />
      ) : scan !== undefined ? (
        <SpaceBetween size="m">
          <KeyValuePairs
            columns={2}
            items={[
              {
                label: 'Status',
                value: <StatusIndicator type={indicator}>{scanStatusText(scan.status)}</StatusIndicator>,
              },
              { label: 'Description', value: <ValueText kind="text" value={scan.description} none="-" /> },
              { label: 'Completed', value: <ValueText kind="fixed" value={creationDateText(scan.completedAt)} /> },
              {
                label: 'Findings by severity',
                value:
                  scan.counts.length === 0 ? (
                    '-'
                  ) : (
                    <SpaceBetween size="xxxs">
                      {scan.counts.map(({ severity, count }) => (
                        <div key={severity.value}>
                          {severityText(severity)}: {count}
                        </div>
                      ))}
                    </SpaceBetween>
                  ),
              },
            ]}
          />
          {running && <Box>Scan in progress</Box>}
          {complete && (
            <Findings key={findingsRevision} connection={connection} name={name} digest={digest} first={scan} />
          )}
        </SpaceBetween>
      ) : (
        <Box textAlign="center">
          {read.data?.kind === 'none' ? 'No scan' : <StatusIndicator type="loading">Loading scan</StatusIndicator>}
        </Box>
      )}
      {announcement}
    </Container>
  );
}
