import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import type { InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { TagErrors } from '../../../components/tags';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { PoolFormFields } from '../components/pool-form-fields';
import { PoolGate } from '../components/pool-gate';
import type { PoolTagsFieldRef } from '../components/pool-tags-field';
import { POOL_ID_PARAM, userPoolPath } from '../paths';
import { DESCRIBE_USER_POOL, isEditable, poolOf, type UserPool } from '../pool-api';
import { hasErrors, isChanged, poolFormErrors, poolFormOf, type PoolForm, type PoolFormErrors } from '../pool-form';
import { useUpdateUserPool } from '../pool-queries';
import { fieldText, POOL_FIELD_LABELS, poolSave, rebaseEntries, tagsChanged, type PoolField } from '../pool-save';
import { readPoolForSave, UPDATE_USER_POOL } from '../update-pool-api';

// S4 Edit user pool (issue 134, requirement S4 and "A save", design task 5): the pool form filled from the pool, how
// users sign in shown as text. "Save changes" reads the pool afresh, puts the save together from that read
// (`pool-save.ts`) and sends `UpdateUserPool`; a pool whose MFA is not off is not edited.

const TITLE = 'Edit user pool';
const NOT_EDITABLE = 'Studio cannot edit this user pool yet';
const NOT_EDITABLE_REASON =
  'Multi-factor authentication is on for this user pool. Saving it from here would be refused or would turn that off.';
const SENDS_EVERYTHING = 'Saving sends every setting of the user pool, the ones not on this form as they are now.';

export function EditUserPoolPage({ connection, params }: ScreenPageProps) {
  useShowsResources('user pools');
  const poolId = params[POOL_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId} heading={TITLE}>
      {({ pool }) =>
        isEditable(pool) ? <EditForm endpoint={connection.engineOrigin} pool={pool} /> : <NotEditable pool={pool} />
      }
    </PoolGate>
  );
}

function NotEditable({ pool }: { pool: UserPool }) {
  const follow = useFollow();
  return (
    <ContentLayout header={<Header variant="h1">{TITLE}</Header>}>
      <Container>
        <SpaceBetween size="s">
          <Box variant="h2">{NOT_EDITABLE}</Box>
          <Box variant="p">{NOT_EDITABLE_REASON}</Box>
          <Link href={userPoolPath(pool.id)} onFollow={follow}>
            Back to <NameText name={pool.name ?? pool.id} />
          </Link>
        </SpaceBetween>
      </Container>
    </ContentLayout>
  );
}

type Feedback =
  | { kind: 'failure'; failure: RequestFailure; operation: string }
  | { kind: 'gone' }
  | { kind: 'not-editable' }
  | { kind: 'conflict'; fields: PoolField[]; now: PoolForm };

function conflictValue(field: PoolField, now: PoolForm): ReactNode {
  return field === 'name' ? <NameText name={now.name} /> : fieldText(field, now);
}

function EditForm({ endpoint, pool }: { endpoint: string | undefined; pool: UserPool }) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const save = useUpdateUserPool(endpoint);
  const [opening, setOpening] = useState(pool);
  const [form, setForm] = useState(() => poolFormOf(pool));
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const minimumLengthInput = useRef<InputProps.Ref>(null);
  const daysInput = useRef<InputProps.Ref>(null);
  const tagsField = useRef<PoolTagsFieldRef>(null);
  const alertRef = useRef<AlertProps.Ref>(null);

  const checked = poolFormErrors(form);
  // The tags bind the form's rules only once the developer changed them: untouched, they are sent as read.
  const errors: PoolFormErrors = tagsChanged(form, opening)
    ? checked
    : { ...checked, tags: { rows: form.tags.map((): TagErrors => ({})), limit: undefined } };
  const unavailable = feedback?.kind === 'failure' && feedback.failure.kind === 'not-implemented';

  useEffect(() => {
    if (feedback?.kind === 'conflict') alertRef.current?.focus();
  }, [feedback]);

  const change = (patch: Partial<PoolForm>) => {
    if (!inFlight.current) setForm((current) => ({ ...current, ...patch }));
  };

  const leave = () => {
    void navigate(userPoolPath(pool.id));
  };

  const settle = (next: Feedback) => {
    setFeedback(next);
    inFlight.current = false;
    setPending(false);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current || unavailable || askDiscard) return;
    setTried(true);
    if (errors.name !== undefined) {
      nameInput.current?.focus();
      return;
    }
    if (errors.minimumLength !== undefined) {
      minimumLengthInput.current?.focus();
      return;
    }
    if (errors.temporaryPasswordDays !== undefined) {
      daysInput.current?.focus();
      return;
    }
    const invalidTag = errors.tags.rows.findIndex(({ key, value }) => key !== undefined || value !== undefined);
    if (invalidTag >= 0) {
      tagsField.current?.focus(invalidTag, errors.tags.rows[invalidTag]?.key ? 'key' : 'value');
      return;
    }
    if (hasErrors(errors)) return;
    if (endpoint === undefined) {
      setFeedback({
        kind: 'failure',
        failure: { kind: 'engine-did-not-answer', operation: DESCRIBE_USER_POOL },
        operation: DESCRIBE_USER_POOL,
      });
      return;
    }
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFeedback(undefined);
    const entries = form;

    let read;
    try {
      read = await readPoolForSave(endpoint, pool.id, signal);
    } catch (error) {
      if (signal.aborted) return;
      settle({ kind: 'failure', failure: failureOf(error, DESCRIBE_USER_POOL), operation: DESCRIBE_USER_POOL });
      return;
    }
    if (signal.aborted) return;
    if (read.kind === 'not-found') {
      settle({ kind: 'gone' });
      return;
    }
    const result = poolSave(opening, read.source, entries);
    if (result.kind === 'not-editable') {
      settle({ kind: 'not-editable' });
      return;
    }
    if (result.kind === 'conflict') {
      const next = poolOf(read.source, pool.id);
      setForm(rebaseEntries(entries, opening, next));
      setOpening(next);
      settle({ kind: 'conflict', fields: result.fields, now: result.now });
      return;
    }

    try {
      await save(pool.id, result.input, signal);
    } catch (error) {
      if (signal.aborted) return;
      settle({ kind: 'failure', failure: failureOf(error, UPDATE_USER_POOL), operation: UPDATE_USER_POOL });
      return;
    }
    if (signal.aborted) return;
    const name = result.input.PoolName ?? pool.name ?? pool.id;
    flash.handOver(userPoolPath(pool.id), [
      {
        type: 'success',
        content: (
          <>
            User pool <NameText name={name} /> saved.
          </>
        ),
      },
    ]);
  };

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={
            <Header variant="h1" description={SENDS_EVERYTHING}>
              {TITLE}
            </Header>
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (isChanged(form, poolFormOf(opening))) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" formAction="submit" loading={pending} disabled={unavailable}>
                Save changes
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <PoolFormFields
              form={form}
              errors={tried ? errors : undefined}
              disabled={pending}
              signInFixed
              nameRef={nameInput}
              minimumLengthRef={minimumLengthInput}
              temporaryPasswordDaysRef={daysInput}
              tagsRef={tagsField}
              onChange={change}
            />
            {feedback && <SaveFeedback feedback={feedback} endpoint={endpoint} alertRef={alertRef} />}
          </SpaceBetween>
        </Form>
      </form>
      {askDiscard && (
        <DiscardDialog
          visible
          onAnswer={(answer) => {
            setAskDiscard(false);
            if (answer === 'discard') leave();
          }}
        />
      )}
    </>
  );
}

function SaveFeedback({
  feedback,
  endpoint,
  alertRef,
}: {
  feedback: Feedback;
  endpoint: string | undefined;
  alertRef: Ref<AlertProps.Ref>;
}) {
  switch (feedback.kind) {
    case 'gone':
      return (
        <div role="alert">
          <Alert type="error" header="User pool not found">
            Nothing was saved. The emulator no longer holds this user pool.
          </Alert>
        </div>
      );
    case 'not-editable':
      return (
        <div role="alert">
          <Alert type="error" header={NOT_EDITABLE}>
            Nothing was saved. {NOT_EDITABLE_REASON}
          </Alert>
        </div>
      );
    case 'conflict':
      return (
        <div role="alert">
          <Alert ref={alertRef} type="warning" header="This user pool changed while you were editing it">
            <Box variant="p">
              Nothing was saved. Your entries are kept; Save changes again to apply them over the values shown below.
            </Box>
            <ul>
              {feedback.fields.map((field) => (
                <li key={field}>
                  {POOL_FIELD_LABELS[field]} (now {conflictValue(field, feedback.now)})
                </li>
              ))}
            </ul>
          </Alert>
        </div>
      );
    case 'failure': {
      const { failure, operation } = feedback;
      const item = actionFailureItem(failure, operation, endpoint);
      return (
        <div role="alert">
          <Alert type={item.type} header={item.header}>
            {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
              `${operation} failed. `}
            {item.content}
          </Alert>
        </div>
      );
    }
  }
}
