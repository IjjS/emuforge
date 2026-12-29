import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import { CopyValue } from '../../../components/copy-value';
import { DiscardDialog } from '../../../components/discard-dialog';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { useLoadedPageTitle } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { itemPath, NAMED_QUERIES_PATH, workGroupFrom } from '../paths';
import { useAthenaPage } from '../shared/visit';
import { hasErrors, NO_ERRORS, sameText, textErrors, type QueryText } from './draft';
import { QueryPage, QueryPending } from './page-parts';
import { useNamedQuery, useUpdateNamedQuery } from './queries';
import type { NamedQueryDetail } from './requests';
import { QueryTextFields, type QueryTextFieldsRef } from './text-fields';
import { EDIT_NAMED_QUERY_TITLE, namedQueryTitle } from './titles';
import { unavailableReason } from './unavailable';
import { WriteForm } from './write-form';

const NONE = 'No value returned';

interface Editing {
  query: NamedQueryDetail;
  start: QueryText;
  text: QueryText;
}

function open(query: NamedQueryDetail): Editing {
  const start = { name: query.name ?? '', description: query.description ?? '', sql: query.sql ?? '' };
  return { query, start, text: start };
}

/** The form keeps what it opened with until "Refresh" opens it again from a new read. */
function EditNamedQuery({ id }: { id: string }) {
  const [address] = useSearchParams();
  const { visit } = useAthenaPage();
  const read = useNamedQuery(id);
  const { value } = read;
  const update = useUpdateNamedQuery();
  const [editing, setEditing] = useState<Editing>();
  /** The answer that "Refresh" left behind. It is still there until the new read starts. */
  const [left, setLeft] = useState<NamedQueryDetail>();
  const [askDiscard, setAskDiscard] = useState(false);
  const textFields = useRef<QueryTextFieldsRef>(null);
  if (editing === undefined && value !== undefined && value !== left) setEditing(open(value));
  const subject = editing && namedQueryTitle(id, editing.query.name);
  useLoadedPageTitle(subject && `${EDIT_NAMED_QUERY_TITLE} ${subject}`);

  const cannotRead = unavailableReason(read.failure);
  const changed = editing !== undefined && !sameText(editing.text, editing.start);

  function reopen() {
    setLeft(value);
    setEditing(undefined);
    update.clear();
    read.refresh();
  }

  function form({ query, start, text }: Editing) {
    const errors = textErrors(text);
    const detail = itemPath(NAMED_QUERIES_PATH, id, query.workGroup ?? workGroupFrom(address));
    return (
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Fixed when it was created</Header>}>
          <KeyValuePairs
            columns={3}
            minColumnWidth={260}
            items={[
              { label: 'Query ID', value: <CopyValue label="Query ID" value={id} kind="name" /> },
              { label: 'Work group', value: <NameText name={query.workGroup} none={NONE} /> },
              { label: 'Database', value: <NameText name={query.database} none={NONE} /> },
            ]}
          />
        </Container>
        <WriteForm
          submitLabel="Save changes"
          action="Update named query"
          pendingText="Saving changes"
          unsure="The changes may have been saved. Saving them again does no harm."
          invalid={hasErrors(errors)}
          changed={changed}
          blocked={changed ? undefined : 'No changes to save.'}
          write={update}
          leaveTo={detail}
          onInvalid={() => textFields.current?.focusInvalid()}
          onSubmit={() =>
            update.submit(
              {
                id,
                name: text.name,
                sql: text.sql,
                ...(text.description !== start.description && { description: text.description }),
              },
              () => visit.leave(detail, [{ type: 'success', content: `Named query ${id} updated.` }]),
            )
          }
        >
          {(showErrors) => (
            <Container header={<Header variant="h2">Query</Header>}>
              <QueryTextFields
                ref={textFields}
                start={start}
                text={text}
                errors={showErrors ? errors : NO_ERRORS}
                onChange={(next) => setEditing({ query, start, text: next })}
              />
            </Container>
          )}
        </WriteForm>
      </SpaceBetween>
    );
  }

  return (
    <>
      <SpaceBetween size="l">
        <Header
          variant="h1"
          actions={
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              loading={editing === undefined && read.reading}
              loadingText=""
              disabled={update.pending || cannotRead !== undefined}
              disabledReason={cannotRead}
              onClick={() => {
                if (changed) setAskDiscard(true);
                else reopen();
              }}
            />
          }
        >
          {subject ? `${EDIT_NAMED_QUERY_TITLE} ${nameIdentity(subject)}` : EDIT_NAMED_QUERY_TITLE}
        </Header>
        {editing === undefined ? <QueryPending failure={read.failure} refresh={read.refresh} /> : form(editing)}
      </SpaceBetween>
      <DiscardDialog
        visible={askDiscard}
        onAnswer={(answer) => {
          setAskDiscard(false);
          if (answer === 'discard') reopen();
        }}
      />
    </>
  );
}

export function EditNamedQueryPage(props: ScreenPageProps) {
  return (
    <QueryPage {...props} title={EDIT_NAMED_QUERY_TITLE}>
      {(id) => <EditNamedQuery id={id} />}
    </QueryPage>
  );
}
