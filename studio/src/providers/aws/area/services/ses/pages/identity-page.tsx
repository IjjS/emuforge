import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { senderKind } from '../api';
import { DeleteIdentityDialog } from '../components/delete-identity-dialog';
import { EditSettingDialog } from '../components/edit-setting-dialog';
import { IdentityDetails } from '../components/identity-details';
import { IdentityReadFailure } from '../components/identity-read-failure';
import { SendEmailDialog } from '../components/send-email-dialog';
import { IDENTITIES_PATH, identityNameFromParam } from '../paths';
import { useEmailIdentity, useInvalidateEmailIdentityReads } from '../queries';
import { SEND_EMAIL } from '../send-api';
import type { SendForm } from '../send-form';
import { SETTINGS_OPERATIONS } from '../settings-api';

const ACTIONS = {
  feedback: 'Edit feedback forwarding',
  dkim: 'Edit DKIM signing',
  configurationSet: 'Edit default configuration set',
  delete: 'Delete email identity',
} as const;
type SettingsAction = keyof typeof ACTIONS;
type IdentityAction = SettingsAction | 'send';
const actions: SettingsAction[] = ['feedback', 'dkim', 'configurationSet', 'delete'];

function IdentityMissing({ name }: { name: string | undefined }) {
  const follow = useFollow();
  return (
    <Container>
      <SpaceBetween size="s">
        <Box>
          Email identity
          {name === undefined ? null : (
            <>
              {' '}
              <NameText name={name} />
            </>
          )}{' '}
          was not found.
        </Box>
        <Link href={IDENTITIES_PATH} onFollow={follow}>
          Back to email identities
        </Link>
      </SpaceBetween>
    </Container>
  );
}

export function IdentityPage({ connection, params }: ScreenPageProps) {
  useShowsResources('email identities');
  const name = identityNameFromParam(params.name);
  return <IdentityVisit key={JSON.stringify([connection.engineOrigin, name])} connection={connection} name={name} />;
}

function IdentityVisit({ connection, name }: { connection: AreaConnection; name: string | undefined }) {
  const reading = useEmailIdentity(connection.engineOrigin, name);
  const identity = reading.value?.found === true ? reading.value.identity : undefined;
  const kind = senderKind(identity?.IdentityType);
  const flash = usePageFlash();
  const invalidate = useInvalidateEmailIdentityReads();
  const [action, setAction] = useState<IdentityAction>();
  const [unavailable, setUnavailable] = useState<Partial<Record<IdentityAction, true>>>({});
  const [sendDraft, setSendDraft] = useState<SendForm>();
  const edit = action !== 'delete' && action !== 'send' ? action : undefined;
  const sendDisabledReason = unavailable.send
    ? `${SEND_EMAIL} is not implemented by the emulator.`
    : kind === 'unavailable'
      ? 'Sender type unavailable.'
      : undefined;

  function handleOpen(next: IdentityAction) {
    if (identity === undefined || action !== undefined || (next === 'send' && kind === 'unavailable')) return;
    setAction(next);
    if (next !== 'delete' && next !== 'send') reading.refresh();
  }

  function handleDismiss() {
    setAction(undefined);
  }

  function handleDismissSend(draft: SendForm | undefined) {
    setSendDraft(draft);
    handleDismiss();
  }

  function handleUnavailable() {
    if (action !== undefined) setUnavailable((current) => ({ ...current, [action]: true }));
  }

  function handleSaved(savedName: string, setting: string) {
    flash.show([
      {
        type: 'success',
        content: (
          <>
            {setting} updated for <NameText name={savedName} />.
          </>
        ),
      },
    ]);
    invalidate(savedName);
    setAction(undefined);
    reading.refresh();
  }

  function handleDeleted(deletedName: string) {
    invalidate(deletedName);
    flash.handOver(IDENTITIES_PATH, [
      {
        type: 'success',
        content: (
          <>
            Email identity <NameText name={deletedName} /> deleted.
          </>
        ),
      },
    ]);
    setAction(undefined);
  }

  function handleAccepted(messageId: string | undefined) {
    flash.show([
      {
        type: 'success',
        content: (
          <>
            The emulator accepted the message.
            {messageId ? (
              <>
                {' Message ID: '}
                <CopyValue label="Message ID" value={messageId} kind="name" />
              </>
            ) : null}
          </>
        ),
      },
    ]);
    handleDismissSend(undefined);
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={identity !== undefined && kind === 'unavailable' ? 'Sender type unavailable.' : undefined}
          actions={
            name === undefined ? undefined : (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh"
                  onClick={reading.refresh}
                  disabled={reading.failure?.kind === 'not-implemented'}
                />
                {(identity !== undefined || (edit !== undefined && reading.loading)) &&
                  actions.map((next) => (
                    <Button
                      key={next}
                      onClick={() => handleOpen(next)}
                      disabled={unavailable[next] === true}
                      disabledReason={`${SETTINGS_OPERATIONS[next]} is not implemented by the emulator.`}
                    >
                      {ACTIONS[next]}
                    </Button>
                  ))}
                {identity !== undefined && (
                  <Button
                    variant="primary"
                    onClick={() => handleOpen('send')}
                    disabled={sendDisabledReason !== undefined}
                    disabledReason={sendDisabledReason}
                  >
                    Send test email
                  </Button>
                )}
              </SpaceBetween>
            )
          }
        >
          <NameText name={name} none="Email identity" />
        </Header>
      }
    >
      {name !== undefined && identity !== undefined ? (
        <IdentityDetails name={name} identity={identity} />
      ) : edit !== undefined ? null : reading.loading ? (
        <Container>
          <Box textAlign="center">
            <StatusIndicator type="loading">Loading email identity</StatusIndicator>
          </Box>
        </Container>
      ) : reading.failure !== undefined ? (
        <Container>
          <IdentityReadFailure
            failure={reading.failure}
            connection={connection}
            resource="email identity"
            onRetry={reading.refresh}
          />
        </Container>
      ) : (
        <IdentityMissing name={name} />
      )}
      {name !== undefined && edit !== undefined && (
        <EditSettingDialog
          connection={connection}
          name={name}
          setting={edit}
          reading={reading}
          onSaved={(setting) => handleSaved(name, setting)}
          onUnavailable={handleUnavailable}
          onDismiss={handleDismiss}
        />
      )}
      {name !== undefined && action === 'delete' && (
        <DeleteIdentityDialog
          name={name}
          endpoint={connection.engineOrigin}
          onDeleted={() => handleDeleted(name)}
          onUnavailable={handleUnavailable}
          onDismiss={handleDismiss}
        />
      )}
      {name !== undefined && action === 'send' && (
        <SendEmailDialog
          name={name}
          kind={kind}
          endpoint={connection.engineOrigin}
          draft={sendDraft}
          onAccepted={handleAccepted}
          onUnavailable={handleUnavailable}
          onDismiss={handleDismissSend}
        />
      )}
    </ContentLayout>
  );
}
