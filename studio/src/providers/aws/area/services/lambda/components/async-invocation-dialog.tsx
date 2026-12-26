import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useLayoutEffect, useRef, useState } from 'react';

import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaModal } from '../../../components/area-modal';
import {
  PUT_FUNCTION_EVENT_INVOKE_CONFIG,
  putAsyncInvocation,
  UPDATE_FUNCTION_EVENT_INVOKE_CONFIG,
  updateAsyncInvocation,
  type AsyncInvocationSettings,
} from '../api';
import {
  EDIT_ASYNC_INVOCATION,
  MAXIMUM_EVENT_AGE,
  MAXIMUM_RETRY_ATTEMPTS,
  RETRY_OPTIONS,
  UNSET_RETRIES,
} from '../async-invocation-form';
import { guardWrite, useOutageCheck, type WriteRefusal } from '../configuration-drafts';
import { AsyncInvocationFailure } from './async-invocation-failure';
import { UnsentRefusal } from './unsent-refusal';

const RETRY_RULE = 'Choose 0, 1 or 2 retries.';
const AGE_RULE = 'Enter a whole number from 60 to 21600 seconds.';

interface AsyncInvocationDialogProps {
  initial: AsyncInvocationSettings | null;
  name: string;
  endpoint: string;
  available: boolean;
  /** Why the action is unavailable while not `available`. */
  unavailableReason: string | undefined;
  /** The latest health check, which tells an engine outage during a submission. */
  result: CheckResult | undefined;
  onClose: () => void;
  onSaved: () => void;
  onUnavailable: () => void;
}

export function AsyncInvocationDialog({
  initial,
  name,
  endpoint,
  available,
  unavailableReason,
  result,
  onClose,
  onSaved,
  onUnavailable,
}: AsyncInvocationDialogProps) {
  const creating = initial === null;
  const initialRetry = initial?.maximumRetryAttempts;
  const initialAge = initial?.maximumEventAgeInSeconds;
  const [retries, setRetries] = useState(initialRetry);
  const [age, setAge] = useState(initialAge?.toString() ?? '');
  const [invalidAge, setInvalidAge] = useState(false);
  const [refusal, setRefusal] = useState<WriteRefusal>();
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController>(null);
  const checkOutage = useOutageCheck(result);
  const ageInput = useRef<InputProps.Ref>(null);
  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );

  const ageValue = age === '' ? undefined : Number(age);
  const validAge =
    ageValue === undefined ? initialAge === undefined : /^\d+$/.test(age) && ageValue >= 60 && ageValue <= 21600;
  const unchanged = validAge && retries === initialRetry && ageValue === initialAge;
  const unsupported = refusal?.failure.kind === 'not-implemented';

  const handleDismiss = () => {
    if (request.current === null) onClose();
  };

  const handleSave = async () => {
    if (request.current !== null || !available || unsupported || unchanged) return;
    if (!validAge) {
      setInvalidAge(true);
      ageInput.current?.focus();
      return;
    }

    const changes: AsyncInvocationSettings = {};
    if (retries !== undefined && retries !== initialRetry) changes.maximumRetryAttempts = retries;
    if (ageValue !== undefined && ageValue !== initialAge) changes.maximumEventAgeInSeconds = ageValue;

    const controller = new AbortController();
    const { signal } = controller;
    const write = guardWrite(controller, checkOutage());
    request.current = controller;
    setPending(true);
    setRefusal(undefined);
    try {
      const save = creating ? putAsyncInvocation : updateAsyncInvocation;
      await write.send((signal) => save(endpoint, name, changes, signal));
      if (!signal.aborted) onSaved();
    } catch (error) {
      const operation = creating ? PUT_FUNCTION_EVENT_INVOKE_CONFIG : UPDATE_FUNCTION_EVENT_INVOKE_CONFIG;
      const refused = write.refusal(operation, error);
      if (refused === undefined) return;
      setRefusal(refused);
      if (refused.failure.kind === 'not-implemented') onUnavailable();
    } finally {
      write.dispose();
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  };

  return (
    <AreaModal
      visible
      header={EDIT_ASYNC_INVOCATION}
      closeAriaLabel="Close"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={pending}
              loadingText="Saving"
              disabled={!pending && (!available || unsupported || unchanged)}
              disabledReason={
                unsupported ? 'Not implemented by the emulator' : available ? undefined : unavailableReason
              }
              onClick={() => void handleSave()}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {refusal !== undefined &&
          (refusal.unsent ? (
            <UnsentRefusal endpoint={endpoint} refusal={refusal} />
          ) : (
            <AsyncInvocationFailure endpoint={endpoint} failure={refusal.failure} occurrence={refusal} />
          ))}
        <FormField label={MAXIMUM_RETRY_ATTEMPTS} constraintText={RETRY_RULE}>
          <Select
            options={initialRetry === undefined ? [UNSET_RETRIES, ...RETRY_OPTIONS] : RETRY_OPTIONS}
            selectedOption={
              retries === undefined
                ? UNSET_RETRIES
                : (RETRY_OPTIONS.find(({ value }) => value === String(retries)) ?? null)
            }
            selectedAriaLabel="Selected"
            disabled={pending}
            onChange={({ detail }) => {
              const value = detail.selectedOption.value;
              setRetries(value === '' ? undefined : Number(value));
            }}
          />
        </FormField>
        <FormField label={MAXIMUM_EVENT_AGE} constraintText={AGE_RULE} errorText={invalidAge ? AGE_RULE : undefined}>
          <Input
            ref={ageInput}
            inputMode="numeric"
            value={age}
            readOnly={pending}
            onChange={({ detail }) => {
              setAge(detail.value);
              setInvalidAge(false);
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
