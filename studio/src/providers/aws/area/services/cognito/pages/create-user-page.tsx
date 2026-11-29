import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { AttributeRows, type AttributeRowsRef } from '../components/attribute-rows';
import { PoolGate } from '../components/pool-gate';
import { POOL_ID_PARAM, userPath, usersPath } from '../paths';
import type { UserPool } from '../pool-api';
import {
  attributeRowErrors,
  passwordPolicyText,
  sentAttributes,
  usernameError,
  usernameField,
  type AttributeRow,
} from '../user-format';
import { useCreateUser } from '../user-queries';
import { ADMIN_CREATE_USER, createUserRefusal, type CreateUserRefusal } from '../users-api';

// S6 Create user (issue 134, requirement S6): the username follows the pool's sign-in kind, the password is optional,
// the attributes come from the pool's schema. A field that fails its rule is shown with its message and nothing is
// sent; once made, the screen goes to the new user's S7, named by the `Username` the emulator answered.

export const USERNAME_EXISTS_MESSAGE = 'A user with this username already exists in this user pool.';
export const NO_PASSWORD_SENTENCE = 'Without a password the user cannot sign in until you set one.';

export function CreateUserPage({ connection, params }: ScreenPageProps) {
  useShowsResources('users');
  const poolId = params[POOL_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId} heading="Create user">
      {({ pool }) => <CreateUserForm engineOrigin={connection.engineOrigin} pool={pool} />}
    </PoolGate>
  );
}

function CreateUserForm({ engineOrigin, pool }: { engineOrigin: string | undefined; pool: UserPool }) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const create = useCreateUser(engineOrigin);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rows, setRows] = useState<AttributeRow[]>([]);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [refusal, setRefusal] = useState<CreateUserRefusal>();
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const usernameInput = useRef<InputProps.Ref>(null);
  const passwordInput = useRef<InputProps.Ref>(null);
  const attributeRows = useRef<AttributeRowsRef>(null);
  const field = usernameField(pool.usernameAttributes, pool.caseSensitive);
  const policy = passwordPolicyText(pool.passwordPolicy);
  const rowErrors = attributeRowErrors(rows);
  const usernameMessage = usernameError(username, field.label);
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, ADMIN_CREATE_USER, engineOrigin);
  const changed = username !== '' || password !== '' || rows.length > 0;

  const edit = (apply: () => void) => {
    if (inFlight.current) return;
    apply();
  };

  const leave = () => {
    void navigate(usersPath(pool.id));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current || unavailable || askDiscard) return;
    setTried(true);
    if (usernameMessage !== undefined) {
      usernameInput.current?.focus();
      return;
    }
    const invalid = rowErrors.findIndex(({ attribute, value }) => attribute !== undefined || value !== undefined);
    if (invalid >= 0) {
      attributeRows.current?.focus(invalid, rowErrors[invalid]?.attribute === undefined ? 'value' : 'attribute');
      return;
    }
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: ADMIN_CREATE_USER });
      return;
    }
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    setRefusal(undefined);
    let created: string;
    try {
      created = await create(
        pool.id,
        { username, ...(password === '' ? {} : { temporaryPassword: password }), attributes: sentAttributes(rows) },
        signal,
      );
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, ADMIN_CREATE_USER);
      const own = createUserRefusal(refused);
      if (own === undefined) setFailure(refused);
      else {
        setRefusal(own);
        // The field the refusal belongs to takes focus once the form is editable again.
        setTimeout(() => (own.kind === 'password' ? passwordInput : usernameInput).current?.focus(), 0);
      }
      inFlight.current = false;
      setPending(false);
      return;
    }
    if (!signal.aborted) {
      flash.handOver(userPath(pool.id, created), [
        {
          type: 'success',
          content: (
            <>
              User <ValueText kind="name" value={created} /> created.
            </>
          ),
        },
      ]);
    }
  };

  const usernameText =
    refusal?.kind === 'username-exists'
      ? USERNAME_EXISTS_MESSAGE
      : refusal?.kind === 'username'
        ? refusal.message
        : tried
          ? usernameMessage
          : undefined;
  const passwordText = refusal?.kind === 'password' ? (refusal.message ?? 'The password was refused.') : undefined;

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={<Header variant="h1">Create user</Header>}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (changed) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" formAction="submit" loading={pending} disabled={unavailable}>
                Create user
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">User</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label={field.label}
                  constraintText={
                    <>
                      {field.constraint.map((line) => (
                        <div key={line}>{line}</div>
                      ))}
                    </>
                  }
                  errorText={usernameText}
                >
                  <Input
                    ref={usernameInput}
                    ariaRequired
                    value={username}
                    readOnly={pending}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) =>
                      edit(() => {
                        setUsername(detail.value);
                        if (refusal?.kind !== 'password') setRefusal(undefined);
                      })
                    }
                  />
                </FormField>
                <SpaceBetween size="xs">
                  <FormField
                    label="Temporary password"
                    description={NO_PASSWORD_SENTENCE}
                    constraintText={policy === '' ? undefined : policy}
                    errorText={passwordText}
                  >
                    <Input
                      ref={passwordInput}
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      readOnly={pending}
                      autoComplete={false}
                      spellcheck={false}
                      onChange={({ detail }) =>
                        edit(() => {
                          setPassword(detail.value);
                          if (refusal?.kind === 'password') setRefusal(undefined);
                        })
                      }
                    />
                  </FormField>
                  <Checkbox checked={showPassword} onChange={({ detail }) => setShowPassword(detail.checked)}>
                    Show password
                  </Checkbox>
                </SpaceBetween>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Attributes</Header>}>
              <AttributeRows
                ref={attributeRows}
                rows={rows}
                schema={pool.schema}
                errors={rowErrors}
                showErrors={tried}
                disabled={pending}
                onChange={(next) => edit(() => setRows(next))}
              />
            </Container>
            {feedback && (
              <div role="alert">
                <Alert type={feedback.type} header={feedback.header}>
                  {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                    `${ADMIN_CREATE_USER} failed. `}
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
