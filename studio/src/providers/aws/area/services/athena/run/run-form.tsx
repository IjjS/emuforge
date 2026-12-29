import Alert from '@cloudscape-design/components/alert';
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
import { NameText } from '../../../components/name-text';
import { workGroupStatus } from '../groups/requests';
import { itemPath, listPath, QUERY_EXECUTIONS_PATH } from '../paths';
import { useAthenaWrite, useWorkGroup } from '../queries';
import { FixedField } from '../results/controls';
import { ResultFields } from '../results/result-fields';
import { NOT_SET } from '../results/settings';
import { QueryContextFields } from '../shared/query-context-fields';
import type { WorkGroupScope } from '../shared/scope';
import { ScopeField } from '../shared/scope-field';
import { PRIMARY_WORK_GROUP } from '../shared/work-groups';
import { useAthenaPage, type QueryDraft } from '../shared/visit';
import {
  AGE_RULE,
  isRunnable,
  outputSummary,
  parameterHint,
  REUSE_OPTIONS,
  reuseSummary,
  runDraft,
  runDraftChanged,
  runErrors,
  runInput,
  type RunDraft,
  type RunErrors,
} from './draft';
import { GroupOutput } from './group-output';
import { LoadedName } from './loaded-name';
import { OptionalSection } from './optional-section';
import { ParameterRows } from './parameter-rows';
import { ReviewDialog } from './review-dialog';
import { RunRefusal } from './run-refusal';
import { useRunContext, type RunContext } from './run-context';
import { START_QUERY_EXECUTION, startQueryExecution, type QueryRunInput } from './start-query-execution';
import { StatementSql } from './statement-sql';

const NO_ERRORS: RunErrors = { parameters: [], result: {} };

const WIDE = { default: 12, s: 8 };
const NARROW = { default: 12, s: 4 };

/** Why nothing can be reviewed yet, whatever the fields hold. */
function blockedBy(scope: WorkGroupScope, context: RunContext): string | undefined {
  if (scope.state === 'resolving') return 'Wait for the work groups to load.';
  if (scope.state !== 'listed') return 'Choose a work group first.';
  return context.guidance;
}

interface RunFormProps {
  scope: WorkGroupScope;
  /** The group in the address the form was opened at. The form's own field can have moved it to another since. */
  origin: string | undefined;
  /** The query handed over from a saved one or an execution. The form opens with it and sends nothing. */
  handed: QueryDraft | undefined;
}

/** A new query. It stays while its own field changes the work group. */
export function RunForm({ scope, origin, handed }: RunFormProps) {
  const { visit } = useAthenaPage();
  const navigate = useNavigate();
  const [announcement, announce] = useAnnouncer();
  const [initial] = useState(() => runDraft(handed?.sql, handed?.kind === 'execution' ? handed.parameters : undefined));
  const [draft, setDraft] = useState(initial);
  const context = useRunContext(handed);
  const { loaded, loadedCatalog } = context;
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
  const fields = useRef<HTMLDivElement>(null);
  const refusal = useRef<HTMLDivElement>(null);
  const contextFields = useRef<HTMLDivElement>(null);

  const { failure } = write;
  // A refusal closes the dialog, and what was reviewed has to be reviewed again.
  if (failure !== undefined && reviewed !== undefined) setReviewed(undefined);

  const catalog = context.catalog.value?.CatalogName;
  const database = context.database.value?.Name;
  const errors = tries > 0 ? runErrors(draft) : NO_ERRORS;
  const isUnavailable = failure?.kind === 'not-implemented';
  const blocked = isUnavailable
    ? `The emulator does not implement ${START_QUERY_EXECUTION}.`
    : blockedBy(scope, context);
  const isDisabled = workGroupStatus(group.value?.State ?? scope.group?.State ?? '') === 'disabled';
  const isMoved = (scope.requested ?? PRIMARY_WORK_GROUP) !== (origin ?? PRIMARY_WORK_GROUP);
  const back = listPath(QUERY_EXECUTIONS_PATH, isMoved ? origin : (scope.group?.Name ?? scope.requested));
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
    // A button among the fields, as the Retry of a failed read, submits the form around it.
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter && fields.current?.contains(submitter)) return;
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

  function handleClear() {
    // The button goes with the database, so the focus moves on to the fields.
    contextFields.current?.querySelector('button')?.focus();
    loaded?.clear?.();
  }

  function handleCancel() {
    if (isMoved || runDraftChanged(draft, initial) || context.changed) setDiscarding(true);
    else void navigate(back);
  }

  return (
    <>
      <form ref={form} onSubmit={handleReview} noValidate>
        {/* Enter in a field presses the first submit button of the form, which must not be a Retry among the fields. */}
        <button type="submit" hidden />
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
            <div ref={fields}>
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
                    {handed?.kind === 'statement' && handed.definition && (
                      // Another visit starts with it hidden, also where the entry is kept.
                      <StatementSql key={visit.id} sql={handed.definition} workGroup={handed.workGroup} />
                    )}
                    <ParameterRows
                      parameters={draft.parameters}
                      errors={errors.parameters}
                      hint={parameterHint(handed)}
                      onChange={(parameters) => change({ parameters })}
                    />
                  </SpaceBetween>
                </Container>
                <Container header={<Header variant="h2">Context</Header>}>
                  <SpaceBetween size="l">
                    <ScopeField scope={scope} />
                    {scope.group !== undefined && isDisabled && (
                      <Alert type="warning">
                        Work group <NameText name={scope.group.Name} /> is disabled. The emulator can refuse this query.
                      </Alert>
                    )}
                    {scope.group !== undefined && <GroupOutput group={group} />}
                    {loadedCatalog !== undefined && <LoadedName {...loadedCatalog} />}
                    {loaded !== undefined && (
                      <LoadedName
                        label={loaded.label}
                        name={loaded.name}
                        guidance={loaded.guidance}
                        onClear={loaded.clear && handleClear}
                        replacement={loaded.replacement}
                      />
                    )}
                    <div ref={contextFields}>
                      <QueryContextFields
                        context={context}
                        required={loaded !== undefined || loadedCatalog !== undefined}
                      />
                    </div>
                  </SpaceBetween>
                </Container>
                <OptionalSection
                  title="Output settings - optional"
                  summary={outputSummary(draft)}
                  failing={Object.keys(errors.result).length > 0}
                >
                  <ResultFields draft={draft.result} errors={errors.result} onChange={(result) => change({ result })} />
                </OptionalSection>
                <OptionalSection
                  title="Result reuse - optional"
                  summary={reuseSummary(draft)}
                  failing={errors.reuse !== undefined || errors.age !== undefined}
                >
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
                </OptionalSection>
              </Grid>
            </div>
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
