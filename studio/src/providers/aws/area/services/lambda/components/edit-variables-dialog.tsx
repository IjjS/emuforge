import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { ChoiceSelect } from '../../../components/choice-select';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import type { FlashItem } from '../../../components/page-flash';
import { usePageFlash } from '../../../components/page-flash';
import { checkVariableRows, NOT_READY, variablesOf, type VariableRow } from '../configuration-form';
import { useHeldChoices, useUpdateFunctionConfiguration } from '../queries';
import type { EditDialogProps } from './edit-runtime-dialog';
import { HeldChoiceFailure } from './held-choice-failure';

// "Edit" of "Environment variables" on the tab "Configuration" (issue 516, design "Task 5"): rows of "Key" and
// "Value", added, changed and removed, sent as the whole map in one `UpdateFunctionConfiguration`; `{}` when no row is
// left. The rows carry no constraint text (a row that repeats); a reserved key or variables over 4 KB are refused by
// the emulator and shown as it answers.

/** The dialog "Edit environment variables". */
export function EditVariablesDialog({
  fn,
  name,
  engineOrigin,
  ready,
  onClose,
  connection = { engineOrigin, result: undefined },
}: EditDialogProps) {
  const [startingArn] = useState(fn.kmsKeyArn);
  const [key, setKey] = useState<KmsKeyChoice | undefined>(() =>
    startingArn === undefined ? undefined : { arn: startingArn, id: startingArn, aliases: [] },
  );
  const source = kmsKeyChoices(engineOrigin, { spec: 'SYMMETRIC_DEFAULT' });
  const heldKeys = useHeldChoices(source, startingArn === undefined ? [] : [startingArn]);
  const isHeld = startingArn !== undefined && key?.arn === startingArn;
  const selected = isHeld ? (heldKeys.items?.get(startingArn) ?? key) : key;
  const missing = isHeld && heldKeys.items !== undefined && !heldKeys.items.has(startingArn);
  const described = {
    ...source,
    optionOf: (choice: KmsKeyChoice) =>
      missing && choice === selected
        ? { value: choice.arn, label: choice.arn, description: "Not in the emulator's list" }
        : source.optionOf(choice),
  };
  const [rows, setRows] = useState<VariableRow[]>(() => fn.environment.map(({ key, value }) => ({ key, value })));
  const [keyErrors, setKeyErrors] = useState<(string | undefined)[]>([]);
  const [failure, setFailure] = useState<FlashItem>();
  const failureRef = useRef<AlertProps.Ref>(null);
  const pickerRef = useRef<SelectProps.Ref>(null);
  const keyRefs = useRef<(InputProps.Ref | null)[]>([]);
  const flash = usePageFlash();
  const update = useUpdateFunctionConfiguration(engineOrigin, name);
  const pending = update.isPending;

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

  const change = (index: number, field: keyof VariableRow, value: string) => {
    setRows((current) => current.map((row, at) => (at === index ? { ...row, [field]: value } : row)));
  };

  const handleSave = () => {
    if (pending || !ready) {
      return;
    }
    const found = checkVariableRows(rows);
    setKeyErrors(found);
    const first = found.findIndex((error) => error !== undefined);
    if (first !== -1) {
      keyRefs.current[first]?.focus();
      return;
    }
    setFailure(undefined);
    update.mutate(
      {
        variables: variablesOf(rows),
        ...(key?.arn === startingArn ? {} : { kmsKeyArn: key?.arn ?? '' }),
      },
      {
        onSuccess: () => {
          flash.show([{ type: 'success', content: `Environment variables of ${name} saved.` }]);
          onClose();
        },
        onError: (failed) => {
          setFailure(actionFailureItem(failed, failed.operation, engineOrigin));
        },
      },
    );
  };

  return (
    <AreaModal
      visible
      size="large"
      header="Edit environment variables"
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
              disabledReason={NOT_READY}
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
        <AttributeEditor<VariableRow>
          items={rows}
          addButtonText="Add variable"
          removeButtonText="Remove"
          // Each row's "Remove" names the key it removes; a row without a key is "Remove".
          removeButtonAriaLabel={(row) => (row.key === '' ? 'Remove' : `Remove ${row.key}`)}
          empty="No environment variables"
          onAddButtonClick={() => {
            setRows((current) => [...current, { key: '', value: '' }]);
          }}
          onRemoveButtonClick={({ detail }) => {
            setRows((current) => current.filter((_, at) => at !== detail.itemIndex));
            setKeyErrors((current) => current.filter((_, at) => at !== detail.itemIndex));
          }}
          definition={[
            {
              label: 'Key',
              errorText: (_, index) => keyErrors[index],
              control: (row, index) => (
                <Input
                  ref={(element) => {
                    keyRefs.current[index] = element;
                  }}
                  value={row.key}
                  onChange={({ detail }) => {
                    change(index, 'key', detail.value);
                  }}
                />
              ),
            },
            {
              label: 'Value',
              control: (row, index) => (
                <Input
                  value={row.value}
                  onChange={({ detail }) => {
                    change(index, 'value', detail.value);
                  }}
                />
              ),
            },
          ]}
        />
        <FormField label="Encryption key" description="Only enabled symmetric keys.">
          <ChoiceSelect
            source={described}
            connection={connection}
            things="keys"
            fixed="Default key"
            fixedDescription="The function's key is removed."
            triggerVariant={missing ? 'option' : undefined}
            value={selected}
            onChange={setKey}
            selectRef={pickerRef}
          />
          {isHeld && (
            <HeldChoiceFailure
              state={
                heldKeys.failure === undefined
                  ? undefined
                  : readFailureState(heldKeys.failure, connection, 'encryption key')
              }
              loading={heldKeys.loading}
              recovered={heldKeys.items !== undefined}
              onRetry={heldKeys.refresh}
              pickerRef={pickerRef}
            />
          )}
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
