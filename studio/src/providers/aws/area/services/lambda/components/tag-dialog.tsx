import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useLayoutEffect, useRef, useState } from 'react';

import {
  AwsMutationInterrupted,
  bindAwsMutationAuthorization,
  reportedNotImplementedMessage,
  reportedServiceCode,
  type RequestFailure,
  requestFailure,
} from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem, Code } from '../../../components/failure-states';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import type { TagRow } from '../../../lib/tag-rows';
import { LIST_TAGS, listFunctionTags, TAG_RESOURCE, tagFunction, UNTAG_RESOURCE, untagFunction } from '../api';
import { useOutageCheck, useSubmissionCheck } from '../configuration-drafts';
import { checkFunctionTag, TAG_LENGTHS } from '../tag-form';

export type TagAction = { kind: 'add' } | { kind: 'remove'; key: string };

interface TagDialogProps {
  action: TagAction;
  name: string;
  arn: string;
  endpoint: string;
  tags: readonly TagRow[];
  available: boolean;
  /** Why the action is unavailable while not `available`. */
  unavailableReason: string | undefined;
  /** The connection session a submission belongs to. */
  session: string | undefined;
  /** The latest health check, which tells an engine outage during a submission. */
  result: CheckResult | undefined;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function TagDialog({
  action,
  name,
  arn,
  endpoint,
  tags,
  available,
  unavailableReason,
  session,
  result,
  onClose,
  onSaved,
}: TagDialogProps) {
  const adding = action.kind === 'add';
  const title = adding ? 'Add tag' : 'Remove tag';
  const [tag, setTag] = useState<TagRow>({ key: '', value: '' });
  const [errors, setErrors] = useState<ReturnType<typeof checkFunctionTag>>();
  const [failure, setFailure] = useState<FlashItem>();
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController>(null);
  const checkSubmission = useSubmissionCheck(available, session);
  const checkOutage = useOutageCheck(result);
  const keyInput = useRef<InputProps.Ref>(null);
  const valueInput = useRef<InputProps.Ref>(null);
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

  const validate = (current: readonly TagRow[]) => {
    const checked = checkFunctionTag(tag, current);
    setErrors(checked);
    if (checked.key !== undefined) keyInput.current?.focus();
    else if (checked.value !== undefined) valueInput.current?.focus();
    return checked.key === undefined && checked.value === undefined;
  };

  const handleSubmit = async () => {
    if (request.current !== null || !available) return;
    setFailure(undefined);
    if (adding && !validate(tags)) return;

    const isCurrent = checkSubmission();
    const hadOutage = checkOutage();
    const controller = new AbortController();
    const { signal } = controller;
    // Called right before each attempt of the write leaves the browser, however long it waited for the engine's
    // session. An outage ends the submission; a tag reading that starts later does not stop a write already sent.
    let dispatching = false;
    let sent = false;
    const mayDispatch = () => {
      if (!dispatching) return true;
      if (sent ? hadOutage() : !isCurrent()) return false;
      sent = true;
      return true;
    };
    const dispose = bindAwsMutationAuthorization(controller, {
      cancelInFlight: true,
      isEmulatorCurrent: mayDispatch,
    });
    // No write was sent, so the refusal names the engine and no failed operation.
    const refuseUnsent = () => {
      if (hadOutage()) {
        setFailure(actionFailureItem({ kind: 'engine-did-not-answer', operation }, operation, endpoint));
      }
    };
    request.current = controller;
    setPending(true);
    let operation = adding ? LIST_TAGS : UNTAG_RESOURCE;
    try {
      if (action.kind === 'add') {
        const current = await listFunctionTags(endpoint, arn, signal);
        // The engine can go and come back while the tags are read. Only a new submission may write then.
        if (signal.aborted) return;
        if (!isCurrent()) {
          refuseUnsent();
          return;
        }
        if (!validate(current)) return;
        operation = TAG_RESOURCE;
        const written = tagFunction(endpoint, arn, tag, signal);
        // The call has made its own check on entry. Every later one is at the dispatch of an attempt.
        dispatching = true;
        await written;
        if (!signal.aborted) onSaved(`Tag ${tag.key} added.`);
      } else {
        await untagFunction(endpoint, arn, action.key, signal);
        if (!signal.aborted) onSaved(`Tag ${action.key} removed.`);
      }
    } catch (error) {
      if (signal.aborted) {
        // Only `mayDispatch` aborts with the emulator's reason. Going offline or leaving the dialog says nothing here.
        const heldBack = signal.reason instanceof AwsMutationInterrupted && signal.reason.connection === 'emulator';
        if (!heldBack) return;
        if (!sent) {
          refuseUnsent();
          return;
        }
      }
      // An outage that holds back a further attempt leaves the attempt already sent as the failed operation.
      const refused: RequestFailure = signal.aborted
        ? { kind: 'engine-did-not-answer', operation }
        : requestFailure(operation, error);
      const summary = actionFailureItem(refused, refused.operation, endpoint);
      const code = reportedServiceCode(refused);
      const unreachable = refused.kind === 'engine-did-not-answer' || refused.kind === 'emulator-did-not-answer';
      setFailure({
        ...summary,
        content: (
          <>
            {unreachable && (
              <>
                <Code>{refused.operation}</Code> failed.{' '}
              </>
            )}
            {code !== undefined && refused.kind !== 'other' && (
              <>
                <Code>{code}</Code>.{' '}
              </>
            )}
            {summary.content}
            {refused.kind === 'not-implemented' && reportedNotImplementedMessage(refused) !== undefined && (
              <> {reportedNotImplementedMessage(refused)}</>
            )}
          </>
        ),
      });
    } finally {
      dispose();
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
              loadingText={adding ? 'Saving' : 'Removing tag'}
              disabled={!available && !pending}
              disabledReason={available ? undefined : unavailableReason}
              onClick={() => void handleSubmit()}
            >
              {adding ? 'Save' : 'Remove tag'}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {failure !== undefined && (
          <DialogRefusal occurrence={failure}>
            <Alert type={failure.type} header={failure.header}>
              {failure.content}
            </Alert>
          </DialogRefusal>
        )}
        {action.kind === 'add' ? (
          <>
            <FormField
              label="Key"
              constraintText={`${TAG_LENGTHS} Tag keys cannot start with aws:.`}
              errorText={errors?.key}
            >
              <Input
                ref={keyInput}
                value={tag.key}
                readOnly={pending}
                onChange={({ detail }) => setTag({ ...tag, key: detail.value })}
              />
            </FormField>
            <FormField label="Value" description="Optional" errorText={errors?.value}>
              <Input
                ref={valueInput}
                value={tag.value}
                readOnly={pending}
                onChange={({ detail }) => setTag({ ...tag, value: detail.value })}
              />
            </FormField>
          </>
        ) : (
          <Box variant="p">
            Remove tag <ValueText kind="name" value={action.key} /> from <ValueText kind="name" value={name} />?
          </Box>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
