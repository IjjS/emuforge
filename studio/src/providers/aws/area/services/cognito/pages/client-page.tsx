import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { useClient } from '../client-queries';
import { flowWord, rotationText, validityText } from '../client-format';
import type { UserPoolClient } from '../clients-api';
import { ClientSecret } from '../components/client-secret';
import { DeleteClientDialog, type ClientToDelete } from '../components/delete-client-dialog';
import { PoolGate } from '../components/pool-gate';
import { ABSENT, listText, yesNoText } from '../format';
import { clientsPath, CLIENT_ID_PARAM, editClientPath, POOL_ID_PARAM } from '../paths';

// S10 a client (issue 134, requirement S10): the client's id, name, dates, flows and token validities, the members of
// its other settings when set, and its secret, hidden until "Show". "Edit" and "Delete".

export function ClientPage({ connection, params }: ScreenPageProps) {
  useShowsResources('user pool clients');
  const poolId = params[POOL_ID_PARAM] ?? '';
  const clientId = params[CLIENT_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId} heading={<ValueText kind="name" value={clientId} />}>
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
    return (
      <>
        <ClientView
          endpoint={connection.engineOrigin}
          poolId={poolId}
          client={read.client}
          refresh={reading.refresh}
          refreshing={reading.fetching}
        />
        {announcement}
      </>
    );
  }
  return (
    <ContentLayout header={<Header variant="h1">{<ValueText kind="name" value={clientId} />}</Header>}>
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

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

const fixed = (value: string) => <ValueText kind="fixed" value={value} none={ABSENT} />;
const names = (values: readonly string[]) => <ValueText kind="address" value={listText(values)} none={ABSENT} />;

function ClientView({
  endpoint,
  poolId,
  client,
  refresh,
  refreshing,
}: {
  endpoint: string | undefined;
  poolId: string;
  client: UserPoolClient;
  refresh: () => void;
  refreshing: boolean;
}) {
  const follow = useFollow();
  const flash = usePageFlash();
  const [deleting, setDeleting] = useState(false);
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const deleteButton = useRef<ButtonProps.Ref>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (deleting || !restoreFocus.current) return;
    restoreFocus.current = false;
    deleteButton.current?.focus();
  }, [deleting]);

  const handleDeleted = (deleted: ClientToDelete) => {
    flash.handOver(clientsPath(poolId), [
      {
        type: 'success',
        content: (
          <>
            User pool client <NameText name={deleted.name ?? deleted.id} /> deleted.
          </>
        ),
      },
    ]);
  };

  const { units } = client;
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween size="xs" direction="horizontal">
              <Button ariaLabel="Refresh" iconName="refresh" loading={refreshing} onClick={refresh} />
              <Button href={editClientPath(poolId, client.id)} onFollow={follow}>
                Edit
              </Button>
              <Button ref={deleteButton} disabled={endpoint === undefined} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          <NameText name={client.name ?? client.id} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Details</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Pair label="Name">
              <NameText name={client.name} none={ABSENT} />
            </Pair>
            <Pair label="Client ID">
              <CopyValue label="Client ID" kind="name" value={client.id} none={ABSENT} />
            </Pair>
            <Pair label="Client secret">
              <ClientSecret secret={client.secret} />
            </Pair>
            <Pair label="Created">{fixed(creationDateText(client.created))}</Pair>
            <Pair label="Last changed">{fixed(creationDateText(client.lastModified))}</Pair>
          </ColumnLayout>
        </Container>
        <Container header={<Header variant="h2">Authentication flows</Header>}>
          {client.flows.length === 0 ? (
            <Box color="text-status-inactive">No authentication flows</Box>
          ) : (
            <SpaceBetween size="xxs">
              {client.flows.map((flow, index) => (
                // A value the emulator holds twice is shown twice: its place is its identity.
                <SpaceBetween key={`${flow}-${String(index)}`} direction="horizontal" size="xs">
                  <ValueText kind="fixed" value={flowWord(flow)} />
                  <Box color="text-body-secondary">
                    <ValueText kind="name" value={flow} />
                  </Box>
                </SpaceBetween>
              ))}
            </SpaceBetween>
          )}
        </Container>
        <Container header={<Header variant="h2">Token validity</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Pair label="Access token validity">
              {fixed(validityText(client.accessTokenValidity, units.accessToken, 'access'))}
            </Pair>
            <Pair label="ID token validity">{fixed(validityText(client.idTokenValidity, units.idToken, 'id'))}</Pair>
            <Pair label="Refresh token validity">
              {fixed(validityText(client.refreshTokenValidity, units.refreshToken, 'refresh'))}
            </Pair>
          </ColumnLayout>
        </Container>
        <Container header={<Header variant="h2">Other settings</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            {client.callbackUrls.length > 0 && <Pair label="Callback URLs">{names(client.callbackUrls)}</Pair>}
            {client.logoutUrls.length > 0 && <Pair label="Logout URLs">{names(client.logoutUrls)}</Pair>}
            {client.defaultRedirectUri !== undefined && (
              <Pair label="Default redirect URI">
                <ValueText kind="address" value={client.defaultRedirectUri} none={ABSENT} />
              </Pair>
            )}
            {client.oauthFlows.length > 0 && <Pair label="OAuth flows">{names(client.oauthFlows)}</Pair>}
            {client.oauthScopes.length > 0 && <Pair label="OAuth scopes">{names(client.oauthScopes)}</Pair>}
            {client.oauthEnabled === true && <Pair label="OAuth flows allowed">{fixed(yesNoText(true))}</Pair>}
            {client.identityProviders.length > 0 && (
              <Pair label="Identity providers">{names(client.identityProviders)}</Pair>
            )}
            {client.authSessionValidity !== undefined && (
              <Pair label="Session validity">
                {fixed(validityText(client.authSessionValidity, 'minutes', 'access'))}
              </Pair>
            )}
            {client.tokenRevocation !== undefined && (
              <Pair label="Token revocation">{fixed(client.tokenRevocation ? 'On' : 'Off')}</Pair>
            )}
            {client.rotation !== undefined && (
              <Pair label="Refresh token rotation">
                {fixed(rotationText(client.rotation))}
                {client.rotationGraceSeconds !== undefined && (
                  <> (retry grace period {fixed(secondsText(client.rotationGraceSeconds))})</>
                )}
              </Pair>
            )}
          </ColumnLayout>
        </Container>
      </SpaceBetween>
      {deleting && endpoint !== undefined && (
        <DeleteClientDialog
          endpoint={endpoint}
          poolId={poolId}
          client={{ id: client.id, name: client.name }}
          unavailable={deleteUnavailable}
          onUnavailable={() => setDeleteUnavailable(true)}
          onDeleted={handleDeleted}
          onDismiss={() => {
            restoreFocus.current = true;
            setDeleting(false);
          }}
        />
      )}
    </ContentLayout>
  );
}

function secondsText(seconds: number): string {
  return `${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`;
}
