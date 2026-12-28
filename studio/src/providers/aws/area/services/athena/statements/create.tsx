import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import { DocumentField } from '../../../components/document-field';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { itemPath, listPath, PREPARED_STATEMENTS_PATH } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { workGroupChoices } from '../shared/choices';
import { AthenaReadFailure } from '../shared/read-failure';
import { useWorkGroupScope } from '../shared/scope';
import { useAthenaPage } from '../shared/visit';
import type { ListedWorkGroup } from '../shared/work-groups';
import { useCreateStatement } from './queries';
import { isStatementName, type StatementInput } from './requests';
import { NO_SQL, SQL_HELP, StatementForm } from './statement-form';

const NAME_RULE = 'Use 2 to 256 letters, numbers, _, @ or :. Start with a letter or _.';

function CreateForm() {
  const { connection, visit } = useAthenaPage();
  const scope = useWorkGroupScope();
  const write = useCreateStatement();
  // Held here and not in the address, where another group would be another visit and end what was entered.
  const [chosen, setChosen] = useState<ListedWorkGroup>();
  const [name, setName] = useState('');
  const [sql, setSql] = useState('');
  const [description, setDescription] = useState('');
  const group = chosen ?? scope.group;

  const named = isStatementName(name);
  const input: StatementInput | undefined =
    group !== undefined && named && sql !== ''
      ? {
          StatementName: name,
          WorkGroup: group.Name,
          QueryStatement: sql,
          ...(description !== '' && { Description: description }),
        }
      : undefined;

  function groupError(checked: boolean): string | undefined {
    if (group !== undefined) return undefined;
    if (scope.state === 'missing' && scope.requested) {
      return `Work group ${nameIdentity(scope.requested)} not found. Choose a work group.`;
    }
    return checked || scope.state === 'missing' || scope.state === 'unchosen' ? 'Choose a work group.' : undefined;
  }

  function handleSend(sent: StatementInput) {
    write.submit(sent, () =>
      visit.leave(itemPath(PREPARED_STATEMENTS_PATH, sent.StatementName, sent.WorkGroup), [
        {
          type: 'success',
          content: (
            <>
              Prepared statement <NameText name={sent.StatementName} /> created.
            </>
          ),
        },
      ]),
    );
  }

  return (
    <StatementForm
      action="Create"
      submitLabel="Create prepared statement"
      write={write}
      dirty={name !== '' || sql !== '' || description !== '' || group?.Name !== scope.group?.Name}
      input={input}
      onSend={handleSend}
      cancelTo={listPath(PREPARED_STATEMENTS_PATH, scope.requested)}
    >
      {(checked) => (
        <SpaceBetween size="l">
          <FormField
            label="Work group"
            description="The statement is found and run only in this work group."
            errorText={groupError(checked)}
          >
            <ChoiceSelect
              source={workGroupChoices(visit.endpoint)}
              connection={connection}
              things="work groups"
              none="No work groups found."
              placeholder={
                scope.state === 'resolving' && group === undefined ? 'Loading work groups…' : 'Choose a work group'
              }
              triggerVariant="option"
              invalid={groupError(checked) !== undefined}
              value={group}
              onChange={(next) => {
                if (next !== undefined && !write.pending) setChosen(next);
              }}
            />
          </FormField>
          {scope.failure !== undefined && group === undefined && (
            <AthenaReadFailure failure={scope.failure} things="work groups" onRetry={scope.refresh} />
          )}
          <FormField
            label="Statement name"
            description="Names that differ only in case are different statements."
            constraintText={NAME_RULE}
            errorText={checked && !named ? (name === '' ? 'Enter a statement name.' : NAME_RULE) : undefined}
          >
            <Input
              value={name}
              readOnly={write.pending}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => setName(detail.value)}
            />
          </FormField>
          <DocumentField
            label="SQL"
            description={SQL_HELP}
            errorText={checked && sql === '' ? NO_SQL : undefined}
            value={sql}
            onChange={setSql}
            disabled={write.pending}
            rows={10}
          />
          <DocumentField
            label="Description - optional"
            value={description}
            onChange={setDescription}
            disabled={write.pending}
            rows={3}
          />
        </SpaceBetween>
      )}
    </StatementForm>
  );
}

function CreateView() {
  const { visit } = useAthenaPage();
  return (
    <ContentLayout header={<Header variant="h1">Create prepared statement</Header>}>
      <CreateForm key={visit.id} />
    </ContentLayout>
  );
}

export function CreatePreparedStatementPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('prepared statements');
  return (
    <AthenaVisit connection={connection}>
      <CreateView />
    </AthenaVisit>
  );
}
