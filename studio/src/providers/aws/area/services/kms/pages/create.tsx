import { KeySpec, KeyUsageType } from '@aws-sdk/client-kms';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { createKeyOfKind } from '../api';
import {
  DEFAULT_KEY_SPEC,
  KEY_SPECS,
  specDescription,
  usageAfterSpecChange,
  usageDescription,
  usageNeeded,
  usagesOf,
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
interface KeyDraft {
  description: string;
  spec: KeySpec;
  usage: KeyUsageType | undefined;
  multiRegion: boolean;
  tags: TagRow[];
}

const EMPTY_DRAFT: KeyDraft = {
  description: '',
  spec: DEFAULT_KEY_SPEC,
  usage: KeyUsageType.ENCRYPT_DECRYPT,
  multiRegion: false,
  tags: [],
};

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
  const { description, spec, usage, multiRegion, tags } = draft;
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const listPath = samePlacePath(KEY_LIST_PATH, query);
  const flash = usePageFlash();
  const queryClient = useQueryClient();
  const signalForPage = usePageSignal();
  const inFlight = useRef(false);
  const [tried, setTried] = useState(false);
  const usageRef = useRef<SelectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failureFocus, setFailureFocus] = useState<{ element: HTMLElement }>();
  const endpoint = connection.engineOrigin;
  const connected = connection.result === undefined || connection.result.kind === 'connected';
  const blockedReason = unavailable
    ? `Not implemented by the emulator (${OPERATION})`
    : scope.status === 'accepted'
      ? undefined
      : REGION_REASONS[scope.status];

  useLayoutEffect(() => {
    const element = failureFocus?.element;
    if (element !== undefined && element.ownerDocument.activeElement === element) {
      element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [failureFocus]);

  const checkedTags = checkTagRows(tags, undefined, { awsPrefix: true });
  const usageError = usage === undefined ? `${usageNeeded(spec)}` : undefined;

  const handleSpecChange = (next: KeySpec) => onChange({ spec: next, usage: usageAfterSpecChange(next, usage) });

  const handleCancel = () => {
    const touched = description !== '' || spec !== DEFAULT_KEY_SPEC || multiRegion || tags.length > 0;
    if (touched) setAsking(true);
    else void navigate(listPath);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (endpoint === undefined || !connected || unavailable || inFlight.current) return;
    if (scope.status !== 'accepted') return;
    const { region } = scope;
    setTried(true);
    if (usage === undefined) {
      usageRef.current?.focus();
      return;
    }
    if (checkedTags.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(checkedTags.firstInvalid);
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
        { spec, usage, multiRegion, description, tags: checkedTags.tags },
        signal,
        region,
      );
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, OPERATION);
      if (reason.kind === 'not-implemented') setUnavailable(true);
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
                <Checkbox
                  checked={multiRegion}
                  disabled={pending}
                  description={MULTI_REGION_DESCRIPTION}
                  onChange={({ detail }) => onChange({ multiRegion: detail.checked })}
                >
                  Multi-Region key
                </Checkbox>
                <KeyValuePairs columns={1} items={[{ label: 'Key material origin', value: 'Generated by KMS' }]} />
              </SpaceBetween>
            </Container>
            <Container>
              <FormField label="Description - optional">
                <Textarea
                  value={description}
                  disabled={pending}
                  onChange={({ detail }) => onChange({ description: detail.value })}
                />
              </FormField>
            </Container>
            <TagsField
              ref={tagsRef}
              rows={tags}
              errors={tried ? checkedTags.errors : undefined}
              disabled={pending}
              onChange={(rows) => onChange({ tags: rows })}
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
