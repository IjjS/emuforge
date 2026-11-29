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
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem, readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { useClient, useUpdateClient } from '../client-queries';
import {
  clientFormErrors,
  clientFormOf,
  hasErrors,
  isChanged,
  type ClientForm,
  type ClientFormErrors,
} from '../client-form';
import {
  CLIENT_FIELD_LABELS,
  clientSave,
  fieldText,
  rebaseEntries,
  ROTATION_MESSAGE,
  rotationRefuses,
  type ClientField,
} from '../client-save';
import { clientOf, DESCRIBE_USER_POOL_CLIENT, type UserPoolClient } from '../clients-api';
import { ClientFormFields } from '../components/client-form-fields';
import { PoolGate } from '../components/pool-gate';
import { clientPath, clientsPath, CLIENT_ID_PARAM, POOL_ID_PARAM } from '../paths';
import { readClientForSave, UPDATE_USER_POOL_CLIENT } from '../update-client-api';

// S11 Edit user pool client (issue 134, requirement S11, "A save" and "A client with refresh token rotation", design
// task 6): the client form filled from the client, whether it has a secret said and its value never shown. "Save
// changes" reads the client afresh, puts the save together from that read (`client-save.ts`) and sends
// `UpdateUserPoolClient`; a save that would hold rotation on with the refresh flow sends nothing.

const TITLE = 'Edit user pool client';
const SENDS_EVERYTHING =
  'Saving sends every setting of the user pool client, the ones not on this form as they are now.';

export function EditClientPage({ connection, params }: ScreenPageProps) {
  useShowsResources('user pool clients');
  const poolId = params[POOL_ID_PARAM] ?? '';
  const clientId = params[CLIENT_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId} heading={TITLE}>
      {({ pool }) => <ClientGate connection={connection} poolId={pool.id} clientId={clientId} />}
    </PoolGate>
  );
}

function ClientGate({
  connection,
  poolId,
  clientId,
}: {
  connection: AreaConnection;
  poolId: string;
  clientId: string;
}) {
  const follow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const reading = useClient(connection.engineOrigin, poolId, clientId);
  const { read, failure } = reading;
  const state = failure && readFailureState(failure, connection, 'user pool client');
  const missing = read?.kind === 'not-found';
  const message = state?.firstText ?? (missing ? 'User pool client not found' : '');

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  if (read?.kind === 'found' && failure === undefined) {
    return <EditForm endpoint={connection.engineOrigin} poolId={poolId} client={read.client} />;
  }
  return (
    <ContentLayout header={<Header variant="h1">{TITLE}</Header>}>
      <Container>
        {state === undefined && !missing && (
          <Box textAlign="center">
            <StatusIndicator type="loading">Loading user pool client</StatusIndicator>
          </Box>
        )}
        {state !== undefined && <ReadFailure state={state} onRetry={reading.refresh} />}
        {missing && (
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <Box variant="strong">User pool client not found</Box>
              <Link href={clientsPath(poolId)} onFollow={follow}>
                User pool clients
              </Link>
            </SpaceBetween>
          </Box>
        )}
      </Container>
      {announcement}
    </ContentLayout>
  );
}

type Feedback =
  | { kind: 'failure'; failure: RequestFailure; operation: string }
  | { kind: 'gone' }
  | { kind: 'conflict'; fields: ClientField[]; now: ClientForm };

function conflictValue(field: ClientField, now: ClientForm): ReactNode {
  return field === 'name' ? <NameText name={now.name} /> : fieldText(field, now);
}

function EditForm({
  endpoint,
  poolId,
  client,
}: {
  endpoint: string | undefined;
  poolId: string;
  client: UserPoolClient;
}) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const save = useUpdateClient(endpoint);
  const [opening, setOpening] = useState(client);
  const [form, setForm] = useState(() => clientFormOf(client));
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const accessInput = useRef<InputProps.Ref>(null);
  const idInput = useRef<InputProps.Ref>(null);
  const refreshInput = useRef<InputProps.Ref>(null);
  const alertRef = useRef<AlertProps.Ref>(null);

  const errors = clientFormErrors(form);
  // The rotation rule is shown at the flows from the moment the form opens on such a client, and whenever the flows
  // hold the refresh flow while the client's rotation is on; it goes once they no longer do.
  const rotationShown = rotationRefuses(opening.rotation, form.flows);
  const shown: ClientFormErrors = {
    ...(tried ? errors : {}),
    ...(rotationShown ? { flows: ROTATION_MESSAGE } : {}),
  };
  const unavailable = feedback?.kind === 'failure' && feedback.failure.kind === 'not-implemented';

  useEffect(() => {
    if (feedback?.kind === 'conflict') alertRef.current?.focus();
  }, [feedback]);

  const change = (patch: Partial<ClientForm>) => {
    if (!inFlight.current) setForm((current) => ({ ...current, ...patch }));
  };

  const leave = () => {
    void navigate(clientPath(poolId, client.id));
  };

  const settle = (next: Feedback | undefined) => {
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
    if (errors.accessToken !== undefined) {
      accessInput.current?.focus();
      return;
    }
    if (errors.idToken !== undefined) {
      idInput.current?.focus();
      return;
    }
    if (errors.refreshToken !== undefined) {
      refreshInput.current?.focus();
      return;
    }
    if (hasErrors(errors)) return;
    if (endpoint === undefined) {
      setFeedback({
        kind: 'failure',
        failure: { kind: 'engine-did-not-answer', operation: DESCRIBE_USER_POOL_CLIENT },
        operation: DESCRIBE_USER_POOL_CLIENT,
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
      read = await readClientForSave(endpoint, poolId, client.id, signal);
    } catch (error) {
      if (signal.aborted) return;
      settle({
        kind: 'failure',
        failure: failureOf(error, DESCRIBE_USER_POOL_CLIENT),
        operation: DESCRIBE_USER_POOL_CLIENT,
      });
      return;
    }
    if (signal.aborted) return;
    if (read.kind === 'not-found') {
      settle({ kind: 'gone' });
      return;
    }
    const result = clientSave(opening, read.source, entries);
    if (result.kind === 'conflict') {
      const next = clientOf(read.source, client.id);
      setForm(rebaseEntries(entries, opening, next));
      setOpening(next);
      settle({ kind: 'conflict', fields: result.fields, now: result.now });
      return;
    }
    if (result.kind === 'rotation') {
      // The rule is checked against this read: it becomes what the form compares with, as a conflict's read does.
      const next = clientOf(read.source, client.id);
      setForm(rebaseEntries(entries, opening, next));
      setOpening(next);
      settle(undefined);
      return;
    }

    try {
      await save(poolId, client.id, result.input, signal);
    } catch (error) {
      if (signal.aborted) return;
      settle({
        kind: 'failure',
        failure: failureOf(error, UPDATE_USER_POOL_CLIENT),
        operation: UPDATE_USER_POOL_CLIENT,
      });
      return;
    }
    if (signal.aborted) return;
    const name = result.input.ClientName ?? client.name ?? client.id;
    flash.handOver(clientPath(poolId, client.id), [
      {
        type: 'success',
        content: (
          <>
            User pool client <NameText name={name} /> saved.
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
                  if (isChanged(form, clientFormOf(opening))) setAskDiscard(true);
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
            <ClientFormFields
              form={form}
              errors={shown}
              disabled={pending}
              existing={{ hasSecret: client.secret !== undefined }}
              nameRef={nameInput}
              accessTokenRef={accessInput}
              idTokenRef={idInput}
              refreshTokenRef={refreshInput}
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
          <Alert type="error" header="User pool client not found">
            Nothing was saved. The emulator no longer holds this user pool client.
          </Alert>
        </div>
      );
    case 'conflict':
      return (
        <div role="alert">
          <Alert ref={alertRef} type="warning" header="This user pool client changed while you were editing it">
            <Box variant="p">
              Nothing was saved. Your entries are kept; Save changes again to apply them over the values shown below.
            </Box>
            <ul>
              {feedback.fields.map((field) => (
                <li key={field}>
                  {CLIENT_FIELD_LABELS[field]} (now {conflictValue(field, feedback.now)})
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
