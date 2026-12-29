import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import { CopyValue } from '../../../components/copy-value';
import { NameText } from '../../../components/name-text';
import { useLoadedPageTitle } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { editPath, itemPath, listPath, NAMED_QUERIES_PATH, WORK_GROUPS_PATH, workGroupFrom } from '../paths';
import { useAthenaPage } from '../shared/visit';
import { DeleteQueryDialog } from './delete-dialog';
import { QueryPage, QueryPending } from './page-parts';
import { useDeleteNamedQuery, useNamedQuery } from './queries';
import type { NamedQueryDetail } from './requests';
import { namedQueryTitle } from './titles';
import { unavailableReason } from './unavailable';

const NONE = 'No value returned';

function GroupLink({ name }: { name: string }) {
  const follow = useFollow();
  return (
    <Link href={itemPath(WORK_GROUPS_PATH, name)} onFollow={follow}>
      <NameText name={name} />
    </Link>
  );
}

function QueryDetails({ query: { id, name, database, workGroup, description } }: { query: NamedQueryDetail }) {
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={3}
        minColumnWidth={260}
        items={[
          { label: 'Name', value: <NameText name={name} none={NONE} /> },
          { label: 'Query ID', value: <CopyValue label="Query ID" value={id} kind="name" /> },
          { label: 'Work group', value: workGroup ? <GroupLink name={workGroup} /> : NONE },
          { label: 'Database', value: <NameText name={database} none={NONE} /> },
          {
            label: 'Description',
            value: (
              <span style={{ whiteSpace: 'pre-wrap' }}>
                <ValueText kind="text" value={description} none={description === '' ? 'Empty' : NONE} />
              </span>
            ),
          },
        ]}
      />
    </Container>
  );
}

/** The saved SQL, closed on every visit until it is asked for. */
function SavedSql({ sql }: { sql: string | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {open && sql && (
                <CopyToClipboard
                  copyButtonText="Copy SQL"
                  textToCopy={sql}
                  copySuccessText="SQL copied"
                  copyErrorText="SQL could not be copied"
                  popoverRenderWithPortal={false}
                />
              )}
              <Button ariaExpanded={open} onClick={() => setOpen(!open)}>
                {open ? 'Hide SQL' : 'Show SQL'}
              </Button>
            </SpaceBetween>
          }
        >
          SQL
        </Header>
      }
    >
      {open ? (
        <Box variant="code" nativeAttributes={{ style: { whiteSpace: 'pre-wrap' } }}>
          <ValueText kind="text" value={sql} none={NONE} />
        </Box>
      ) : (
        <Box color="text-body-secondary">Hidden until you show it.</Box>
      )}
    </Container>
  );
}

function NamedQuery({ id }: { id: string }) {
  const follow = useFollow();
  const [address] = useSearchParams();
  const { visit } = useAthenaPage();
  const read = useNamedQuery(id);
  const { value: query, failure } = read;
  const remove = useDeleteNamedQuery();
  // What the dialog was opened for. It stays open when the query behind it can no longer be read.
  const [deleting, setDeleting] = useState<NamedQueryDetail>();
  useLoadedPageTitle(query && namedQueryTitle(id, query.name));

  const workGroup = query?.workGroup ?? workGroupFrom(address);
  const { sql, database } = query ?? {};
  const cannotDelete = unavailableReason(remove.failure);
  const cannotRead = unavailableReason(failure);
  const reading = 'The named query is not loaded.';
  const cannotOpen =
    query === undefined
      ? reading
      : sql === undefined || database === undefined || workGroup === undefined
        ? 'The emulator did not return the SQL, the database and the work group of this query.'
        : undefined;

  return (
    <>
      <SpaceBetween size="l">
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                loading={read.reading}
                loadingText={read.loading ? '' : 'Refreshing named query'}
                disabled={cannotRead !== undefined}
                disabledReason={cannotRead}
                onClick={read.refresh}
              />
              <Button
                disabled={query === undefined || cannotDelete !== undefined}
                disabledReason={query === undefined ? reading : cannotDelete}
                onClick={() => {
                  remove.clear();
                  setDeleting(query);
                }}
              >
                Delete
              </Button>
              <Button
                disabled={query === undefined}
                disabledReason={reading}
                href={editPath(NAMED_QUERIES_PATH, id, workGroup)}
                onFollow={follow}
              >
                Edit
              </Button>
              <Button
                variant="primary"
                disabled={cannotOpen !== undefined}
                disabledReason={cannotOpen}
                onClick={() => {
                  if (sql === undefined || database === undefined || workGroup === undefined) return;
                  visit.openInEditor({ kind: 'named', workGroup, sql, database });
                }}
              >
                Open in query editor
              </Button>
            </SpaceBetween>
          }
        >
          <NameText name={query?.name} none={<ValueText kind="name" value={id} />} />
        </Header>
        {query === undefined ? (
          <QueryPending failure={failure} refresh={read.refresh} />
        ) : (
          <SpaceBetween size="l">
            <QueryDetails query={query} />
            <SavedSql sql={sql} />
          </SpaceBetween>
        )}
      </SpaceBetween>
      <DeleteQueryDialog
        visible={deleting !== undefined}
        id={id}
        name={deleting?.name}
        workGroup={deleting?.workGroup}
        write={remove}
        onConfirm={() =>
          remove.submit(id, () =>
            visit.leave(listPath(NAMED_QUERIES_PATH, deleting?.workGroup ?? workGroup), [
              { type: 'success', content: `Named query ${id} deleted.` },
            ]),
          )
        }
        onDismiss={() => setDeleting(undefined)}
      />
    </>
  );
}

export function NamedQueryPage(props: ScreenPageProps) {
  return (
    <QueryPage {...props} title="Named query">
      {(id) => <NamedQuery id={id} />}
    </QueryPage>
  );
}
