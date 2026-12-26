import Box from '@cloudscape-design/components/box';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import type { TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { CLUSTERS_PATH } from '../contracts';
import type { EksRead } from '../queries';
import type { RecordRead } from '../requests/client';
import { EksReadFailure } from '../requests/read-failure';

/** What stands in the place of a value the emulator did not return. */
export const NONE = '–';

export function DateText({ date }: { date: Date | undefined }) {
  return <ValueText kind="fixed" value={date && creationDateText(date)} none={NONE} />;
}

/** A status as returned, with the indicator `typeOf` gives it. */
export function StatusText<Status extends string>({
  status,
  typeOf,
}: {
  status: Status | undefined;
  typeOf: (status: Status) => StatusIndicatorProps.Type;
}) {
  return status ? <StatusIndicator type={typeOf(status)}>{status}</StatusIndicator> : <>{NONE}</>;
}

/** Previous and Next over the pages a list has tokens for, once there is more than one. */
export function ListPagination<T>({ listing, of }: { listing: TokenListing<T>; of: string }) {
  if (listing.pagesCount <= 1 && !listing.openEnd) return null;
  return (
    <Pagination
      currentPageIndex={listing.currentPage}
      pagesCount={listing.pagesCount}
      openEnd={listing.openEnd}
      onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
      ariaLabels={{
        paginationLabel: `Pages of ${of}`,
        nextPageLabel: `Next page of ${of}`,
        previousPageLabel: `Previous page of ${of}`,
        pageLabel: (page) => `Page ${String(page)} of ${of}`,
      }}
    />
  );
}

/** What a list's table shows without rows: why its read failed, or that it holds none. */
export function EmptyList<T>({
  listing,
  connection,
  things,
  resource,
  none,
}: {
  listing: TokenListing<T>;
  connection: AreaConnection;
  things: string;
  resource: string;
  none: string;
}) {
  if (listing.failure !== undefined) {
    return (
      <EksReadFailure failure={listing.failure} connection={connection} resource={resource} onRetry={listing.refresh} />
    );
  }
  return <Box textAlign="center">{listing.pastEnd ? `No ${things} on this page` : none}</Box>;
}

/** One record in its place: loading, failed with Retry, missing, or as `children` shows it. */
export function RecordState<T, Missing extends string>({
  read,
  connection,
  resource,
  clusterName,
  missing,
  children,
}: {
  read: EksRead<RecordRead<T, Missing>>;
  connection: AreaConnection;
  resource: string;
  clusterName: string;
  /** What is said when the record itself is missing and not its cluster. */
  missing: ReactNode;
  children: (value: T) => ReactNode;
}) {
  const follow = useFollow();
  if (read.failure !== undefined) {
    return <EksReadFailure failure={read.failure} connection={connection} resource={resource} onRetry={read.refresh} />;
  }
  if (read.value === undefined) return <StatusIndicator type="loading">{`Loading ${resource}`}</StatusIndicator>;
  if (read.value.found) return <>{children(read.value.value)}</>;
  if (read.value.missing !== 'cluster') return <Box>{missing}</Box>;
  return (
    <SpaceBetween size="xs">
      <Box>
        Cluster <NameText name={clusterName} /> was not found.
      </Box>
      <Link href={CLUSTERS_PATH} onFollow={follow}>
        Back to clusters
      </Link>
    </SpaceBetween>
  );
}
