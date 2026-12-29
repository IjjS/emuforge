import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { itemPath, listPath, NAMED_QUERIES_PATH } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { DEFAULT_DATA_CATALOG, type ListedDatabase } from '../shared/catalogs';
import { databaseChoices } from '../shared/choices';
import { useWorkGroupScope, type WorkGroupScope } from '../shared/scope';
import { ScopeField } from '../shared/scope-field';
import { useAthenaPage } from '../shared/visit';
import { PRIMARY_WORK_GROUP } from '../shared/work-groups';
import { EMPTY_TEXT, hasErrors, NO_ERRORS, sameText, textErrors } from './draft';
import { useCreateNamedQuery } from './queries';
import { QueryTextFields, type QueryTextFieldsRef } from './text-fields';
import { CREATE_NAMED_QUERY_TITLE, NAMED_QUERIES } from './titles';
import { WriteForm } from './write-form';

function DatabaseField({
  selectRef,
  value,
  error,
  onChange,
}: {
  selectRef: Ref<SelectProps.Ref>;
  value: ListedDatabase | undefined;
  error: string | undefined;
  onChange: (database: ListedDatabase | undefined) => void;
}) {
  const { connection, visit } = useAthenaPage();
  return (
    <FormField
      label="Database"
      constraintText={`From the data catalog ${DEFAULT_DATA_CATALOG}. It cannot be changed later.`}
      errorText={error}
    >
      <ChoiceSelect
        selectRef={selectRef}
        source={databaseChoices(visit.endpoint, DEFAULT_DATA_CATALOG)}
        connection={connection}
        things="databases"
        none={`No databases found in ${DEFAULT_DATA_CATALOG}.`}
        placeholder="Choose a database"
        invalid={error !== undefined}
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}

/** Why the group is not settled yet, `undefined` once it is. */
function scopeBlock({ state }: WorkGroupScope): string | undefined {
  switch (state) {
    case 'listed':
      return undefined;
    case 'resolving':
      return 'The work group is loading.';
    case 'failed':
      return 'The work group could not be loaded.';
    case 'missing':
    case 'unchosen':
      return 'Choose a work group.';
  }
}

/** The draft outlives a change of group, which is a change of address and so another visit. */
function NewNamedQuery() {
  const { visit } = useAthenaPage();
  const scope = useWorkGroupScope();
  const [origin] = useState(scope.requested);
  const [text, setText] = useState(EMPTY_TEXT);
  const [database, setDatabase] = useState<ListedDatabase>();
  const create = useCreateNamedQuery();
  const databaseSelect = useRef<SelectProps.Ref>(null);
  const textFields = useRef<QueryTextFieldsRef>(null);
  const errors = textErrors(text);
  const databaseError = database === undefined ? 'Choose a database.' : undefined;
  const movedGroup = (scope.requested ?? PRIMARY_WORK_GROUP) !== (origin ?? PRIMARY_WORK_GROUP);

  function handleSubmit() {
    if (scope.state !== 'listed' || database === undefined) return;
    const workGroup = scope.group.Name;
    create.submit(
      {
        name: text.name,
        sql: text.sql,
        database: database.Name,
        workGroup,
        ...(text.description !== '' && { description: text.description }),
      },
      (id) =>
        visit.leave(itemPath(NAMED_QUERIES_PATH, id, workGroup), [
          { type: 'success', content: `Named query ${id} created.` },
        ]),
    );
  }

  return (
    <WriteForm
      submitLabel={CREATE_NAMED_QUERY_TITLE}
      action={CREATE_NAMED_QUERY_TITLE}
      pendingText="Creating named query"
      unsure="The query may have been created. Check the list of named queries before you try again."
      invalid={databaseError !== undefined || hasErrors(errors)}
      changed={movedGroup || database !== undefined || !sameText(text, EMPTY_TEXT)}
      blocked={scopeBlock(scope)}
      write={create}
      leaveTo={listPath(NAMED_QUERIES_PATH, origin)}
      onSubmit={handleSubmit}
      onInvalid={() => {
        if (databaseError !== undefined) databaseSelect.current?.focus();
        else textFields.current?.focusInvalid();
      }}
    >
      {(showErrors) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Work group and database</Header>}>
            <SpaceBetween size="l">
              <ScopeField scope={scope} />
              <DatabaseField
                selectRef={databaseSelect}
                value={database}
                error={showErrors ? databaseError : undefined}
                onChange={setDatabase}
              />
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Query</Header>}>
            <QueryTextFields
              ref={textFields}
              start={EMPTY_TEXT}
              text={text}
              errors={showErrors ? errors : NO_ERRORS}
              onChange={setText}
            />
          </Container>
        </SpaceBetween>
      )}
    </WriteForm>
  );
}

export function CreateNamedQueryPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources(NAMED_QUERIES);
  return (
    <AthenaVisit connection={connection}>
      <SpaceBetween size="l">
        <Header variant="h1" description="Save SQL to open in the query editor later. Creating it runs nothing.">
          {CREATE_NAMED_QUERY_TITLE}
        </Header>
        <NewNamedQuery />
      </SpaceBetween>
    </AthenaVisit>
  );
}
