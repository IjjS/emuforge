import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import {
  GET_ACCOUNT_SETTING,
  PUT_ACCOUNT_SETTING,
  putAccountSetting,
  type AccountSettingChange,
  type AccountSettingName,
} from '../registry-account-api';
import { useAccountSetting } from '../registry-account-queries';
import { AccountReadFeedback, AccountWriteFeedback } from './registry-account-feedback';

const SUBJECTS: Record<AccountSettingName, string> = {
  BASIC_SCAN_TYPE_VERSION: 'Basic scan version',
  REGISTRY_POLICY_SCOPE: 'Registry policy scope',
  BLOB_MOUNTING: 'Blob mounting',
};

const BLOB_OPTIONS = [
  { value: 'ENABLED', label: 'ENABLED', description: 'Set blob mounting to ENABLED.' },
  { value: 'DISABLED', label: 'DISABLED', description: 'Set blob mounting to DISABLED.' },
];

function changedSetting(
  name: AccountSettingName,
  canChangeToV2: boolean,
  current: string | undefined,
  choice: string | undefined,
): AccountSettingChange | undefined {
  if (name === 'REGISTRY_POLICY_SCOPE' && canChangeToV2) return { name, value: 'V2' };
  if (name === 'BLOB_MOUNTING' && choice !== current && (choice === 'ENABLED' || choice === 'DISABLED')) {
    return { name, value: choice };
  }
}

export function RegistryAccountSection({ connection }: { connection: AreaConnection }) {
  return (
    <Container header={<Header variant="h2">Account settings</Header>}>
      <SpaceBetween size="l" key={connection.engineOrigin}>
        <AccountSettingRow name="BASIC_SCAN_TYPE_VERSION" connection={connection} />
        <AccountSettingRow name="REGISTRY_POLICY_SCOPE" connection={connection} />
        <AccountSettingRow name="BLOB_MOUNTING" connection={connection} />
      </SpaceBetween>
    </Container>
  );
}

function AccountSettingRow({ connection, name }: { connection: AreaConnection; name: AccountSettingName }) {
  const subject = SUBJECTS[name];
  const labelId = useId();
  const endpoint = connection.engineOrigin;
  const pageSignal = usePageSignal();
  const flash = usePageFlash();
  const read = useAccountSetting(endpoint, name);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [writeFailure, setWriteFailure] = useState<{ failure: RequestFailure }>();
  const [writeUnavailable, setWriteUnavailable] = useState(false);

  const scope = name === 'REGISTRY_POLICY_SCOPE';
  const current = read.setting?.value;
  const choice = draft ?? current;
  const canChangeToV2 = read.setting?.canChangeToV2 === true;
  const canEdit = read.setting !== undefined && (name === 'BLOB_MOUNTING' || canChangeToV2);
  const showEdit = canEdit || (editing && read.setting === undefined);
  const readUnavailable = read.failure?.kind === 'not-implemented';
  const change = changedSetting(name, canChangeToV2, current, choice);

  function handleEdit() {
    setDraft(undefined);
    setWriteFailure(undefined);
    setEditing(true);
    read.refresh();
  }

  function handleDismiss() {
    if (!inFlight.current) setEditing(false);
  }

  function handleRefresh() {
    setEditing(false);
    read.refresh();
  }

  async function handleSave() {
    if (endpoint === undefined || !canEdit || change === undefined || inFlight.current || writeUnavailable) return;

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setWriteFailure(undefined);
    try {
      await putAccountSetting(endpoint, change, signal);
      if (signal.aborted) return;
      flash.show([{ type: 'success', content: `${subject} saved.` }]);
      handleRefresh();
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, PUT_ACCOUNT_SETTING);
      setWriteFailure({ failure });
      if (failure.kind === 'not-implemented') setWriteUnavailable(true);
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  const readFeedback = (
    <AccountReadFeedback
      subject={subject}
      loading={read.loading}
      failure={read.failure}
      connection={connection}
      onRetry={read.refresh}
    />
  );
  const options = BLOB_OPTIONS.map((option) => ({ ...option, disabled: pending || writeUnavailable }));
  if (current !== undefined && !BLOB_OPTIONS.some((option) => option.value === current)) {
    options.unshift({
      value: current,
      label: current,
      description: "Not in the emulator's list",
      disabled: pending || writeUnavailable,
    });
  }

  return (
    <section aria-labelledby={labelId}>
      <SpaceBetween size="xs">
        <Header
          variant="h3"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel={`Refresh ${subject.toLowerCase()}`}
                disabled={readUnavailable || pending || endpoint === undefined}
                disabledReason={
                  readUnavailable ? `${GET_ACCOUNT_SETTING} is not implemented by the emulator.` : undefined
                }
                onClick={handleRefresh}
              />
              {showEdit && (
                <Button
                  ariaLabel={scope ? 'Change to V2' : 'Edit blob mounting'}
                  disabled={writeUnavailable || read.setting === undefined || pending}
                  disabledReason={
                    writeUnavailable ? `${PUT_ACCOUNT_SETTING} is not implemented by the emulator.` : undefined
                  }
                  onClick={handleEdit}
                >
                  {scope ? 'Change to V2' : 'Edit'}
                </Button>
              )}
            </SpaceBetween>
          }
        >
          <span id={labelId}>{subject}</span>
        </Header>
        {read.setting === undefined ? (
          readFeedback
        ) : (
          <>
            <ValueText kind="fixed" value={current} />
            {name === 'BASIC_SCAN_TYPE_VERSION' && <Box>No other basic scan version is available.</Box>}
          </>
        )}
      </SpaceBetween>
      {editing && showEdit && (
        <AreaModal
          visible
          header={scope ? 'Change registry policy scope to V2' : 'Edit blob mounting'}
          closeAriaLabel="Close"
          onDismiss={handleDismiss}
          footer={
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="link" disabled={pending} onClick={handleDismiss}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={pending}
                  loadingText="Saving changes"
                  disabled={!canEdit || change === undefined || writeUnavailable}
                  disabledReason={
                    writeUnavailable ? `${PUT_ACCOUNT_SETTING} is not implemented by the emulator.` : undefined
                  }
                  onClick={() => void handleSave()}
                >
                  Save changes
                </Button>
              </SpaceBetween>
            </Box>
          }
        >
          <SpaceBetween size="m">
            {read.setting === undefined ? (
              readFeedback
            ) : scope ? (
              <Box variant="p">
                The emulator does not accept V1 again once V2 is set. Change the registry policy scope to V2?
              </Box>
            ) : (
              <FormField label="Blob mounting">
                <RadioGroup items={options} value={choice ?? null} onChange={({ detail }) => setDraft(detail.value)} />
              </FormField>
            )}
            {writeFailure && <AccountWriteFeedback refusal={writeFailure} subject={subject} endpoint={endpoint} />}
          </SpaceBetween>
        </AreaModal>
      )}
    </section>
  );
}
