import type { ValidateResourcePolicyCommandOutput } from '@aws-sdk/client-secrets-manager';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { AreaModal } from '../../../../components/area-modal';
import { DialogRefusal } from '../../../../components/dialog-refusal';
import { DiscardDialog } from '../../../../components/discard-dialog';
import { DocumentField } from '../../../../components/document-field';
import { actionFailureItem } from '../../../../components/failure-states';
import type { AreaConnection } from '../../../../components/emulator-line';
import {
  PUT_RESOURCE_POLICY,
  putResourcePolicy,
  VALIDATE_RESOURCE_POLICY,
  validateResourcePolicy,
} from '../../versions-policy-api';
import { LifecycleFeedback } from '../lifecycle/lifecycle-feedback';
import type { LifecycleAction } from '../lifecycle/use-lifecycle-action';
import { examplePolicy } from './example-policy';

const PUBLIC_CHECK = 'BlockPublicPolicyCheck';

export function PolicyEditor({
  action,
  connection,
  name,
  arn,
  initial,
  onClose,
  onSaved,
}: {
  action: LifecycleAction;
  connection: AreaConnection;
  name: string;
  /** The secret's ARN, which the example policy is built from. */
  arn: string | undefined;
  initial: string;
  onClose: () => void;
  onSaved: (origin: string) => void;
}) {
  const [document, setDocument] = useState(initial);
  const [validation, setValidation] = useState<{ document: string; result: ValidateResourcePolicyCommandOutput }>();
  const [discard, setDiscard] = useState(false);
  const [blockPublic, setBlockPublic] = useState(false);
  const pending = action.pending !== undefined;
  const example = document.trim() === '' ? examplePolicy(arn) : undefined;
  const passed = validation?.document === document && validation.result.PolicyValidationPassed === true;
  const errors = validation?.document === document ? (validation.result.ValidationErrors ?? []) : [];
  // A validation that fails only the public-access check does not hold Save back: the box decides what the emulator does.
  const onlyPublic =
    validation?.document === document &&
    validation.result.PolicyValidationPassed !== true &&
    errors.length > 0 &&
    errors.every(({ CheckName }) => CheckName === PUBLIC_CHECK);
  const canValidate = !pending && document.trim() !== '' && !action.disabled(VALIDATE_RESOURCE_POLICY);
  const canSave = (passed || onlyPublic) && !pending && !action.disabled(PUT_RESOURCE_POLICY);

  const handleValidate = () => {
    if (!canValidate) return;
    setValidation(undefined);
    void action.run(
      VALIDATE_RESOURCE_POLICY,
      (endpoint, signal) => validateResourcePolicy(endpoint, name, document, signal),
      (result) => setValidation({ document, result }),
    );
  };

  const handleSave = () => {
    if (!canSave) return;
    void action.run(
      PUT_RESOURCE_POLICY,
      (endpoint, signal) => putResourcePolicy(endpoint, name, document, blockPublic, signal),
      (_, origin) => onSaved(origin),
    );
  };

  const handleDismiss = () => {
    if (pending) return;
    if (document !== initial || blockPublic) setDiscard(true);
    else onClose();
  };

  return (
    <>
      <AreaModal
        visible
        header="Edit resource policy"
        size="large"
        closeAriaLabel="Close dialog"
        onDismiss={handleDismiss}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" disabled={pending} onClick={handleDismiss}>
                Cancel
              </Button>
              <Button
                disabled={!canValidate}
                loading={action.pending === VALIDATE_RESOURCE_POLICY}
                onClick={handleValidate}
              >
                Validate policy
              </Button>
              <Button
                variant="primary"
                disabled={!canSave}
                loading={action.pending === PUT_RESOURCE_POLICY}
                onClick={handleSave}
              >
                Save policy
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <DocumentField
            label="Policy document"
            description="Validate the policy before saving."
            value={document}
            rows={12}
            disabled={pending}
            onChange={(text) => {
              setDocument(text);
              setValidation(undefined);
              action.clearFailure();
            }}
          />
          {example !== undefined && (
            <Box>
              <Button
                disabled={pending}
                onClick={() => {
                  setDocument(example);
                  setValidation(undefined);
                  action.clearFailure();
                }}
              >
                Insert example
              </Button>
            </Box>
          )}
          <Checkbox
            checked={blockPublic}
            disabled={pending}
            description="The emulator refuses a policy that lets any principal use the secret."
            onChange={({ detail }) => setBlockPublic(detail.checked)}
          >
            Block public policy
          </Checkbox>
          {validation !== undefined &&
            (passed ? (
              <StatusIndicator type="success">Policy validation passed.</StatusIndicator>
            ) : (
              <Alert type={onlyPublic ? 'warning' : 'error'} header="Policy validation failed">
                <SpaceBetween size="xs">
                  {validation.result.ValidationErrors?.map(({ CheckName, ErrorMessage }, index) => (
                    <Box key={index}>{[CheckName, ErrorMessage].filter(Boolean).join(': ')}</Box>
                  ))}
                  {onlyPublic && (
                    <Box>
                      This policy grants public access. You can still save it: with Block public policy on, the emulator
                      refuses it when you save; with it off, the emulator takes it.
                    </Box>
                  )}
                </SpaceBetween>
              </Alert>
            ))}
          {[VALIDATE_RESOURCE_POLICY, PUT_RESOURCE_POLICY]
            .filter((operation) => action.unavailable.has(operation))
            .map((operation) => {
              const { header, content } = actionFailureItem(
                { kind: 'not-implemented', operation },
                'Updating the resource policy',
                connection.engineOrigin,
              );
              const occurrence =
                action.failure?.kind === 'not-implemented' && action.failure.operation === operation
                  ? action.failure
                  : undefined;
              return (
                <DialogRefusal key={operation} occurrence={occurrence}>
                  <Alert type="info" header={header}>
                    {content}
                  </Alert>
                </DialogRefusal>
              );
            })}
          {action.failure?.kind !== 'not-implemented' && (
            <LifecycleFeedback inDialog action={action} connection={connection} what="Updating the resource policy" />
          )}
        </SpaceBetween>
      </AreaModal>
      {discard && (
        <DiscardDialog
          visible
          onAnswer={(answer) => {
            setDiscard(false);
            if (answer === 'discard') onClose();
          }}
        />
      )}
    </>
  );
}
