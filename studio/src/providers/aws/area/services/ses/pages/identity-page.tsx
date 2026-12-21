import type { GetEmailIdentityResponse } from '@aws-sdk/client-sesv2';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useLayoutEffect, useRef, useState } from 'react';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { senderKind } from '../api';
import { DeleteIdentityDialog } from '../components/delete-identity-dialog';
import { EditSettingDialog, type EditSetting } from '../components/edit-setting-dialog';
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
  const [previousDetail, setPreviousDetail] = useState<{
    identity: GetEmailIdentityResponse;
    during: 'edit' | 'save';
  }>();
  const heading = useRef<HTMLSpanElement>(null);
  const refreshButton = useRef<ButtonProps.Ref>(null);
  const editButtons = useRef<Partial<Record<EditSetting, ButtonProps.Ref | null>>>({});
  const restoreFocusTo = useRef<{ setting: EditSetting; afterSave: boolean } | undefined>(undefined);
  const edit = action !== 'delete' && action !== 'send' ? action : undefined;
  // Keep section headers mounted through the editor's initial and post-save reads.
  // Only the current read can supply an editor value or enable actions.
  const displayedIdentity = identity ?? (reading.loading ? previousDetail?.identity : undefined);
  const refreshingAfterSave = reading.loading && previousDetail?.during === 'save';
  const refreshUnavailable = reading.failure?.kind === 'not-implemented';
  const sendDisabledReason = unavailable.send
    ? `${SEND_EMAIL} is not implemented by the emulator.`
    : kind === 'unavailable'
      ? 'Sender type unavailable.'
      : undefined;

  useLayoutEffect(() => {
    const target = restoreFocusTo.current;
    if (action !== undefined || target === undefined) return;
    const fallback = refreshUnavailable ? heading.current : refreshButton.current;
    if (!target.afterSave || refreshingAfterSave || document.activeElement === document.body) {
      (editButtons.current[target.setting] ?? fallback)?.focus();
    }
    if (!target.afterSave || !refreshingAfterSave) restoreFocusTo.current = undefined;
  }, [action, refreshUnavailable, refreshingAfterSave]);

  function handleRefresh() {
    setPreviousDetail(undefined);
    reading.refresh();
  }

  function handleOpen(next: IdentityAction) {
    if (identity === undefined || action !== undefined || (next === 'send' && kind === 'unavailable')) return;
    setAction(next);
    if (next !== 'delete' && next !== 'send') {
      setPreviousDetail({ identity, during: 'edit' });
      reading.refresh();
    }
  }

  function handleDismiss() {
    if (edit !== undefined) restoreFocusTo.current = { setting: edit, afterSave: false };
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
    if (edit !== undefined) restoreFocusTo.current = { setting: edit, afterSave: true };
    setAction(undefined);
    setPreviousDetail(identity === undefined ? undefined : { identity, during: 'save' });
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

  function settingAction(next: SettingsAction) {
    const readingReason = refreshingAfterSave ? 'Refreshing email identity' : 'Loading email identity';
    const disabledReason = unavailable[next]
      ? `${SETTINGS_OPERATIONS[next]} is not implemented by the emulator.`
      : identity === undefined
        ? readingReason
        : undefined;
    return (
      <Button
        ref={
          next === 'delete'
            ? undefined
            : (button) => {
                editButtons.current[next] = button;
              }
        }
        onClick={() => handleOpen(next)}
        disabled={disabledReason !== undefined}
        disabledReason={disabledReason}
      >
        {ACTIONS[next]}
      </Button>
    );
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
                  ref={refreshButton}
                  iconName="refresh"
                  ariaLabel="Refresh"
                  onClick={handleRefresh}
                  disabled={refreshUnavailable}
                />
                {identity !== undefined && settingAction('delete')}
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
          <span ref={heading} tabIndex={-1}>
            <NameText name={name} none="Email identity" />
          </span>
        </Header>
      }
    >
      {refreshingAfterSave && (
        <Box nativeAttributes={{ role: 'status' }}>
          <StatusIndicator type="loading">
            Refreshing email identity. Showing details from before the save.
          </StatusIndicator>
        </Box>
      )}
      {name !== undefined && displayedIdentity !== undefined ? (
        <IdentityDetails
          name={name}
          identity={displayedIdentity}
          settingsActions={
            <SpaceBetween direction="horizontal" size="xs">
              {settingAction('feedback')}
              {settingAction('configurationSet')}
            </SpaceBetween>
          }
          dkimActions={settingAction('dkim')}
        />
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
            onRetry={handleRefresh}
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
          reading={{ ...reading, refresh: handleRefresh }}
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
