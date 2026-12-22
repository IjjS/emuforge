import type { Repository } from '@aws-sdk/client-ecr';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import { ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeleteRepositoryDialog } from '../components/delete-repository-dialog';
import { encryptionText, scanOnPushText, tagMutabilityText } from '../format';
import { CREATE_REPOSITORY_PATH, editRepositoryPath, repositoryPath } from '../paths';
import { useRepositoriesListing } from '../queries';
import { REGISTRY_SETTINGS_PATH } from '../registry-paths';

const TITLE = 'Repositories';
const CREATE_LABEL = 'Create repository';
const SELECT_FIRST = 'Select a repository.';
const OVERFLOW_HINT = 'Scroll sideways for more columns.';

export function RepositoriesPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('repositories');
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const listing = useRepositoriesListing(connection.engineOrigin);
  const tableSection = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const hasRows = listing.items !== undefined && listing.items.length > 0;
  const showOverflow = hasRows && overflows;
  const [announcement, announce] = useAnnouncer();
  const [selectedName, setSelectedName] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<string>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);

  const selected = listing.items?.find((repository) => repository.repositoryName === selectedName);
  const name = selected?.repositoryName;
  const uri = selected?.repositoryUri;
  const failure = listing.failure && readFailureState(listing.failure, connection, 'repository list');
  const failureText = failure?.firstText;

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  useEffect(() => {
    const table = tableSection.current?.querySelector('table');
    const scrollPane = table?.parentElement;
    if (!hasRows || !table || !scrollPane) {
      return;
    }
    const measure = () => setOverflows(scrollPane.scrollWidth > scrollPane.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(scrollPane);
    return () => observer.disconnect();
  }, [hasRows]);

  function handleRefresh() {
    setSelectedName(undefined);
    listing.refresh();
  }

  async function handleCopyUri() {
    if (uri === undefined) return;
    try {
      await navigator.clipboard.writeText(uri);
      flash.show([{ type: 'success', content: 'URI copied' }]);
    } catch {
      flash.show([{ type: 'error', content: 'URI could not be copied' }]);
    }
  }

  function handleDeleted(deletedName: string) {
    setDeleteTarget(undefined);
    setSelectedName(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            Repository <ValueText kind="name" value={deletedName} /> deleted.
          </>
        ),
      },
    ]);
    listing.goToPage(1);
  }

  const columns: TableProps.ColumnDefinition<Repository>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '28ch',
      cell: ({ repositoryName }) =>
        repositoryName === undefined ? (
          '-'
        ) : (
          <Link href={repositoryPath(repositoryName)} onFollow={handleFollow}>
            <ValueText kind="name" value={repositoryName} />
          </Link>
        ),
    },
    {
      id: 'uri',
      header: 'URI',
      minWidth: '24ch',
      cell: ({ repositoryUri }) => <ValueText kind="address" value={repositoryUri ?? '-'} />,
    },
    {
      id: 'created',
      header: 'Created',
      cell: ({ createdAt }) => <ValueText kind="fixed" value={creationDateText(createdAt)} />,
    },
    {
      id: 'mutability',
      header: 'Tag mutability',
      cell: ({ imageTagMutability }) => <ValueText kind="fixed" value={tagMutabilityText(imageTagMutability)} />,
    },
    {
      id: 'scan',
      header: 'Scan on push',
      cell: ({ imageScanningConfiguration }) => (
        <ValueText kind="fixed" value={scanOnPushText(imageScanningConfiguration?.scanOnPush)} />
      ),
    },
    {
      id: 'encryption',
      header: 'Encryption',
      cell: ({ encryptionConfiguration }) => (
        <ValueText kind="fixed" value={encryptionText(encryptionConfiguration?.encryptionType)} />
      ),
    },
  ];

  return (
    <>
      <div ref={tableSection}>
        <Table
          variant="full-page"
          items={listing.items ?? []}
          trackBy="repositoryName"
          columnDefinitions={columns}
          stickyColumns={{ first: 1 }}
          selectionType="single"
          selectedItems={selected === undefined ? [] : [selected]}
          onSelectionChange={({ detail }) => setSelectedName(detail.selectedItems[0]?.repositoryName)}
          isItemDisabled={({ repositoryName }) => repositoryName === undefined}
          ariaLabels={{
            tableLabel: showOverflow ? `${TITLE}. ${OVERFLOW_HINT}` : TITLE,
            selectionGroupLabel: 'Repository selection',
            itemSelectionLabel: (_, repository) => repository.repositoryName ?? 'Unnamed repository',
          }}
          wrapLines
          loading={listing.loading}
          loadingText="Loading repositories"
          header={
            <Header
              variant="awsui-h1-sticky"
              description={showOverflow ? OVERFLOW_HINT : undefined}
              counter={listing.items === undefined ? undefined : `(${String(listing.items.length)})`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button href={REGISTRY_SETTINGS_PATH} onFollow={handleFollow}>
                    Registry settings
                  </Button>
                  <Button ariaLabel="Refresh" iconName="refresh" onClick={handleRefresh} />
                  <Button
                    disabled={uri === undefined}
                    disabledReason={name === undefined ? SELECT_FIRST : 'This repository has no URI.'}
                    onClick={() => void handleCopyUri()}
                  >
                    Copy URI
                  </Button>
                  <Button
                    disabled={name === undefined}
                    disabledReason={SELECT_FIRST}
                    {...(name === undefined ? {} : { href: editRepositoryPath(name) })}
                    onFollow={handleFollow}
                  >
                    Edit
                  </Button>
                  <Button
                    disabled={name === undefined || deleteUnavailable}
                    disabledReason={
                      deleteUnavailable ? 'DeleteRepository is not implemented by the emulator.' : SELECT_FIRST
                    }
                    onClick={() => setDeleteTarget(name)}
                  >
                    Delete
                  </Button>
                  <Button variant="primary" href={CREATE_REPOSITORY_PATH} onFollow={handleFollow}>
                    {CREATE_LABEL}
                  </Button>
                </SpaceBetween>
              }
            >
              {TITLE}
            </Header>
          }
          pagination={
            <Pagination
              currentPageIndex={listing.currentPage}
              pagesCount={listing.pagesCount}
              openEnd={listing.openEnd}
              disabled={listing.loading}
              ariaLabels={{
                nextPageLabel: 'Next page',
                previousPageLabel: 'Previous page',
                pageLabel: (page) => `Page ${String(page)}`,
              }}
              onChange={({ detail }) => {
                setSelectedName(undefined);
                listing.goToPage(detail.currentPageIndex);
              }}
            />
          }
          empty={
            failure ? (
              <ReadFailure state={failure} onRetry={handleRefresh} />
            ) : (
              <Box textAlign="center">
                <SpaceBetween size="s">
                  <Box variant="strong">{listing.pastEnd ? 'No more repositories' : 'No repositories'}</Box>
                  {!listing.pastEnd && (
                    <Button href={CREATE_REPOSITORY_PATH} onFollow={handleFollow}>
                      {CREATE_LABEL}
                    </Button>
                  )}
                </SpaceBetween>
              </Box>
            )
          }
        />
      </div>
      {connection.engineOrigin !== undefined && deleteTarget !== undefined && (
        <DeleteRepositoryDialog
          endpoint={connection.engineOrigin}
          name={deleteTarget}
          onDeleted={handleDeleted}
          onUnavailable={() => setDeleteUnavailable(true)}
          onDismiss={() => setDeleteTarget(undefined)}
        />
      )}
      {announcement}
    </>
  );
}
