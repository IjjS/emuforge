import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Multiselect, { type MultiselectProps } from '@cloudscape-design/components/multiselect';
import RadioGroup, { type RadioGroupProps } from '@cloudscape-design/components/radio-group';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type Ref } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { optional } from '../../../components/choice-select';
import { identityOption } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import { NOT_IN_LIST } from '../modify-draft';
import type { ApplyMethod, GroupParameter, ParameterChange } from '../parameter-group-api';
import {
  applyMethodsOf,
  listValue,
  membersOf,
  parameterChange,
  parameterControl,
  parameterDiffers,
  parameterErrors,
  parameterStart,
} from '../parameter-group-editor';
import { RefusalAlert } from './db-snapshot-refusal';

const EMPTY = { label: 'Empty string', description: 'Send an empty string.' } as const;

/** The option value of the empty string: a member of a set never holds the comma that separates it. */
const EMPTY_OPTION = ',';

const METHODS: Readonly<Record<ApplyMethod, { label: string; description: string }>> = {
  immediate: { label: 'Immediate', description: 'Request immediate application.' },
  'pending-reboot': { label: 'Pending reboot', description: 'Request application on reboot.' },
};

/** From this many values on, a field also takes a typed text to find one. */
const FILTER_FROM = 10;
const filtering = (values: readonly string[]) => (values.length >= FILTER_FROM ? ('auto' as const) : ('none' as const));

const valueOption = (value: string, listed: boolean): SelectProps.Option =>
  identityOption({
    value: value === '' ? EMPTY_OPTION : value,
    label: value === '' ? EMPTY.label : value,
    description: listed ? `Send ${value} as the parameter value.` : NOT_IN_LIST,
  });

interface ControlProps {
  values: readonly string[];
  value: string | undefined;
  pending: boolean;
  onChange: (value: string | undefined) => void;
}

/** One value of a finite set. A starting value outside it stays until another is chosen. */
function ChoiceControl({
  values,
  value,
  pending,
  onChange,
  controlRef,
}: ControlProps & { controlRef: Ref<SelectProps.Ref> }) {
  const held = value === undefined || values.includes(value) ? undefined : valueOption(value, false);
  const listed = values.map((each) => valueOption(each, true));
  const options = held === undefined ? listed : [held, ...listed];
  const selected = value === '' ? EMPTY_OPTION : value;
  return (
    <Select
      ref={controlRef}
      selectedOption={options.find((option) => option.value === selected) ?? null}
      options={options}
      placeholder="Choose a value"
      triggerVariant="option"
      filteringType={filtering(values)}
      readOnly={pending}
      onChange={({ detail }) => {
        const chosen = detail.selectedOption.value;
        if (chosen !== undefined) onChange(chosen === EMPTY_OPTION ? '' : chosen);
      }}
    />
  );
}

/** Several values of a finite set, or the empty string alone, which is chosen as such. */
function ListControl({
  parameter,
  values,
  value,
  pending,
  onChange,
  controlRef,
}: ControlProps & { parameter: GroupParameter; controlRef: Ref<MultiselectProps.Ref> }) {
  const members = membersOf(value ?? '');
  const held = members.filter((member) => !values.includes(member)).map((member) => valueOption(member, false));
  const empty = { value: EMPTY_OPTION, ...EMPTY };
  const options = [...held, ...values.map((each) => valueOption(each, true)), empty];
  const selected = value === '' ? [EMPTY_OPTION] : members;
  return (
    <Multiselect
      ref={controlRef}
      selectedOptions={selected.flatMap((each) => options.find((option) => option.value === each) ?? [])}
      options={options}
      placeholder="Choose values"
      filteringType={filtering(values)}
      readOnly={pending}
      deselectAriaLabel={(option) => `Remove ${option.label ?? ''}`}
      onChange={({ detail }) => {
        const chosen = detail.selectedOptions.flatMap((option) => option.value ?? []);
        if (chosen.includes(EMPTY_OPTION) && value !== '') {
          onChange('');
        } else {
          onChange(
            listValue(
              chosen.filter((each) => each !== EMPTY_OPTION),
              parameter,
            ),
          );
        }
      }}
    />
  );
}

/** A text sent exactly as entered. Clearing it is no value; the empty string has a control of its own. */
function TextControl({
  value,
  pending,
  offersEmpty,
  onChange,
  onEnter,
  controlRef,
}: Omit<ControlProps, 'values'> & {
  offersEmpty: boolean;
  onEnter: () => void;
  controlRef: Ref<InputProps.Ref>;
}) {
  return (
    <SpaceBetween size="xs">
      <Input
        ref={controlRef}
        value={value ?? ''}
        disabled={value === ''}
        readOnly={pending}
        autoComplete={false}
        spellcheck={false}
        onChange={({ detail }) => onChange(detail.value === '' ? undefined : detail.value)}
        onKeyDown={({ detail }) => {
          if (detail.key === 'Enter' && !detail.isComposing) onEnter();
        }}
      />
      {offersEmpty && (
        <Checkbox
          checked={value === ''}
          description={EMPTY.description}
          readOnly={pending}
          onChange={({ detail }) => onChange(detail.checked ? '' : undefined)}
        >
          {EMPTY.label}
        </Checkbox>
      )}
    </SpaceBetween>
  );
}

export interface ParameterEditorDialogProps {
  groupName: string;
  /** The parameter as it was last read, which the dialog starts from. */
  parameter: GroupParameter;
  pending: boolean;
  refusal: FlashItem | undefined;
  onSave: (change: ParameterChange) => void;
  onDismiss: () => void;
}

/** "Edit parameter": the value and the apply method of one parameter of a group, sent together. */
export function ParameterEditorDialog({
  groupName,
  parameter,
  pending,
  refusal,
  onSave,
  onDismiss,
}: ParameterEditorDialogProps) {
  const [draft, setDraft] = useState(() => parameterStart(parameter));
  const [tried, setTried] = useState(false);
  const choiceRef = useRef<SelectProps.Ref>(null);
  const listRef = useRef<MultiselectProps.Ref>(null);
  const textRef = useRef<InputProps.Ref>(null);
  const methodRef = useRef<RadioGroupProps.Ref>(null);

  const { dataType, allowedValues, applyType, description } = parameter;
  const control = parameterControl(parameter);
  const methods = applyMethodsOf(parameter);
  const heldMethod = methods.some((each) => each === draft.method) ? undefined : draft.method;
  const errors = parameterErrors(parameter, draft);
  const shown = tried ? errors : undefined;
  const differs = parameterDiffers(parameter, draft);

  const handleSave = () => {
    if (pending || !differs) return;
    setTried(true);
    const change = parameterChange(parameter, draft);
    if (change !== undefined) {
      onSave(change);
    } else if (errors.value !== undefined) {
      (choiceRef.current ?? listRef.current ?? textRef.current)?.focus();
    } else {
      methodRef.current?.focus();
    }
  };
  const handleDismiss = () => {
    if (!pending) onDismiss();
  };
  const handleValue = (value: string | undefined) => setDraft((current) => ({ ...current, value }));

  const constraints = [
    dataType === undefined ? undefined : `Data type: ${dataType}`,
    allowedValues === undefined || control.kind !== 'text' ? undefined : `Allowed values: ${allowedValues}`,
  ].filter(Boolean);
  const valueProps = { value: draft.value, pending, onChange: handleValue };

  return (
    <AreaModal
      visible
      header="Edit parameter"
      closeAriaLabel="Close"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={pending}
              loadingText="Saving changes"
              disabled={!pending && !differs}
              {...(differs ? {} : { disabledReason: 'Change the value or the apply method first.' })}
              onClick={handleSave}
            >
              Save changes
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <div>
          <Box variant="p">
            Edit <NameText name={parameter.name} /> in <NameText name={groupName} />.
          </Box>
          {description !== undefined && (
            <Box variant="p" color="text-body-secondary">
              <ValueText kind="text" value={description} />
            </Box>
          )}
        </div>
        {refusal !== undefined && <RefusalAlert refusal={refusal} />}
        <FormField
          label="Value"
          errorText={shown?.value}
          {...optional({
            description: parameter.value === undefined ? 'No value returned.' : undefined,
            constraintText: constraints.length === 0 ? undefined : constraints.join(' · '),
          })}
        >
          {control.kind === 'choice' && (
            <ChoiceControl {...valueProps} values={control.values} controlRef={choiceRef} />
          )}
          {control.kind === 'list' && (
            <ListControl {...valueProps} parameter={parameter} values={control.values} controlRef={listRef} />
          )}
          {control.kind === 'text' && (
            <TextControl {...valueProps} offersEmpty={control.offersEmpty} onEnter={handleSave} controlRef={textRef} />
          )}
        </FormField>
        <FormField
          label="Apply method"
          errorText={shown?.method}
          {...optional({
            constraintText: applyType === 'static' ? 'A static parameter takes Pending reboot only.' : undefined,
          })}
        >
          <RadioGroup
            ref={methodRef}
            value={draft.method ?? null}
            readOnly={pending}
            items={[
              ...(heldMethod === undefined ? [] : [{ value: heldMethod, label: heldMethod, description: NOT_IN_LIST }]),
              ...methods.map((method) => ({ value: method, ...METHODS[method] })),
            ]}
            onChange={({ detail }) => setDraft((current) => ({ ...current, method: detail.value }))}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
