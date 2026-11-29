import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import type { InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { useCreateClient } from '../client-queries';
import { clientFormErrors, hasErrors, initialClientForm, isChanged, type ClientForm } from '../client-form';
import { CREATE_USER_POOL_CLIENT } from '../clients-api';
import { ClientFormFields } from '../components/client-form-fields';
import { PoolGate } from '../components/pool-gate';
import { clientPath, clientsPath, POOL_ID_PARAM } from '../paths';

// S9 Create user pool client (issue 134, requirement S9): the name, whether to generate a secret, the flows and the
// token validities. A field that fails its rule is shown with its message and focused, and nothing is sent; once made,
// the screen goes to the new client's S10 with the result. The answer's secret is never read here.

export function CreateClientPage({ connection, params }: ScreenPageProps) {
  useShowsResources('user pool clients');
  const poolId = params[POOL_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId} heading="Create user pool client">
      {({ pool }) => <CreateClientForm engineOrigin={connection.engineOrigin} poolId={pool.id} />}
    </PoolGate>
  );
}

function CreateClientForm({ engineOrigin, poolId }: { engineOrigin: string | undefined; poolId: string }) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const create = useCreateClient(engineOrigin);
  const [initial] = useState(initialClientForm);
  const [form, setForm] = useState(initial);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const accessInput = useRef<InputProps.Ref>(null);
  const idInput = useRef<InputProps.Ref>(null);
  const refreshInput = useRef<InputProps.Ref>(null);
  const errors = clientFormErrors(form);
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, CREATE_USER_POOL_CLIENT, engineOrigin);

  const change = (patch: Partial<ClientForm>) => {
    if (!inFlight.current) setForm((current) => ({ ...current, ...patch }));
  };

  const leave = () => {
    void navigate(clientsPath(poolId));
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
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: CREATE_USER_POOL_CLIENT });
      return;
    }
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    let id: string;
    try {
      id = await create(poolId, form, signal);
    } catch (error) {
      if (signal.aborted) return;
      setFailure(failureOf(error, CREATE_USER_POOL_CLIENT));
      inFlight.current = false;
      setPending(false);
      return;
    }
    if (!signal.aborted) {
      flash.handOver(clientPath(poolId, id), [
        {
          type: 'success',
          content: (
            <>
              User pool client <NameText name={form.name} /> created.
            </>
          ),
        },
      ]);
    }
  };

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={<Header variant="h1">Create user pool client</Header>}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (isChanged(form, initial)) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" formAction="submit" loading={pending} disabled={unavailable}>
                Create user pool client
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <ClientFormFields
              form={form}
              errors={tried ? errors : undefined}
              disabled={pending}
              nameRef={nameInput}
              accessTokenRef={accessInput}
              idTokenRef={idInput}
              refreshTokenRef={refreshInput}
              onChange={change}
            />
            {feedback && (
              <div role="alert">
                <Alert type={feedback.type} header={feedback.header}>
                  {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                    `${CREATE_USER_POOL_CLIENT} failed. `}
                  {feedback.content}
                </Alert>
              </div>
            )}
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
