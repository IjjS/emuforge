import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { PasswordPolicy } from '../pool-api';
import { ADMIN_SET_USER_PASSWORD } from '../user-api';
import { PASSWORD_KINDS, passwordError, passwordPolicyText } from '../user-format';
import { useUserActions } from '../user-queries';

// "Set password" (issue 134, requirement S7): the password (masked, with a control to show it) and its kind, with the
// pool's policy as read. It sends `AdminSetUserPassword` itself. A refusal (the policy's) is shown in the dialog,
// which stays open with the password still entered; a 501 is remembered by the opener, so the dialog opened again has
// its action disabled.

export interface SetPasswordDialogProps {
  endpoint: string;
  poolId: string;
  /** The user's email, when the pool holds one: the dialog's first line names the user by it. */
  email?: string | undefined;
  /** The user's `Username` as listed or read: what the call names the user by. */
  username: string;
  policy: PasswordPolicy;
  /** `AdminSetUserPassword` answered 501 before, in this page. */
  unavailable: boolean;
  onUnavailable: () => void;
  onSet: () => void;
  onDismiss: () => void;
}

export function SetPasswordDialog({
  endpoint,
  poolId,
  email,
  username,
  policy,
  unavailable,
  onUnavailable,
  onSet,
  onDismiss,
}: SetPasswordDialogProps) {
  const actions = useUserActions(endpoint);
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const submitRef = useRef<ButtonProps.Ref>(null);
  const failureRef = useRef<AlertProps.Ref>(null);
  const passwordInput = useRef<InputProps.Ref>(null);
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [kind, setKind] = useState<(typeof PASSWORD_KINDS)[number]['value']>('permanent');
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const shownFailure = unavailable
    ? ({ kind: 'not-implemented', operation: ADMIN_SET_USER_PASSWORD } as const)
    : failure;
  const feedback = shownFailure && actionFailureItem(shownFailure, ADMIN_SET_USER_PASSWORD, endpoint);
  const disabled = unavailable || shownFailure?.kind === 'not-implemented';
  const message = tried ? passwordError(password) : undefined;
  const policyText = passwordPolicyText(policy);
  const items = PASSWORD_KINDS.map(({ value, label, description }) => ({ value, label, description }));

  useEffect(() => {
    // Cloudscape moves focus to the heading when the dismiss button is hidden.
    if (pending) submitRef.current?.focus();
    if (failure) failureRef.current?.focus();
  }, [failure, pending]);

  const handleDismiss = () => {
    if (!inFlight.current) onDismiss();
  };

  const handleSet = async () => {
    if (disabled || inFlight.current) return;
    setTried(true);
    if (passwordError(password) !== undefined) {
      passwordInput.current?.focus();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    const signal = pageSignal();
    try {
      await actions.setPassword(poolId, username, password, kind === 'permanent', signal);
    } catch (error) {
      if (signal.aborted) return;
      const refusal = failureOf(error, ADMIN_SET_USER_PASSWORD);
      setFailure(refusal);
      if (refusal.kind === 'not-implemented') onUnavailable();
      inFlight.current = false;
      setPending(false);
      return;
    }
    if (!signal.aborted) onSet();
  };

  return (
    <AreaModal
      visible
      header={
        <>
          Set password for <ValueText kind="name" value={username} />
        </>
      }
      closeAriaLabel="Close dialog"
      hideDismissButton={pending}
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              ref={submitRef}
              variant="primary"
              disabled={disabled}
              loading={pending}
              loadingText="Setting password"
              onClick={() => void handleSet()}
            >
              Set password
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {email !== undefined && <Box variant="p">{email}</Box>}
        {feedback && (
          <div role="alert">
            <Alert ref={failureRef} type={feedback.type} header={feedback.header}>
              {(shownFailure?.kind === 'engine-did-not-answer' || shownFailure?.kind === 'emulator-did-not-answer') &&
                `${ADMIN_SET_USER_PASSWORD} failed. `}
              {feedback.content}
            </Alert>
          </div>
        )}
        <SpaceBetween size="xs">
          <FormField
            label="Password"
            constraintText={policyText === '' ? undefined : `${policyText} No spaces.`}
            errorText={message}
          >
            <Input
              ref={passwordInput}
              type={shown ? 'text' : 'password'}
              value={password}
              readOnly={pending}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => setPassword(detail.value)}
              onKeyDown={({ detail }) => {
                if (detail.key === 'Enter') void handleSet();
              }}
            />
          </FormField>
          <Checkbox checked={shown} onChange={({ detail }) => setShown(detail.checked)}>
            Show password
          </Checkbox>
        </SpaceBetween>
        <FormField label="Password kind">
          <RadioGroup
            value={kind}
            items={items}
            readOnly={pending}
            onChange={({ detail }) => {
              const chosen = PASSWORD_KINDS.find(({ value }) => value === detail.value);
              if (chosen !== undefined) setKind(chosen.value);
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
