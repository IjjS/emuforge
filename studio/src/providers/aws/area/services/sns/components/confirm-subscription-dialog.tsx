import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useId, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem, type ReadFailureState } from '../../../components/failure-states';
import { OPERATIONS, TOPIC_NOT_FOUND, type SubscriptionConfirmation } from '../api';
import { notImplementedReason } from '../format';

// "Confirm subscription" (issue 546, R2): the token of a subscription confirmation, sent with the current topic. The
// token alone decides which subscription is confirmed, so the dialog names no row. The topic page owns the request and
// its result, so both outlive the dialog, the tab and the list.

export const CONFIRM_SUBSCRIPTION = 'Confirm subscription';

export interface ConfirmSubscriptionDialogProps {
  engineOrigin: string | undefined;
  /** `ConfirmSubscription` is in flight: neither button acts, and the dialog stays. */
  pending: boolean;
  /** The emulator answered 501 to `ConfirmSubscription`. */
  unavailable: boolean;
  /** The topic's own read: in flight, or why it failed. */
  topicReading: boolean;
  topicFailure: ReadFailureState | undefined;
  /** The emulator answered 501 to `GetTopicAttributes`, whoever sent it: the topic cannot be read again. */
  topicReadRefused: boolean;
  /** Reads the topic again; sends no confirmation. */
  onReadTopic: () => void;
  /** Sends the confirmation: why it failed, or `undefined`. */
  onConfirm: (confirmation: Omit<SubscriptionConfirmation, 'topicArn'>) => Promise<RequestFailure | undefined>;
  onDismiss: () => void;
}

/** What to do about a request nobody answered. */
function recoveryOf(failure: RequestFailure): string | undefined {
  switch (failure.kind) {
    case 'emulator-did-not-answer':
      return 'Check that the emulator is running, then confirm again.';
    case 'engine-did-not-answer':
      return 'Check that the EmuForge engine is running, then confirm again.';
    default:
      return undefined;
  }
}

export function ConfirmSubscriptionDialog({
  engineOrigin,
  pending,
  unavailable,
  topicReading,
  topicFailure,
  topicReadRefused,
  onReadTopic,
  onConfirm,
  onDismiss,
}: ConfirmSubscriptionDialogProps) {
  const formId = useId();
  const tokenRef = useRef<InputProps.Ref>(null);
  const [token, setToken] = useState('');
  const [authenticate, setAuthenticate] = useState(false);
  const [missing, setMissing] = useState(false);
  const [refusal, setRefusal] = useState<RequestFailure>();
  const [rereadTopic, setRereadTopic] = useState(false);

  const handleSubmit = async () => {
    if (pending || unavailable) {
      return;
    }
    if (token.trim() === '') {
      setMissing(true);
      tokenRef.current?.focus();
      return;
    }
    setRefusal(undefined);
    setRereadTopic(false);
    setRefusal(await onConfirm(authenticate ? { token, authenticateOnUnsubscribe: true } : { token }));
  };
  const handleDismiss = () => {
    if (!pending) {
      onDismiss();
    }
  };

  const item = refusal && actionFailureItem(refusal, CONFIRM_SUBSCRIPTION, engineOrigin);
  const recovery = refusal && recoveryOf(refusal);
  const topicGone = refusal?.kind === 'other' && refusal.code === TOPIC_NOT_FOUND;

  return (
    <AreaModal
      visible
      header={CONFIRM_SUBSCRIPTION}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={unavailable}
              loading={pending}
              loadingText="Confirming subscription"
              form={formId}
              formAction="submit"
            >
              {CONFIRM_SUBSCRIPTION}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <SpaceBetween size="m">
          {item !== undefined && (
            <DialogRefusal occurrence={refusal}>
              <Alert
                type={item.type}
                header={item.header}
                action={
                  topicGone && (
                    <Button
                      formAction="none"
                      loading={topicReading}
                      loadingText="Reading topic"
                      disabled={topicReadRefused}
                      disabledReason={notImplementedReason(OPERATIONS.getTopicAttributes)}
                      onClick={() => {
                        setRereadTopic(true);
                        onReadTopic();
                      }}
                    >
                      Read topic again
                    </Button>
                  )
                }
              >
                <SpaceBetween size="xxs">
                  {item.content !== undefined && <div>{item.content}</div>}
                  {recovery !== undefined && <div>{recovery}</div>}
                  {rereadTopic && topicFailure !== undefined && (
                    <StatusIndicator type={topicFailure.type}>{topicFailure.first}</StatusIndicator>
                  )}
                </SpaceBetween>
              </Alert>
            </DialogRefusal>
          )}
          <FormField
            label="Token"
            description="Enter the token from the subscription confirmation. The token identifies the subscription."
            errorText={missing ? 'Enter a token.' : undefined}
          >
            <Input
              ref={tokenRef}
              value={token}
              readOnly={pending}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => {
                setToken(detail.value);
                setMissing(false);
              }}
            />
          </FormField>
          <Checkbox
            checked={authenticate}
            readOnly={pending}
            description="Send an authenticated confirmation."
            onChange={({ detail }) => {
              setAuthenticate(detail.checked);
            }}
          >
            Authenticate on unsubscribe
          </Checkbox>
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}
