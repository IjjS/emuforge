import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useLayoutEffect, useRef, useState } from 'react';

import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaModal } from '../../../components/area-modal';
import { NameText } from '../../../components/name-text';
import {
  DELETE_FUNCTION_CONCURRENCY,
  deleteFunctionConcurrency,
  PUT_FUNCTION_CONCURRENCY,
  putFunctionConcurrency,
} from '../api';
import { guardWrite, useOutageCheck, type WriteRefusal } from '../configuration-drafts';
import { CONCURRENCY_UNAVAILABLE, ConcurrencyFailure } from './concurrency-failure';
import { UnsentRefusal } from './unsent-refusal';

export const REMOVE_RESERVATION = 'Remove reservation';
export const SET_RESERVATION = 'Set reserved concurrency';
export const EDIT_RESERVATION = 'Edit reserved concurrency';
export const ZERO_RESERVATION_WARNING = 'With 0 reserved, synchronous invocations are refused.';
const RULE = 'Enter a whole number from 0 to 2147483647.';

export type ConcurrencyAction = { kind: 'edit'; initial: number | null } | { kind: 'remove' };

interface ConcurrencyDialogProps {
  action: ConcurrencyAction;
  name: string;
  endpoint: string;
  available: boolean;
  /** Why the action is unavailable while not `available`. */
  unavailableReason: string | undefined;
  /** The latest health check, which tells an engine outage during a submission. */
  result: CheckResult | undefined;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnavailable: (kind: ConcurrencyAction['kind']) => void;
}

export function ConcurrencyDialog({
  action,
  name,
  endpoint,
  available,
  unavailableReason,
  result,
  onClose,
  onSaved,
  onUnavailable,
}: ConcurrencyDialogProps) {
  const removing = action.kind === 'remove';
  const initial = action.kind === 'edit' ? action.initial : null;
  const title = removing ? REMOVE_RESERVATION : initial === null ? SET_RESERVATION : EDIT_RESERVATION;
  const [draft, setDraft] = useState(initial?.toString() ?? '');
  const [invalid, setInvalid] = useState(false);
  const [refusal, setRefusal] = useState<WriteRefusal>();
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController>(null);
  const checkOutage = useOutageCheck(result);
  const input = useRef<InputProps.Ref>(null);
  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );

  const handleDismiss = () => {
    if (request.current === null) onClose();
  };
  const value = Number(draft);
  const unchanged = !removing && value === initial && /^\d+$/.test(draft);
  const unsupported = refusal?.failure.kind === 'not-implemented';

  const handleSubmit = async () => {
    if (request.current !== null || !available || unsupported) return;
    if (!removing && (!/^\d+$/.test(draft) || value > 2147483647)) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    if (!removing && value === initial) return;

    const controller = new AbortController();
    const { signal } = controller;
    const write = guardWrite(controller, checkOutage());
    request.current = controller;
    setPending(true);
    setRefusal(undefined);
    try {
      await write.send((signal) =>
        removing
          ? deleteFunctionConcurrency(endpoint, name, signal)
          : putFunctionConcurrency(endpoint, name, value, signal),
      );
      if (!signal.aborted) onSaved(removing ? 'Reservation removed.' : `Reserved concurrency set to ${value}.`);
    } catch (error) {
      const refused = write.refusal(removing ? DELETE_FUNCTION_CONCURRENCY : PUT_FUNCTION_CONCURRENCY, error);
      if (refused === undefined) return;
      setRefusal(refused);
      if (refused.failure.kind === 'not-implemented') onUnavailable(action.kind);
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
      header={title}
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
              loadingText={removing ? 'Removing reservation' : 'Saving'}
              disabled={!pending && (!available || unsupported || unchanged)}
              disabledReason={unsupported ? CONCURRENCY_UNAVAILABLE : available ? undefined : unavailableReason}
              onClick={() => void handleSubmit()}
            >
              {removing ? REMOVE_RESERVATION : 'Save'}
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
            <ConcurrencyFailure endpoint={endpoint} failure={refusal.failure} occurrence={refusal} />
          ))}
        {removing ? (
          <Box variant="p">
            Remove the reservation for <NameText name={name} />?
          </Box>
        ) : (
          <>
            <FormField label="Reserved concurrency" constraintText={RULE} errorText={invalid ? RULE : undefined}>
              <Input
                ref={input}
                inputMode="numeric"
                value={draft}
                readOnly={pending}
                onChange={({ detail }) => {
                  setDraft(detail.value);
                  setInvalid(false);
                }}
              />
            </FormField>
            <Box variant="p">{ZERO_RESERVATION_WARNING}</Box>
          </>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
