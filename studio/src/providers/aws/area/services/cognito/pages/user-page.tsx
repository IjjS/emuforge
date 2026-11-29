import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeleteUserDialog } from '../components/delete-user-dialog';
import { EditAttributesDialog } from '../components/edit-attributes-dialog';
import { PoolGate } from '../components/pool-gate';
import { SetPasswordDialog } from '../components/set-password-dialog';
import { POOL_ID_PARAM, usernameFromSearch, usersPath } from '../paths';
import type { UserPool } from '../pool-api';
import {
  ADMIN_CONFIRM_SIGN_UP,
  ADMIN_DISABLE_USER,
  ADMIN_ENABLE_USER,
  ADMIN_SET_USER_PASSWORD,
  ADMIN_DELETE_USER_ATTRIBUTES,
  ADMIN_UPDATE_USER_ATTRIBUTES,
  type User,
} from '../user-api';
import { enabledText, ONLY_UNCONFIRMED_REASON, statusText } from '../user-format';
import { useUser, useUserActions } from '../user-queries';
import { ADMIN_DELETE_USER } from '../users-api';

// S7 a user (issue 134, requirement S7, design task 3): the user's details and attributes, "Set password", "Confirm",
// "Disable" and "Enable", "Edit attributes" and "Delete". Each change shows its result in the area's flash and reads
// the user again; the page shows what that read gives.

const NOT_IMPLEMENTED = 'Not implemented by the emulator';

export function UserPage({ connection, params }: ScreenPageProps) {
  useShowsResources('users');
  const poolId = params[POOL_ID_PARAM] ?? '';
  const [search] = useSearchParams();
  const username = usernameFromSearch(search);
  return (
    <PoolGate connection={connection} poolId={poolId} heading={username ?? 'User'}>
      {({ pool }) => <UserView connection={connection} pool={pool} username={username} />}
    </PoolGate>
  );
}

type Dialog = 'password' | 'attributes' | 'delete';

/** The indicator of a status: a settled one is success, one waiting for the user a warning, any other plain. */
function statusType(status: string | undefined): StatusIndicatorProps.Type {
  switch (status) {
    case 'CONFIRMED':
      return 'success';
    case 'UNCONFIRMED':
    case 'FORCE_CHANGE_PASSWORD':
    case 'RESET_REQUIRED':
      return 'warning';
    default:
      return 'info';
  }
}

function enabledType(enabled: boolean | undefined): StatusIndicatorProps.Type {
  if (enabled === undefined) return 'info';
  return enabled ? 'success' : 'stopped';
}

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

function UserView({
  connection,
  pool,
  username,
}: {
  connection: AreaConnection;
  pool: UserPool;
  username: string | undefined;
}) {
  const follow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const { engineOrigin } = connection;
  const reading = useUser(engineOrigin, pool.id, username);
  const { read, failure } = reading;
  const state = failure && readFailureState(failure, connection, 'user');
  const missing = read?.kind === 'not-found';
  const message = state?.firstText ?? (missing ? 'User not found' : '');

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  if (read?.kind === 'found' && failure === undefined && username !== undefined) {
    return (
      <>
        <UserContent
          engineOrigin={engineOrigin}
          pool={pool}
          username={username}
          user={read.user}
          refresh={reading.refresh}
          refreshing={reading.fetching}
        />
        {announcement}
      </>
    );
  }
  return (
    <ContentLayout
      header={
        <Header variant="h1">{username === undefined ? 'User' : <ValueText kind="name" value={username} />}</Header>
      }
    >
      <Container>
        {state === undefined && !missing && (
          <Box textAlign="center">
            <StatusIndicator type="loading">Loading user</StatusIndicator>
          </Box>
        )}
        {state !== undefined && <ReadFailure state={state} onRetry={reading.refresh} />}
        {missing && (
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <Box variant="strong">User not found</Box>
              <Link href={usersPath(pool.id)} onFollow={follow}>
                Users
              </Link>
            </SpaceBetween>
          </Box>
        )}
      </Container>
      {announcement}
    </ContentLayout>
  );
}

interface UserContentProps {
  engineOrigin: string | undefined;
  pool: UserPool;
  /** The username of the address: what every call names the user by. */
  username: string;
  user: User;
  refresh: () => void;
  refreshing: boolean;
}

function UserContent({ engineOrigin, pool, username, user, refresh, refreshing }: UserContentProps) {
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const actions = useUserActions(engineOrigin);
  const [dialog, setDialog] = useState<Dialog>();
  const [unavailable, setUnavailable] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<RequestFailure>();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const opener = useRef<Dialog>(undefined);
  const passwordButton = useRef<ButtonProps.Ref>(null);
  const attributesButton = useRef<ButtonProps.Ref>(null);
  const deleteButton = useRef<ButtonProps.Ref>(null);

  useEffect(() => {
    if (dialog !== undefined || opener.current === undefined) return;
    const restore = { password: passwordButton, attributes: attributesButton, delete: deleteButton }[opener.current];
    opener.current = undefined;
    restore.current?.focus();
  }, [dialog]);

  const open = (kind: Dialog) => {
    setRefusal(undefined);
    opener.current = kind;
    setDialog(kind);
  };
  const close = () => setDialog(undefined);
  const markUnavailable = (operation: string) => setUnavailable((current) => new Set(current).add(operation));
  const named = <ValueText kind="name" value={user.username} />;

  const changed = (content: ReactNode) => {
    flash.show([{ type: 'success', content }]);
    refresh();
  };

  const run = async (operation: string, call: (signal: AbortSignal) => Promise<void>, content: ReactNode) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setRefusal(undefined);
    const signal = pageSignal();
    try {
      await call(signal);
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, operation);
      setRefusal(failure);
      if (failure.kind === 'not-implemented') markUnavailable(operation);
      inFlight.current = false;
      setBusy(false);
      return;
    }
    inFlight.current = false;
    setBusy(false);
    if (!signal.aborted) changed(content);
  };

  const confirmable = user.status === 'UNCONFIRMED';
  const enabled = user.enabled !== false;
  const toggle = enabled ? ADMIN_DISABLE_USER : ADMIN_ENABLE_USER;
  const noEngine = engineOrigin === undefined;
  const unavailableReason = (operation: string) => (unavailable.has(operation) ? NOT_IMPLEMENTED : undefined);
  const confirmReason = confirmable ? unavailableReason(ADMIN_CONFIRM_SIGN_UP) : ONLY_UNCONFIRMED_REASON;
  const toggleReason = unavailableReason(toggle);
  const feedback = refusal && actionFailureItem(refusal, refusal.operation, engineOrigin);
  const attributes = user.attributes;
  const email = attributes.find(({ name }) => name === 'email')?.value;
  const shownEmail = email === undefined || email === '' ? undefined : email;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          {...(shownEmail === undefined ? {} : { description: shownEmail })}
          actions={
            <SpaceBetween size="xs" direction="horizontal">
              <Button ariaLabel="Refresh" iconName="refresh" loading={refreshing} onClick={refresh} />
              <Button ref={passwordButton} disabled={noEngine || busy} onClick={() => open('password')}>
                Set password
              </Button>
              <Button
                disabled={noEngine || busy || confirmReason !== undefined}
                {...(confirmReason === undefined ? {} : { disabledReason: confirmReason })}
                onClick={() =>
                  void run(
                    ADMIN_CONFIRM_SIGN_UP,
                    (signal) => actions.confirm(pool.id, username, signal),
                    <>User {named} confirmed.</>,
                  )
                }
              >
                Confirm
              </Button>
              <Button
                disabled={noEngine || busy || toggleReason !== undefined}
                {...(toggleReason === undefined ? {} : { disabledReason: toggleReason })}
                onClick={() =>
                  void run(
                    toggle,
                    (signal) => (enabled ? actions.disable : actions.enable)(pool.id, username, signal),
                    <>
                      User {named} {enabled ? 'disabled' : 'enabled'}.
                    </>,
                  )
                }
              >
                {enabled ? 'Disable' : 'Enable'}
              </Button>
              <Button ref={attributesButton} disabled={noEngine || busy} onClick={() => open('attributes')}>
                Edit attributes
              </Button>
              <Button ref={deleteButton} disabled={noEngine || busy} onClick={() => open('delete')}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          <ValueText kind="name" value={user.username} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {feedback && (
          <div role="alert">
            <Alert type={feedback.type} header={feedback.header}>
              {(refusal.kind === 'engine-did-not-answer' || refusal.kind === 'emulator-did-not-answer') &&
                `${refusal.operation} failed. `}
              {feedback.content}
            </Alert>
          </div>
        )}
        <Container header={<Header variant="h2">Details</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Pair label="Username">
              <CopyValue label="Username" kind="name" value={user.username} none="-" />
            </Pair>
            <Pair label="Sub">
              <CopyValue label="Sub" kind="name" value={user.sub} none="-" />
            </Pair>
            <Pair label="Status">
              <StatusIndicator type={statusType(user.status)}>{statusText(user.status)}</StatusIndicator>
            </Pair>
            <Pair label="Enabled">
              <StatusIndicator type={enabledType(user.enabled)}>{enabledText(user.enabled)}</StatusIndicator>
            </Pair>
            <Pair label="Created">
              <ValueText kind="fixed" value={creationDateText(user.created)} />
            </Pair>
            <Pair label="Last changed">
              <ValueText kind="fixed" value={creationDateText(user.lastModified)} />
            </Pair>
          </ColumnLayout>
        </Container>
        <Table
          variant="container"
          items={attributes}
          trackBy="name"
          header={
            <Header variant="h2" counter={`(${String(attributes.length)})`}>
              Attributes
            </Header>
          }
          columnDefinitions={[
            {
              id: 'name',
              header: 'Name',
              isRowHeader: true,
              cell: (attribute) => <ValueText kind="name" value={attribute.name} />,
            },
            {
              id: 'value',
              header: 'Value',
              cell: (attribute) => <ValueText kind="name" value={attribute.value} none="-" />,
            },
          ]}
          wrapLines
          empty={
            <Box textAlign="center" color="inherit">
              <Box variant="strong" color="inherit">
                No attributes
              </Box>
            </Box>
          }
        />
      </SpaceBetween>
      {dialog === 'password' && engineOrigin !== undefined && (
        <SetPasswordDialog
          endpoint={engineOrigin}
          poolId={pool.id}
          email={shownEmail}
          username={username}
          policy={pool.passwordPolicy}
          unavailable={unavailable.has(ADMIN_SET_USER_PASSWORD)}
          onUnavailable={() => markUnavailable(ADMIN_SET_USER_PASSWORD)}
          onSet={() => {
            close();
            changed(<>Password of {named} set.</>);
          }}
          onDismiss={close}
        />
      )}
      {dialog === 'attributes' && engineOrigin !== undefined && (
        <EditAttributesDialog
          endpoint={engineOrigin}
          poolId={pool.id}
          email={shownEmail}
          username={username}
          attributes={attributes}
          schema={pool.schema}
          unavailable={[ADMIN_DELETE_USER_ATTRIBUTES, ADMIN_UPDATE_USER_ATTRIBUTES].find((operation) =>
            unavailable.has(operation),
          )}
          onUnavailable={markUnavailable}
          onSaved={() => {
            close();
            changed(<>Attributes of {named} saved.</>);
          }}
          onHalfway={(sentence) => {
            flash.show([{ type: 'error', content: sentence }]);
            refresh();
          }}
          onDismiss={close}
        />
      )}
      {dialog === 'delete' && engineOrigin !== undefined && (
        <DeleteUserDialog
          endpoint={engineOrigin}
          poolId={pool.id}
          username={username}
          unavailable={unavailable.has(ADMIN_DELETE_USER)}
          onUnavailable={() => markUnavailable(ADMIN_DELETE_USER)}
          onDeleted={() => {
            flash.handOver(usersPath(pool.id), [
              {
                type: 'success',
                content: (
                  <>
                    User <ValueText kind="name" value={user.username} /> deleted.
                  </>
                ),
              },
            ]);
          }}
          onDismiss={close}
        />
      )}
    </ContentLayout>
  );
}
