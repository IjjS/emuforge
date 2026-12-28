import { KeySpec, KeyUsageType, OriginType } from '@aws-sdk/client-kms';
import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import RadioGroup from '@cloudscape-design/components/radio-group';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { createKeyOfKind } from '../api';
import {
  checkInitialSettings,
  EMPTY_INITIAL_SETTINGS,
  hasInitialSettings,
  type InitialSettingsDraft,
} from '../components/initial-settings/initial-settings';
import { InitialSettingsFields, type InitialSettingsRef } from '../components/initial-settings/initial-settings-fields';
import { IMPORT_NOT_IMPLEMENTED, importsKeySpec } from '../import-api';
import {
  DEFAULT_KEY_ORIGIN,
  DEFAULT_KEY_SPEC,
  KEY_ORIGINS,
  KEY_SPECS,
  regionModes,
  specDescription,
  usageAfterSpecChange,
  usageDescription,
  usageNeeded,
  usagesOf,
  type KeyOrigin,
} from '../key-kinds';
import { LIFECYCLE_OPERATIONS } from '../lifecycle-api';
import { KEY_LIST_PATH, keyPath, KEYS_PATH, samePlacePath } from '../paths';
import { KMS_KEYS } from '../queries';
import { RegionSection } from '../region-field';
import { useRegionScope, type RegionScope } from '../region-scope';

export const KEY_CREATE_PATH = `${KEYS_PATH}/keys/create`;
export const KEY_CREATE_TITLE = 'Create key';

const OPERATION = LIFECYCLE_OPERATIONS.create;

export const MULTI_REGION_DESCRIPTION = 'The emulator gives the key an id that starts with mrk-.';

const SPEC_OPTIONS: SelectProps.Option[] = KEY_SPECS.map((spec) => ({
  value: spec,
  label: spec,
  description: specDescription(spec),
}));

/** Why nothing can be created while the address's Region is not accepted. */
const REGION_REASONS: Record<Exclude<RegionScope['status'], 'accepted'>, string> = {
  checking: 'Wait for the Region to be checked.',
  failed: 'Retry the Region check first.',
  invalid: 'Choose a Region first.',
};

/** What the form holds. It outlives a change of Region, which only retargets it. */
interface KeyDraft extends InitialSettingsDraft {
  spec: KeySpec;
  usage: KeyUsageType | undefined;
  origin: KeyOrigin;
  multiRegion: boolean;
}

const EMPTY_DRAFT: KeyDraft = {
  ...EMPTY_INITIAL_SETTINGS,
  spec: DEFAULT_KEY_SPEC,
  usage: KeyUsageType.ENCRYPT_DECRYPT,
  origin: DEFAULT_KEY_ORIGIN,
  multiRegion: false,
};

/** The choices a 501 is about. Another combination of them can still be created. */
function configurationOf({ spec, usage, origin, multiRegion, policyMode, bypassLockoutCheck }: KeyDraft): string {
  return JSON.stringify([spec, usage, origin, multiRegion, policyMode, bypassLockoutCheck]);
}

/** The form for one Region. Its request, its refusals and a 501 belong to that Region and leave with it. */
function CreateKeyForm({
  connection,
  scope,
  draft,
  pending,
  onChange,
  onPending,
}: {
  connection: AreaConnection;
  scope: RegionScope;
  draft: KeyDraft;
  pending: boolean;
  onChange: (change: Partial<KeyDraft>) => void;
  onPending: (pending: boolean) => void;
}) {
  const { spec, usage, origin, multiRegion } = draft;
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const listPath = samePlacePath(KEY_LIST_PATH, query);
  const flash = usePageFlash();
  const queryClient = useQueryClient();
  const signalForPage = usePageSignal();
  const inFlight = useRef(false);
  const [tried, setTried] = useState(false);
  const usageRef = useRef<SelectProps.Ref>(null);
  const settingsRef = useRef<InitialSettingsRef>(null);
  const [unavailable, setUnavailable] = useState<readonly string[]>([]);
  const [asking, setAsking] = useState(false);
  const [failureFocus, setFailureFocus] = useState<{ element: HTMLElement }>();
  const endpoint = connection.engineOrigin;
  const connected = connection.result === undefined || connection.result.kind === 'connected';
  const configuration = configurationOf(draft);
  const blockedReason = unavailable.includes(configuration)
    ? `Not implemented by the emulator (${OPERATION}) for these choices.`
    : scope.status === 'accepted'
      ? undefined
      : REGION_REASONS[scope.status];

  useLayoutEffect(() => {
    const element = failureFocus?.element;
    if (element !== undefined && element.ownerDocument.activeElement === element) {
      element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [failureFocus]);

  const initial = checkInitialSettings(draft);
  const usageError = usage === undefined ? `${usageNeeded(spec)}` : undefined;

  // The emulator creates such a key and then takes no material for it, so the key never leaves PendingImport.
  const neverUsable = origin === OriginType.EXTERNAL && !importsKeySpec({ KeyId: undefined, KeySpec: spec });

  const handleSpecChange = (next: KeySpec) => onChange({ spec: next, usage: usageAfterSpecChange(next, usage) });

  const handleCancel = () => {
    const touched =
      spec !== DEFAULT_KEY_SPEC || origin !== DEFAULT_KEY_ORIGIN || multiRegion || hasInitialSettings(draft);
    if (touched) setAsking(true);
    else void navigate(listPath);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (endpoint === undefined || !connected || blockedReason !== undefined || inFlight.current) return;
    if (scope.status !== 'accepted') return;
    const { region } = scope;
    setTried(true);
    if (usage === undefined) {
      usageRef.current?.focus();
      return;
    }
    if (initial.firstInvalid !== undefined) {
      settingsRef.current?.focusInvalid(initial);
      return;
    }
    const form = event.currentTarget;
    const active = form.ownerDocument.activeElement;
    const initiatingFocus = active instanceof HTMLElement && form.contains(active) ? active : undefined;
    const signal = signalForPage();
    inFlight.current = true;
    onPending(true);
    let keyId: string;
    try {
      keyId = await createKeyOfKind(
        endpoint,
        { spec, usage, origin, multiRegion, ...initial.settings },
        signal,
        region,
      );
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, OPERATION);
      if (reason.kind === 'not-implemented') setUnavailable((all) => [...all, configuration]);
      flash.show([actionFailureItem(reason, 'Key creation', endpoint)]);
      if (initiatingFocus !== undefined && form.ownerDocument.activeElement === initiatingFocus) {
        setFailureFocus({ element: initiatingFocus });
      }
      return;
    } finally {
      inFlight.current = false;
      if (!signal.aborted) onPending(false);
    }
    if (signal.aborted) return;
    void queryClient.invalidateQueries({ queryKey: KMS_KEYS.listIn(region) });
    flash.handOver(keyPath(keyId, region), [{ type: 'success', content: 'Key created.' }]);
  };

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                disabled={endpoint === undefined || !connected || blockedReason !== undefined}
                {...(blockedReason === undefined ? {} : { disabledReason: blockedReason })}
              >
                Create key
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Key configuration</Header>}>
              <SpaceBetween size="l">
                <FormField label="Key spec" description="The kind of key material the key holds.">
                  <Select
                    options={SPEC_OPTIONS}
                    selectedOption={SPEC_OPTIONS.find((option) => option.value === spec) ?? null}
                    disabled={pending}
                    onChange={({ detail }) => handleSpecChange(detail.selectedOption.value as KeySpec)}
                  />
                </FormField>
                <FormField label="Key usage" errorText={tried ? usageError : undefined}>
                  <Select
                    ref={usageRef}
                    options={usagesOf(spec).map((each) => ({
                      value: each,
                      label: each,
                      description: usageDescription(spec, each),
                    }))}
                    selectedOption={
                      usage === undefined
                        ? null
                        : { value: usage, label: usage, description: usageDescription(spec, usage) }
                    }
                    placeholder={usageNeeded(spec).replace(/\.$/, '')}
                    invalid={tried && usageError !== undefined}
                    disabled={pending}
                    onChange={({ detail }) => onChange({ usage: detail.selectedOption.value as KeyUsageType })}
                  />
                </FormField>
                <FormField label="Key material origin">
                  <RadioGroup
                    value={origin}
                    items={KEY_ORIGINS.map((each) => ({ ...each, disabled: pending }))}
                    onChange={({ detail }) => onChange({ origin: detail.value as KeyOrigin })}
                  />
                </FormField>
                {neverUsable && (
                  <Alert type="warning" header={IMPORT_NOT_IMPLEMENTED}>
                    The emulator imports no material for {spec} keys, so this key would stay in PendingImport and could
                    not be used. Choose “Generated by KMS” or another key spec to create a key you can use.
                  </Alert>
                )}
                <SpaceBetween size="s">
                  <Checkbox
                    checked={multiRegion}
                    disabled={pending}
                    description={MULTI_REGION_DESCRIPTION}
                    onChange={({ detail }) => onChange({ multiRegion: detail.checked })}
                  >
                    Multi-Region key
                  </Checkbox>
                  <KeyValuePairs
                    ariaLabel="Region modes"
                    columns={2}
                    items={regionModes(scope.choice?.name ?? 'the chosen Region').map(({ label, description }) => ({
                      label,
                      value: description,
                    }))}
                  />
                </SpaceBetween>
              </SpaceBetween>
            </Container>
            <InitialSettingsFields
              ref={settingsRef}
              value={draft}
              check={initial}
              showErrors={tried}
              disabled={pending}
              onChange={onChange}
            />
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={asking}
        onAnswer={(answer) => {
          setAsking(false);
          if (answer === 'discard') void navigate(listPath);
        }}
      />
    </>
  );
}

export function CreateKeyPage({ connection }: ScreenPageProps) {
  useShowsResources('keys');
  const scope = useRegionScope(connection);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const formKey = JSON.stringify([connection.engineOrigin, scope.visit]);
  const [pendingForm, setPendingForm] = useState<string>();
  const pending = pendingForm === formKey;

  return (
    <SpaceBetween size="l">
      <Header variant="h1">{KEY_CREATE_TITLE}</Header>
      <Container>
        <RegionSection connection={connection} scope={scope} held={pending ? 'The key is being created.' : undefined} />
      </Container>
      <CreateKeyForm
        key={formKey}
        connection={connection}
        scope={scope}
        draft={draft}
        pending={pending}
        onChange={(change) => setDraft((current) => ({ ...current, ...change }))}
        onPending={(next) => setPendingForm(next ? formKey : undefined)}
      />
    </SpaceBetween>
  );
}
