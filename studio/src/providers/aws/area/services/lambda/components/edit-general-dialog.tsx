import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem } from '../../../components/failure-states';
import type { RoleChoice } from '../../../components/role-choices';
import type { FlashItem } from '../../../components/page-flash';
import { usePageFlash } from '../../../components/page-flash';
import { useSubmissionCheck } from '../configuration-drafts';
import {
  checkDescription,
  checkEphemeralStorage,
  checkMemory,
  checkTimeout,
  DESCRIPTION_RULE,
  MEMORY_RULE,
  NOT_READY,
  sameNetworkChoices,
  STORAGE_RULE,
  TIMEOUT_RULE,
} from '../configuration-form';
import { useUpdateFunctionConfiguration } from '../queries';
import type { EditDialogProps } from './edit-runtime-dialog';
import { NetworkFields, type LambdaNetwork, type NetworkFieldsRef } from './network-fields';
import { LambdaRoleChoice } from './role-choice';

function numberText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

export interface EditGeneralDialogProps extends EditDialogProps {
  /** Why "Save" is unavailable while not `ready`. */
  unavailableReason?: string | undefined;
  /** The connection session a submission belongs to. */
  session?: string | undefined;
}

/** The dialog "Edit general configuration". */
export function EditGeneralDialog({
  fn,
  name,
  engineOrigin,
  ready,
  unavailableReason = NOT_READY,
  session,
  onClose,
  connection = { engineOrigin, result: undefined },
}: EditGeneralDialogProps) {
  const [starting] = useState(() => ({
    description: fn.description ?? '',
    memory: fn.memorySize,
    timeout: fn.timeout,
  }));
  const [startingStorage] = useState(fn.ephemeralStorage);
  const [startingRole] = useState(fn.role);
  const [startingNetwork] = useState<LambdaNetwork>(() => ({
    subnets: (fn.subnetIds ?? []).map((id) => ({ id, ...(fn.vpcId === undefined ? {} : { vpcId: fn.vpcId }) })),
    securityGroups: (fn.securityGroupIds ?? []).map((id) => ({ id })),
  }));
  const [storage, setStorage] = useState(numberText(startingStorage));
  const [role, setRole] = useState<RoleChoice | undefined>(() =>
    startingRole === undefined ? undefined : { name: startingRole, arn: startingRole },
  );
  const [network, setNetwork] = useState(startingNetwork);
  const [groupError, setGroupError] = useState<string>();
  const storageRef = useRef<InputProps.Ref>(null);
  const networkRef = useRef<NetworkFieldsRef>(null);
  const networkChanged =
    !sameNetworkChoices(network.subnets, startingNetwork.subnets) ||
    !sameNetworkChoices(network.securityGroups, startingNetwork.securityGroups);
  const [description, setDescription] = useState(starting.description);
  const [memory, setMemory] = useState(numberText(starting.memory));
  const [timeout, setTimeoutText] = useState(numberText(starting.timeout));
  const [errors, setErrors] = useState<{ description?: string; memory?: string; timeout?: string; storage?: string }>(
    {},
  );
  const [failure, setFailure] = useState<FlashItem>();
  const failureRef = useRef<AlertProps.Ref>(null);
  const descriptionRef = useRef<TextareaProps.Ref>(null);
  const memoryRef = useRef<InputProps.Ref>(null);
  const timeoutRef = useRef<InputProps.Ref>(null);
  const flash = usePageFlash();
  const update = useUpdateFunctionConfiguration(engineOrigin, name);
  const pending = update.isPending;
  const checkSubmission = useSubmissionCheck(ready, session);

  useEffect(() => {
    if (failure !== undefined) {
      failureRef.current?.focus();
    }
  }, [failure]);

  const handleDismiss = () => {
    if (!pending) {
      onClose();
    }
  };

  const handleSave = () => {
    if (pending || !ready) {
      return;
    }
    const roleChanged = role?.arn !== undefined && role.arn !== startingRole;
    // Only what was typed over is checked and sent, so a save leaves what changed outside this dialog as it is.
    const checkedDescription = description === starting.description ? undefined : checkDescription(description);
    const checkedMemory = memory === numberText(starting.memory) ? undefined : checkMemory(memory);
    const checkedTimeout = timeout === numberText(starting.timeout) ? undefined : checkTimeout(timeout);
    const checkedStorage = storage === numberText(startingStorage) ? undefined : checkEphemeralStorage(storage);
    const missingGroups = networkChanged && network.subnets.length > 0 && network.securityGroups.length === 0;
    setGroupError(missingGroups ? 'Choose at least one security group for the subnets.' : undefined);
    setErrors({
      ...(checkedDescription?.error !== undefined && { description: checkedDescription.error }),
      ...(checkedMemory?.error !== undefined && { memory: checkedMemory.error }),
      ...(checkedTimeout?.error !== undefined && { timeout: checkedTimeout.error }),
      ...(checkedStorage?.error !== undefined && { storage: checkedStorage.error }),
    });
    if (checkedDescription?.error !== undefined) {
      descriptionRef.current?.focus();
      return;
    }
    if (checkedMemory?.error !== undefined) {
      memoryRef.current?.focus();
      return;
    }
    if (checkedTimeout?.error !== undefined) {
      timeoutRef.current?.focus();
      return;
    }
    if (checkedStorage?.error !== undefined) {
      storageRef.current?.focus();
      return;
    }
    if (missingGroups || (networkChanged && networkRef.current?.groupsReady() === false)) {
      networkRef.current?.focusGroups();
      return;
    }
    setFailure(undefined);
    update.mutate(
      {
        ...(checkedDescription?.value !== undefined && { description: checkedDescription.value }),
        ...(checkedMemory?.value !== undefined &&
          checkedMemory.value !== starting.memory && { memorySize: checkedMemory.value }),
        ...(checkedTimeout?.value !== undefined &&
          checkedTimeout.value !== starting.timeout && { timeout: checkedTimeout.value }),
        ...(checkedStorage?.value !== undefined &&
          checkedStorage.value !== startingStorage && { ephemeralStorage: checkedStorage.value }),
        ...(roleChanged && { role: role.arn }),
        ...(networkChanged && {
          vpcConfig: {
            subnetIds: network.subnets.map(({ id }) => id),
            securityGroupIds: network.securityGroups.map(({ id }) => id),
          },
        }),
      },
      {
        onSuccess: () => {
          flash.show([{ type: 'success', content: `General configuration of ${name} saved.` }]);
          onClose();
        },
        onError: (failed) => {
          setFailure(actionFailureItem(failed, failed.operation, engineOrigin));
        },
      },
      checkSubmission(),
    );
  };

  return (
    <AreaModal
      visible
      size="large"
      header="Edit general configuration"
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
              disabled={!ready}
              disabledReason={unavailableReason}
              loading={pending}
              loadingText="Saving"
              onClick={handleSave}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {failure !== undefined && (
          <div role="alert">
            <Alert ref={failureRef} type={failure.type} header={failure.header}>
              {failure.content}
            </Alert>
          </div>
        )}
        <FormField label="Description" constraintText={DESCRIPTION_RULE} errorText={errors.description}>
          <Textarea
            ref={descriptionRef}
            value={description}
            onChange={({ detail }) => {
              setDescription(detail.value);
            }}
          />
        </FormField>
        <FormField label="Memory (MB)" constraintText={MEMORY_RULE} errorText={errors.memory}>
          <Input
            ref={memoryRef}
            value={memory}
            inputMode="numeric"
            onChange={({ detail }) => {
              setMemory(detail.value);
            }}
          />
        </FormField>
        <FormField label="Timeout (seconds)" constraintText={TIMEOUT_RULE} errorText={errors.timeout}>
          <Input
            ref={timeoutRef}
            value={timeout}
            inputMode="numeric"
            onChange={({ detail }) => {
              setTimeoutText(detail.value);
            }}
          />
        </FormField>
        <FormField label="Ephemeral storage" constraintText={STORAGE_RULE} errorText={errors.storage}>
          <Input
            ref={storageRef}
            value={storage}
            inputMode="numeric"
            onChange={({ detail }) => setStorage(detail.value)}
          />
        </FormField>
        <LambdaRoleChoice
          connection={connection}
          label="Execution role"
          heldArn={startingRole}
          value={role}
          onChange={setRole}
        />
        <NetworkFields
          connection={connection}
          value={network}
          startingNetwork={startingNetwork}
          onChange={(next) => {
            setNetwork(next);
            setGroupError(undefined);
          }}
          groupErrorText={groupError}
          ref={networkRef}
        />
      </SpaceBetween>
    </AreaModal>
  );
}
