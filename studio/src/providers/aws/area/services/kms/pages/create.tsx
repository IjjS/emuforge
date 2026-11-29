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
import { useNavigate } from 'react-router';

import { DiscardDialog } from '../../../components/discard-dialog';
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
import { KEY_LIST_PATH, keyPath, KEYS_PATH } from '../paths';
import { KMS_KEYS } from '../queries';

export const KEY_CREATE_PATH = `${KEYS_PATH}/keys/create`;
export const KEY_CREATE_TITLE = 'Create key';

const OPERATION = LIFECYCLE_OPERATIONS.create;

export const MULTI_REGION_DESCRIPTION = 'The emulator gives the key an id that starts with mrk-.';

const SPEC_OPTIONS: SelectProps.Option[] = KEY_SPECS.map((spec) => ({
  value: spec,
  label: spec,
  description: specDescription(spec),
}));

export function CreateKeyPage({ connection }: ScreenPageProps) {
  useShowsResources('keys');
  const navigate = useNavigate();
  const flash = usePageFlash();
  const queryClient = useQueryClient();
  const signalForPage = usePageSignal();
  const inFlight = useRef(false);
  const [description, setDescription] = useState('');
  const [spec, setSpec] = useState<KeySpec>(DEFAULT_KEY_SPEC);
  const [usage, setUsage] = useState<KeyUsageType | undefined>(KeyUsageType.ENCRYPT_DECRYPT);
  const [multiRegion, setMultiRegion] = useState(false);
  const [tags, setTags] = useState<TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const usageRef = useRef<SelectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failureFocus, setFailureFocus] = useState<{ element: HTMLElement }>();
  const endpoint = connection.engineOrigin;
  const connected = connection.result === undefined || connection.result.kind === 'connected';

  useLayoutEffect(() => {
    const element = failureFocus?.element;
    if (element !== undefined && element.ownerDocument.activeElement === element) {
      element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [failureFocus]);

  const checkedTags = checkTagRows(tags, undefined, { awsPrefix: true });
  const usageError = usage === undefined ? `${usageNeeded(spec)}` : undefined;

  const handleSpecChange = (next: KeySpec) => {
    setSpec(next);
    setUsage(usageAfterSpecChange(next, usage));
  };

  const handleCancel = () => {
    const touched = description !== '' || spec !== DEFAULT_KEY_SPEC || multiRegion || tags.length > 0;
    if (touched) setAsking(true);
    else void navigate(KEY_LIST_PATH);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (endpoint === undefined || !connected || unavailable || inFlight.current) return;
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
    setPending(true);
    let keyId: string;
    try {
      keyId = await createKeyOfKind(
        endpoint,
        { spec, usage, multiRegion, description, tags: checkedTags.tags },
        signal,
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
      if (!signal.aborted) setPending(false);
    }
    if (signal.aborted) return;
    void queryClient.invalidateQueries({ queryKey: KMS_KEYS.list });
    flash.handOver(keyPath(keyId), [{ type: 'success', content: 'Key created.' }]);
  };

  return (
    <SpaceBetween size="l">
      <Header variant="h1">{KEY_CREATE_TITLE}</Header>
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
                disabled={endpoint === undefined || !connected || unavailable}
                {...(unavailable ? { disabledReason: `Not implemented by the emulator (${OPERATION})` } : {})}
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
                    onChange={({ detail }) => setUsage(detail.selectedOption.value as KeyUsageType)}
                  />
                </FormField>
                <Checkbox
                  checked={multiRegion}
                  disabled={pending}
                  description={MULTI_REGION_DESCRIPTION}
                  onChange={({ detail }) => setMultiRegion(detail.checked)}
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
                  onChange={({ detail }) => setDescription(detail.value)}
                />
              </FormField>
            </Container>
            <TagsField
              ref={tagsRef}
              rows={tags}
              errors={tried ? checkedTags.errors : undefined}
              disabled={pending}
              onChange={setTags}
            />
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={asking}
        onAnswer={(answer) => {
          setAsking(false);
          if (answer === 'discard') void navigate(KEY_LIST_PATH);
        }}
      />
    </SpaceBetween>
  );
}
