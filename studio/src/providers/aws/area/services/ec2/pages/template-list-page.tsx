import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import { actionFailureItem, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { Ec2ReadButton, Ec2ReadFailure } from '../components/ec2-read-action';
import { unavailableRead } from '../components/ec2-read-unavailable';
import { TemplateDeleteDialog } from '../components/template-list-delete-dialog';
import { NONE } from '../format';
import { TEMPLATE_LIST_OPERATIONS, type LaunchTemplate } from '../template-list-api';
import {
  CREATE_TEMPLATE_PATH,
  CREATE_TEMPLATE_TITLE,
  DELETE_TEMPLATE_TITLE,
  TEMPLATES_TITLE,
  TEMPLATES_WORD,
} from '../template-list-format';
import { useDeleteTemplate, useTemplateListing } from '../template-list-queries';

const SELECT_ONE = 'Select one launch template.';
const DELETE_UNAVAILABLE = `Not implemented by the emulator (${TEMPLATE_LIST_OPERATIONS.deleteLaunchTemplate}).`;

function versionText(version: number | undefined): string | undefined {
  return version === undefined ? undefined : String(version);
}

const COLUMNS: TableProps.ColumnDefinition<LaunchTemplate>[] = [
  {
    id: 'id',
    header: 'Launch template ID',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ id }) => <ValueText kind="name" value={id} />,
  },
  { id: 'name', header: 'Name', minWidth: '24ch', cell: ({ name }) => <NameText name={name} none={NONE} /> },
  {
    id: 'default-version',
    header: 'Default version',
    cell: ({ defaultVersion }) => <ValueText kind="fixed" value={versionText(defaultVersion)} none={NONE} />,
  },
  {
    id: 'latest-version',
    header: 'Latest version',
    cell: ({ latestVersion }) => <ValueText kind="fixed" value={versionText(latestVersion)} none={NONE} />,
  },
  {
    id: 'created',
    header: 'Created',
    cell: ({ createdAt }) => <ValueText kind="fixed" value={creationDateText(createdAt)} />,
  },
  {
    id: 'tags',
    header: 'Tags',
    minWidth: '20ch',
    cell: ({ tags }) =>
      tags.length === 0 ? (
        NONE
      ) : (
        <SpaceBetween size="xxs">
          {tags.map(({ key, value }) => (
            <Box key={key}>
              <ValueText kind="name" value={key} />: <ValueText kind="text" value={value} />
            </Box>
          ))}
        </SpaceBetween>
      ),
  },
];

/**
 * `/aws/ec2/launch-templates`: every launch template of the emulator, a page at a time, and the deletion of the one
 * selected. A list that failed, or was shown while the connection was down, is read again once it is connected. A read
 * answered with 501 is asked for again only after a lost connection.
 */
export function TemplateListPage({ connection }: ScreenPageProps) {
  useShowsResources(TEMPLATES_WORD);
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const engineOrigin = connection.engineOrigin;
  const listing = useTemplateListing(engineOrigin);
  const remove = useDeleteTemplate(engineOrigin);
  const { items, refresh } = listing;

  const [selectedId, setSelectedId] = useState<string>();
  const [deleteFor, setDeleteFor] = useState<LaunchTemplate>();
  const [deleting, setDeleting] = useState(false);
  const [refusal, setRefusal] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);

  const failure = listing.failure && readFailureState(listing.failure, connection, 'launch template list');
  const unreadable = unavailableRead(listing.failure) !== undefined;

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureLine = failure?.firstText;
  const [seenFailureLine, setSeenFailureLine] = useState<string>();
  const connected = connection.result?.kind === 'connected';
  const [seenConnected, setSeenConnected] = useState(connected);
  const down = connection.result !== undefined && !connected;
  const [wasDown, setWasDown] = useState(down);
  if (down && !wasDown) {
    setWasDown(true);
  }
  if (failureLine !== seenFailureLine) {
    setSeenFailureLine(failureLine);
    if (failureLine !== undefined) announce(failureLine);
  }
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected && ((listing.failure !== undefined && !unreadable) || wasDown)) {
      setWasDown(false);
      refresh();
    }
  }

  const selected = items?.find(({ id }) => id === selectedId);

  const handleDelete = async () => {
    if (deleteFor === undefined || deleting) return;
    const { id } = deleteFor;
    const signal = pageSignal();
    setDeleting(true);
    setRefusal(undefined);
    try {
      await remove(id, signal);
      if (signal.aborted) return;
      setDeleteFor(undefined);
      setSelectedId(undefined);
      flash.show([{ type: 'success', content: `Deleted launch template ${id}.` }]);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, TEMPLATE_LIST_OPERATIONS.deleteLaunchTemplate);
      const item = actionFailureItem(reason, `Deleting launch template ${id}`, engineOrigin);
      if (reason.kind === 'not-implemented') {
        setUnavailable(true);
        setDeleteFor(undefined);
        flash.show([item]);
      } else {
        setRefusal(item);
      }
    } finally {
      if (!signal.aborted) setDeleting(false);
    }
  };

  let empty;
  if (listing.failure !== undefined && failure !== undefined) {
    empty = <Ec2ReadFailure failure={listing.failure} state={failure} onRetry={refresh} />;
  } else if (listing.pastEnd) {
    empty = (
      <Box textAlign="center" variant="strong">
        No more launch templates
      </Box>
    );
  } else {
    empty = (
      <Box textAlign="center" color="inherit">
        <Box variant="strong" color="inherit">
          No launch templates found.
        </Box>
        <Box variant="p" color="inherit">
          Save an image and settings once, then launch instances from them.
        </Box>
        <Box margin={{ top: 's' }}>
          <Button href={CREATE_TEMPLATE_PATH} onFollow={handleFollow}>
            {CREATE_TEMPLATE_TITLE}
          </Button>
        </Box>
      </Box>
    );
  }

  return (
    <>
      <Table<LaunchTemplate>
        variant="full-page"
        trackBy="id"
        items={items ?? []}
        columnDefinitions={COLUMNS}
        wrapLines
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedId(detail.selectedItems[0]?.id)}
        ariaLabels={{
          selectionGroupLabel: 'Launch template selection',
          itemSelectionLabel: (_, { id, name }) => (name === undefined ? id : `${nameIdentity(name)} (${id})`),
        }}
        loading={listing.loading}
        loadingText="Loading launch templates…"
        empty={empty}
        header={
          <Header
            variant="awsui-h1-sticky"
            description="A launch uses a template’s default version, which can be older than its latest."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Ec2ReadButton
                  iconName="refresh"
                  ariaLabel="Refresh"
                  loading={listing.loading}
                  failure={listing.failure}
                  onRead={refresh}
                />
                <Button
                  disabled={selected === undefined || unavailable}
                  disabledReason={unavailable ? DELETE_UNAVAILABLE : selected === undefined ? SELECT_ONE : undefined}
                  onClick={() => {
                    setRefusal(undefined);
                    setDeleteFor(selected);
                  }}
                >
                  {DELETE_TEMPLATE_TITLE}
                </Button>
                <Button variant="primary" href={CREATE_TEMPLATE_PATH} onFollow={handleFollow}>
                  {CREATE_TEMPLATE_TITLE}
                </Button>
              </SpaceBetween>
            }
          >
            {TEMPLATES_TITLE}
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={listing.loading || unreadable}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => {
              setSelectedId(undefined);
              listing.goToPage(detail.currentPageIndex);
            }}
          />
        }
      />
      {deleteFor !== undefined && (
        <TemplateDeleteDialog
          template={deleteFor}
          pending={deleting}
          failure={refusal}
          onConfirm={() => void handleDelete()}
          onDismiss={() => setDeleteFor(undefined)}
        />
      )}
      {announcement}
    </>
  );
}
