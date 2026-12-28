import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { optional } from '../../../components/choice-select';
import { DiscardDialog } from '../../../components/discard-dialog';
import { DocumentField } from '../../../components/document-field';
import { useAnnouncer } from '../../../components/failure-states';
import { itemPath, listPath, QUERY_EXECUTIONS_PATH } from '../paths';
import { useAthenaWrite, useWorkGroup } from '../queries';
import { FixedField } from '../results/controls';
import { ResultFields } from '../results/result-fields';
import { NOT_SET } from '../results/settings';
import { DEFAULT_DATA_CATALOG } from '../shared/catalogs';
import { useQueryContext, type QueryContextChoice } from '../shared/query-context';
import { QueryContextFields } from '../shared/query-context-fields';
import type { WorkGroupScope } from '../shared/scope';
import { ScopeField } from '../shared/scope-field';
import { useAthenaPage, type QueryDraft } from '../shared/visit';
import { AGE_RULE, isRunnable, REUSE_OPTIONS, runDraft, runDraftChanged, runErrors, runInput } from './draft';
import type { RunDraft, RunErrors } from './draft';
import { GroupOutput } from './group-output';
import { ParameterRows } from './parameter-rows';
import { ReviewDialog } from './review-dialog';
import { RunRefusal } from './run-refusal';
import { CHOOSE_DATABASE, SavedDatabase } from './saved-database';
import { START_QUERY_EXECUTION, startQueryExecution, type QueryRunInput } from './start-query-execution';

const NO_ERRORS: RunErrors = { parameters: [], result: {} };

const WIDE = { default: 12, m: 8 };
const NARROW = { default: 12, m: 4 };

/** Why nothing can be reviewed yet, whatever the fields hold. */
function blockedBy(scope: WorkGroupScope, context: QueryContextChoice, isSaved: boolean): string | undefined {
  if (scope.state === 'resolving') return 'Wait for the work groups to load.';
  if (scope.state !== 'listed') return 'Choose a work group first.';
  if (isSaved && !context.verified) return CHOOSE_DATABASE;
  if (!context.settled) return 'Wait for the check of the database, or choose another.';
  return undefined;
}

interface RunFormProps {
  scope: WorkGroupScope;
  /** The query handed over from a saved one. The form opens with it and sends nothing. */
  handed: QueryDraft | undefined;
}

/** A new query. It stays while its own field changes the work group. */
export function RunForm({ scope, handed }: RunFormProps) {
  const { visit } = useAthenaPage();
  const navigate = useNavigate();
  const [announcement, announce] = useAnnouncer();
  const [initial] = useState(() => runDraft(handed?.sql));
  const [draft, setDraft] = useState(initial);
  const [start] = useState(() =>
    handed?.kind === 'named' ? { catalog: DEFAULT_DATA_CATALOG, database: handed.database } : undefined,
  );
  const context = useQueryContext(start);
  const group = useWorkGroup(scope.group?.Name ?? '', scope.group !== undefined);
  const write = useAthenaWrite({
    operation: START_QUERY_EXECUTION,
    send: startQueryExecution,
    affected: () => [['ListQueryExecutions']],
  });
  const [tries, setTries] = useState(0);
  /** What the open dialog shows, and the only thing a confirmation sends. */
  const [reviewed, setReviewed] = useState<QueryRunInput>();
  const [discarding, setDiscarding] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const refusal = useRef<HTMLDivElement>(null);

  const { failure } = write;
  // A refusal closes the dialog, and what was reviewed has to be reviewed again.
  if (failure !== undefined && reviewed !== undefined) setReviewed(undefined);

  const catalog = context.catalog.value?.CatalogName;
  const database = context.database.value?.Name;
  const errors = tries > 0 ? runErrors(draft) : NO_ERRORS;
  const isUnavailable = failure?.kind === 'not-implemented';
  const blocked = isUnavailable
    ? `The emulator does not implement ${START_QUERY_EXECUTION}.`
    : blockedBy(scope, context, start !== undefined);
  const back = listPath(QUERY_EXECUTIONS_PATH, scope.group?.Name ?? scope.requested);
  const change = (part: Partial<RunDraft>) => setDraft({ ...draft, ...part });

  useEffect(() => {
    if (tries > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tries]);
  useEffect(() => {
    if (failure === undefined) return;
    // The reason can repeat the SQL, so it is shown and not announced.
    announce('Run query failed.');
    refusal.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [announce, failure]);

  function handleReview(event: FormEvent) {
    event.preventDefault();
    if (blocked !== undefined || write.pending || scope.group === undefined) return;
    if (!isRunnable(runErrors(draft))) {
      setTries(tries + 1);
      return;
    }
    write.clear();
    setReviewed(runInput(draft, { workGroup: scope.group.Name, catalog, database }));
  }

  function handleConfirm(input: QueryRunInput) {
    write.submit(input, (id) => {
      setReviewed(undefined);
      visit.leave(itemPath(QUERY_EXECUTIONS_PATH, id, input.WorkGroup), [
        { type: 'success', content: `Query execution ${id} submitted.` },
      ]);
    });
  }

  function handleCancel() {
    const isChanged = runDraftChanged(draft, initial) || catalog !== start?.catalog || database !== start?.database;
    if (isChanged) setDiscarding(true);
    else void navigate(back);
  }

  return (
    <>
      <form ref={form} onSubmit={handleReview} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" formAction="none" onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" {...(blocked !== undefined && { disabled: true, disabledReason: blocked })}>
                Review query
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Grid gridDefinition={[WIDE, NARROW, WIDE, NARROW].map((colspan) => ({ colspan }))}>
              <Container header={<Header variant="h2">Query</Header>}>
                <SpaceBetween size="l">
                  <DocumentField
                    label="SQL"
                    description="Nothing runs until you review and confirm it."
                    errorText={errors.sql}
                    rows={12}
                    value={draft.sql}
                    onChange={(sql) => change({ sql })}
                  />
                  <ParameterRows
                    parameters={draft.parameters}
                    errors={errors.parameters}
                    onChange={(parameters) => change({ parameters })}
                  />
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Context</Header>}>
                <SpaceBetween size="l">
                  <ScopeField scope={scope} />
                  {scope.group !== undefined && <GroupOutput group={group} />}
                  {start !== undefined && <SavedDatabase name={start.database} verified={context.verified} />}
                  <QueryContextFields context={context} required={start !== undefined} />
                </SpaceBetween>
              </Container>
              <Container
                header={
                  <Header
                    variant="h2"
                    description="Choose an output location or use a work group with result storage configured. Work group settings can override your output settings."
                  >
                    Output settings
                  </Header>
                }
              >
                <ResultFields draft={draft.result} errors={errors.result} onChange={(result) => change({ result })} />
              </Container>
              <Container header={<Header variant="h2">Result reuse</Header>}>
                <SpaceBetween size="l">
                  <FixedField
                    label="Reuse results"
                    options={REUSE_OPTIONS}
                    unset={NOT_SET}
                    error={errors.reuse}
                    value={draft.reuse}
                    onChange={(reuse) => change({ reuse })}
                  />
                  <FormField
                    label="Maximum age in minutes - optional"
                    constraintText={AGE_RULE}
                    {...optional({ errorText: errors.age })}
                  >
                    <Input
                      value={draft.age}
                      inputMode="numeric"
                      invalid={errors.age !== undefined}
                      autoComplete={false}
                      onChange={({ detail }) => change({ age: detail.value })}
                    />
                  </FormField>
                </SpaceBetween>
              </Container>
            </Grid>
            {failure !== undefined && (
              <div ref={refusal}>
                <RunRefusal failure={failure} workGroup={scope.group?.Name} />
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {announcement}
      <ReviewDialog
        input={reviewed}
        group={group.value}
        pending={write.pending}
        onConfirm={handleConfirm}
        onDismiss={() => setReviewed(undefined)}
      />
      <DiscardDialog
        visible={discarding}
        onAnswer={(answer) => {
          setDiscarding(false);
          if (answer === 'discard') void navigate(back);
        }}
      />
    </>
  );
}
