import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { refusalMessage, reportedServiceCode, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { ChoiceSelect } from '../../../components/choice-select';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage } from '../../../components/failure-states';
import type { IamPrincipalChoice } from '../../../components/iam-principal-choices';
import { ValueText } from '../../../components/value-text';
import { exclusionPicker } from '../exclusions-choices';

export type ExclusionAction = { kind: 'register' } | { kind: 'remove'; arn: string };

interface ExclusionDialogProps {
  action: ExclusionAction;
  connection: AreaConnection;
  endpoint: string;
  pending: boolean;
  refusal: { failure: RequestFailure } | undefined;
  onSubmit: (arn: string) => void;
  onDismiss: () => void;
}

function ExclusionFailure({
  refusal,
  endpoint,
  action,
}: {
  refusal: { failure: RequestFailure };
  endpoint: string;
  action: ExclusionAction['kind'];
}) {
  const { failure } = refusal;
  const verb = action === 'register' ? 'register exclusion' : 'remove exclusion';
  const item = actionFailureItem(failure, verb, endpoint);
  const denied = failure.kind === 'access-denied';
  return (
    <DialogRefusal occurrence={refusal}>
      <Alert type={item.type} header={failure.kind === 'not-implemented' ? item.header : `Could not ${verb}.`}>
        {denied ? (
          <CodeAndMessage code={reportedServiceCode(failure) ?? 'AccessDenied'} message={refusalMessage(failure)} />
        ) : (
          <>
            {failure.kind === 'engine-did-not-answer' && 'Check that the EmuForge engine is running. '}
            {failure.kind === 'emulator-did-not-answer' && 'Check that the local emulator is running. '}
            {item.content}
          </>
        )}
      </Alert>
    </DialogRefusal>
  );
}

export function ExclusionsDialog({
  action,
  connection,
  endpoint,
  pending,
  refusal,
  onSubmit,
  onDismiss,
}: ExclusionDialogProps) {
  const [principal, setPrincipal] = useState<IamPrincipalChoice>();
  const unavailable = refusal?.failure.kind === 'not-implemented';
  const feedback = refusal && <ExclusionFailure refusal={refusal} endpoint={endpoint} action={action.kind} />;

  if (action.kind === 'remove') {
    const arn = action.arn;
    return (
      <ConfirmNameDialog
        visible
        header="Remove pull time update exclusion?"
        body={
          <>
            Remove the exclusion for <ValueText kind="address" value={arn} />?
          </>
        }
        label="To confirm, type “remove” in the field."
        name="remove"
        action="Remove"
        pending={pending}
        unavailable={unavailable ? feedback : undefined}
        feedback={unavailable ? undefined : feedback}
        onConfirm={() => onSubmit(arn)}
        onDismiss={onDismiss}
      />
    );
  }

  function handleRegister() {
    if (principal !== undefined && !pending && !unavailable) onSubmit(principal.arn);
  }

  return (
    <AreaModal
      visible
      header="Register exclusion"
      closeAriaLabel="Close dialog"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={principal === undefined || pending || unavailable}
              loading={pending}
              onClick={handleRegister}
            >
              Register exclusion
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {feedback}
        <FormField label="IAM principal">
          <ChoiceSelect
            source={exclusionPicker(endpoint)}
            connection={connection}
            things="IAM principals"
            placeholder="Choose an IAM user or role"
            none="No IAM users or roles available"
            triggerVariant="option"
            value={principal}
            held={pending ? 'Registration in progress' : undefined}
            onChange={(choice) => {
              if (!pending) setPrincipal(choice);
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
