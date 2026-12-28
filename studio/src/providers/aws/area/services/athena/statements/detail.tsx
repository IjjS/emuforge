import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { unavailableReason } from '../executions/unavailable';
import { editPath, itemPath, listPath, PREPARED_STATEMENTS_PATH, WORK_GROUPS_PATH } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { useAthenaPage } from '../shared/visit';
import { AddressedStatement, StatementReadFailure } from './address';
import { useDeleteStatement, useStatement } from './queries';
import { executeCommand, type StatementDetail, type StatementId } from './requests';
import { WriteFailure } from './write-failure';

const NO_VALUE = 'No value returned';
const PRESERVED = { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } } as const;

function StatementFields({ statement, workGroup }: { statement: StatementDetail; workGroup: string }) {
  const follow = useFollow();
  const { StatementName, Description, LastModifiedTime } = statement;
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={2}
        minColumnWidth={260}
        items={[
          { label: 'Name', value: <CopyValue label="Name" kind="name" value={StatementName} /> },
          {
            label: 'Work group',
            value: (
              <Link href={itemPath(WORK_GROUPS_PATH, workGroup)} onFollow={follow}>
                <NameText name={workGroup} />
              </Link>
            ),
          },
          {
            label: 'Last modified',
            value: LastModifiedTime ? <ValueText kind="fixed" value={creationDateText(LastModifiedTime)} /> : NO_VALUE,
          },
          {
            label: 'Description',
            value: Description ? (
              <Box variant="span" nativeAttributes={PRESERVED}>
                {Description}
              </Box>
            ) : (
              NO_VALUE
            ),
          },
        ]}
      />
    </Container>
  );
}

function StatementSql({ sql }: { sql: string | undefined }) {
  const [shown, setShown] = useState(false);
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="Saved as entered. It is not run when saved."
          actions={
            <Button ariaExpanded={shown} onClick={() => setShown(!shown)}>
              {shown ? 'Hide SQL' : 'Show SQL'}
            </Button>
          }
        >
          SQL
        </Header>
      }
    >
      {!shown && <Box color="text-body-secondary">Hidden until you show it.</Box>}
      {shown &&
        (sql ? (
          <Box variant="code" nativeAttributes={PRESERVED}>
            {sql}
          </Box>
        ) : (
          NO_VALUE
        ))}
    </Container>
  );
}

function StatementView({ id }: { id: StatementId }) {
  const { StatementName, WorkGroup } = id;
  const { visit } = useAthenaPage();
  const follow = useFollow();
  const { value: statement, failure, refresh } = useStatement(id);
  const removal = useDeleteStatement();
  const [confirming, setConfirming] = useState(false);
  const cannotRead = unavailableReason(failure);
  const unavailable = removal.failure?.kind === 'not-implemented';
  const refusal = removal.failure && <WriteFailure failure={removal.failure} action="Delete" />;

  function handleDelete() {
    removal.submit(id, () => {
      setConfirming(false);
      visit.leave(listPath(PREPARED_STATEMENTS_PATH, WorkGroup), [
        {
          type: 'success',
          content: (
            <>
              Prepared statement <NameText name={StatementName} /> deleted.
            </>
          ),
        },
      ]);
    });
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={refresh}
                disabled={cannotRead !== undefined}
                disabledReason={cannotRead}
              />
              {/* One child each: a fragment would count as one, and its buttons would touch. */}
              {statement !== undefined && (
                <Button
                  onClick={() => {
                    // Kept for a dialog opened again only while it says that the emulator cannot delete.
                    if (!unavailable) removal.clear();
                    setConfirming(true);
                  }}
                >
                  Delete
                </Button>
              )}
              {statement !== undefined && (
                <Button href={editPath(PREPARED_STATEMENTS_PATH, StatementName, WorkGroup)} onFollow={follow}>
                  Edit
                </Button>
              )}
              {statement !== undefined && (
                <Button
                  variant="primary"
                  onClick={() =>
                    visit.openInEditor({
                      kind: 'statement',
                      workGroup: WorkGroup,
                      sql: executeCommand(statement.StatementName),
                      definition: statement.QueryStatement,
                    })
                  }
                >
                  Open in query editor
                </Button>
              )}
            </SpaceBetween>
          }
        >
          <NameText name={StatementName} />
        </Header>
      }
    >
      {statement !== undefined ? (
        <SpaceBetween size="l">
          <StatementFields statement={statement} workGroup={WorkGroup} />
          <StatementSql sql={statement.QueryStatement} />
        </SpaceBetween>
      ) : (
        <Container>
          {failure === undefined ? (
            <StatusIndicator type="loading">Loading prepared statement…</StatusIndicator>
          ) : (
            <StatementReadFailure statement={id} failure={failure} onRetry={refresh} />
          )}
        </Container>
      )}
      <ConfirmNameDialog
        visible={confirming}
        header={
          <>
            Delete prepared statement <NameText name={StatementName} /> from the local emulator?
          </>
        }
        body={
          <>
            This removes the statement and its SQL from work group <NameText name={WorkGroup} />. It cannot be undone.
          </>
        }
        label={`Type ${nameIdentity(StatementName)} to confirm.`}
        name={StatementName}
        action="Delete"
        pending={removal.pending}
        pendingText="Deleting…"
        unavailable={unavailable ? refusal : undefined}
        feedback={unavailable ? undefined : refusal}
        onConfirm={handleDelete}
        onDismiss={() => setConfirming(false)}
      />
    </ContentLayout>
  );
}

export function PreparedStatementPage({ connection, params }: ScreenPageProps) {
  useShowsResources('prepared statements');
  return (
    <AthenaVisit connection={connection}>
      <AddressedStatement params={params}>{(id) => <StatementView id={id} />}</AddressedStatement>
    </AthenaVisit>
  );
}
