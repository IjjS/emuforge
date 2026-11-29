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
import { PoolFormFields } from '../components/pool-form-fields';
import type { PoolTagsFieldRef } from '../components/pool-tags-field';
import { CREATE_USER_POOL, createUserPool } from '../create-pool-api';
import { USER_POOLS_PATH, userPoolPath } from '../paths';
import { hasErrors, initialPoolForm, isChanged, poolFormErrors, type PoolForm } from '../pool-form';

// S2 Create user pool (issue 134, requirement S2): the name, how users sign in, the password policy, protection, tier
// and tags. A field that fails its rule is shown with its message and focused, and nothing is sent; once made, the
// screen goes to the new pool's S3 with the result.

export function CreateUserPoolPage({ connection }: ScreenPageProps) {
  useShowsResources('user pools');
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [initial] = useState(initialPoolForm);
  const [form, setForm] = useState(initial);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const minimumLengthInput = useRef<InputProps.Ref>(null);
  const daysInput = useRef<InputProps.Ref>(null);
  const tagsField = useRef<PoolTagsFieldRef>(null);
  const errors = poolFormErrors(form);
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, CREATE_USER_POOL, engineOrigin);

  const change = (patch: Partial<PoolForm>) => {
    if (!inFlight.current) setForm((current) => ({ ...current, ...patch }));
  };

  const leave = () => {
    void navigate(USER_POOLS_PATH);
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
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: CREATE_USER_POOL });
      return;
    }
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    let id: string;
    try {
      id = await createUserPool(engineOrigin, form, signal);
    } catch (error) {
      if (signal.aborted) return;
      setFailure(failureOf(error, CREATE_USER_POOL));
      inFlight.current = false;
      setPending(false);
      return;
    }
    if (!signal.aborted) {
      flash.handOver(userPoolPath(id), [
        {
          type: 'success',
          content: (
            <>
              User pool <NameText name={form.name} /> created.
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
          header={<Header variant="h1">Create user pool</Header>}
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
                Create user pool
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <PoolFormFields
              form={form}
              errors={tried ? errors : undefined}
              disabled={pending}
              nameRef={nameInput}
              minimumLengthRef={minimumLengthInput}
              temporaryPasswordDaysRef={daysInput}
              tagsRef={tagsField}
              onChange={change}
            />
            {feedback && (
              <div role="alert">
                <Alert type={feedback.type} header={feedback.header}>
                  {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                    `${CREATE_USER_POOL} failed. `}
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
