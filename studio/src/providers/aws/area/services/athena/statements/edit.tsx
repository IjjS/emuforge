import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { DocumentField } from '../../../components/document-field';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { itemPath, PREPARED_STATEMENTS_PATH } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { useAthenaPage } from '../shared/visit';
import { AddressedStatement, StatementReadFailure } from './address';
import { useStatement, useUpdateStatement } from './queries';
import type { StatementDetail, StatementId, StatementInput } from './requests';
import { NO_SQL, SQL_HELP, StatementForm } from './statement-form';

const KEEP_DESCRIPTION = 'Keep the current description or enter a replacement.';

/** A text field turns every line break into `\n`, so a text put back as it was is the saved one again, breaks and all. */
function keepSaved(entered: string, saved: string): string {
  const breaks = (text: string) => text.replace(/\r\n?/g, '\n');
  return breaks(entered) === breaks(saved) ? saved : entered;
}

function EditForm({ id, saved }: { id: StatementId; saved: StatementDetail }) {
  const { visit } = useAthenaPage();
  const write = useUpdateStatement();
  const savedSql = saved.QueryStatement ?? '';
  const savedDescription = saved.Description ?? '';
  const [sql, setSql] = useState(savedSql);
  const [description, setDescription] = useState(savedDescription);

  const described = description !== savedDescription;
  const cleared = described && description === '';
  const changed = described || sql !== savedSql;
  const input: StatementInput | undefined =
    sql !== '' && !cleared ? { ...id, QueryStatement: sql, ...(described && { Description: description }) } : undefined;
  const detail = itemPath(PREPARED_STATEMENTS_PATH, id.StatementName, id.WorkGroup);

  function handleSend(sent: StatementInput) {
    write.submit(sent, () =>
      visit.leave(detail, [
        {
          type: 'success',
          content: (
            <>
              Prepared statement <NameText name={id.StatementName} /> updated.
            </>
          ),
        },
      ]),
    );
  }

  return (
    <StatementForm
      action="Update"
      submitLabel="Save changes"
      write={write}
      dirty={changed}
      input={input}
      disabled={!changed}
      onSend={handleSend}
      cancelTo={detail}
    >
      {() => (
        <SpaceBetween size="l">
          <KeyValuePairs
            columns={2}
            minColumnWidth={260}
            items={[
              { label: 'Statement name', value: <NameText name={id.StatementName} /> },
              { label: 'Work group', value: <NameText name={id.WorkGroup} /> },
            ]}
          />
          <DocumentField
            label="SQL"
            description={SQL_HELP}
            errorText={sql === '' ? NO_SQL : undefined}
            value={sql}
            onChange={(text) => setSql(keepSaved(text, savedSql))}
            disabled={write.pending}
            rows={10}
          />
          <DocumentField
            label={savedDescription === '' ? 'Description - optional' : 'Description'}
            description={savedDescription === '' ? undefined : KEEP_DESCRIPTION}
            errorText={cleared ? 'A saved description cannot be cleared.' : undefined}
            value={description}
            onChange={(text) => setDescription(keepSaved(text, savedDescription))}
            disabled={write.pending}
            rows={3}
          />
        </SpaceBetween>
      )}
    </StatementForm>
  );
}

function EditView({ id }: { id: StatementId }) {
  // The form keeps what it opened with, whatever a later read answers.
  const [saved, setSaved] = useState<StatementDetail>();
  const { value, failure, refresh } = useStatement(id, saved === undefined);
  if (saved === undefined && value !== undefined) setSaved(value);

  return (
    <ContentLayout
      header={
        <Header variant="h1">
          Edit prepared statement <NameText name={id.StatementName} />
        </Header>
      }
    >
      {saved !== undefined ? (
        <EditForm id={id} saved={saved} />
      ) : (
        <Container>
          {failure === undefined ? (
            <StatusIndicator type="loading">Loading prepared statement…</StatusIndicator>
          ) : (
            <StatementReadFailure statement={id} failure={failure} onRetry={refresh} />
          )}
        </Container>
      )}
    </ContentLayout>
  );
}

export function EditPreparedStatementPage({ connection, params }: ScreenPageProps) {
  useShowsResources('prepared statements');
  return (
    <AthenaVisit connection={connection}>
      <AddressedStatement params={params}>{(id) => <EditView id={id} />}</AddressedStatement>
    </AthenaVisit>
  );
}
