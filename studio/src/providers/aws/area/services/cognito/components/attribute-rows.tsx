import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import { useCallback, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';

import type { SchemaAttribute } from '../pool-api';
import type { AttributeRow, AttributeRowError } from '../user-format';

// The user form's attribute rows (issue 134, requirement "The forms", S6): an attribute chosen from the pool's schema
// and its value, one row each, no attribute twice. `sub` is the emulator's and is never offered.

export interface AttributeRowsRef {
  focus: (index: number, part: keyof AttributeRow) => void;
}

interface AttributeRowsProps {
  rows: readonly AttributeRow[];
  /** The pool's schema: the attributes offered are these but `sub`. */
  schema: readonly SchemaAttribute[];
  /** Where a row's attribute type is read from, when it is not `schema` (S7's dialog offers fewer than it shows). */
  typed?: readonly SchemaAttribute[];
  /** The messages to show, by row; shown only when `showErrors` is. */
  errors?: readonly AttributeRowError[] | undefined;
  showErrors?: boolean;
  disabled?: boolean;
  /** S7's dialog: a row of an attribute the user has shows its name as text, not as a choice. Default: none does. */
  isFixed?: (attribute: string) => boolean;
  /** S7's dialog: a required attribute has no remove control. Default: every row has one. */
  isRemovable?: (attribute: string) => boolean;
  onChange: (rows: AttributeRow[]) => void;
  ref?: Ref<AttributeRowsRef> | undefined;
}

const BOOLEAN_OPTIONS: SelectProps.Option[] = [
  { value: 'true', label: 'true' },
  { value: 'false', label: 'false' },
];

/** Each option's own sentence: the attribute's type, and "Required" when the schema says so. */
function describe({ type, required }: SchemaAttribute): string | undefined {
  const parts = [type, required === true ? 'Required' : undefined].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(', ');
}

export function AttributeRows({
  rows,
  schema,
  typed = schema,
  errors,
  showErrors = false,
  disabled = false,
  isFixed,
  isRemovable,
  onChange,
  ref,
}: AttributeRowsProps) {
  const controls = useRef(new Map<string, { focus: () => void }>());
  const addedRow = useRef<number>(undefined);
  const offered = schema.filter(({ name }) => name !== 'sub');
  const isBoolean = (attribute: string) => typed.some(({ name, type }) => name === attribute && type === 'Boolean');
  const noneLeft = offered.every(({ name }) => rows.some((row) => row.attribute === name));

  const focus = useCallback((index: number, part: keyof AttributeRow) => {
    controls.current.get(`${String(index)}-${part}`)?.focus();
  }, []);
  useImperativeHandle(ref, () => ({ focus }), [focus]);

  useLayoutEffect(() => {
    const index = addedRow.current;
    addedRow.current = undefined;
    if (index !== undefined && index < rows.length) focus(index, 'attribute');
  }, [focus, rows.length]);

  const optionsFor = (index: number): SelectProps.Option[] =>
    offered
      .filter(({ name }) => !rows.some((row, at) => at !== index && row.attribute === name))
      .map((attribute) => {
        const description = describe(attribute);
        return { value: attribute.name, label: attribute.name, ...(description === undefined ? {} : { description }) };
      });

  const register = (id: string) => (control: { focus: () => void } | null) => {
    if (control === null) controls.current.delete(id);
    else controls.current.set(id, control);
  };

  const update = (index: number, patch: Partial<AttributeRow>) =>
    onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  return (
    <AttributeEditor
      items={rows}
      addButtonText="Add attribute"
      removeButtonText="Remove"
      removeButtonAriaLabel={(row) => (row.attribute === '' ? 'Remove attribute' : `Remove attribute ${row.attribute}`)}
      empty="No attributes"
      disableAddButton={disabled || noneLeft}
      isItemRemovable={(row) => !disabled && (isRemovable?.(row.attribute) ?? true)}
      onAddButtonClick={() => {
        if (disabled) return;
        addedRow.current = rows.length;
        onChange([...rows, { attribute: '', value: '' }]);
      }}
      onRemoveButtonClick={({ detail }) => {
        if (!disabled) onChange(rows.filter((_, index) => index !== detail.itemIndex));
      }}
      definition={[
        {
          label: 'Attribute',
          control: (row, index) =>
            isFixed?.(row.attribute) === true ? (
              <Box padding={{ top: 'xxs' }}>{row.attribute}</Box>
            ) : (
              <Select
                ref={register(`${String(index)}-attribute`) as Ref<SelectProps.Ref>}
                selectedOption={optionsFor(index).find((option) => option.value === row.attribute) ?? null}
                options={optionsFor(index)}
                placeholder="Choose an attribute"
                disabled={disabled}
                onChange={({ detail }) => update(index, { attribute: detail.selectedOption.value ?? '' })}
              />
            ),
          errorText: (_, index) => (showErrors ? errors?.[index]?.attribute : undefined),
        },
        {
          label: 'Value',
          control: (row, index) =>
            isBoolean(row.attribute) ? (
              <Select
                ref={register(`${String(index)}-value`) as Ref<SelectProps.Ref>}
                selectedOption={BOOLEAN_OPTIONS.find((option) => option.value === row.value) ?? null}
                options={BOOLEAN_OPTIONS}
                placeholder="Choose true or false"
                ariaLabel={`Value of ${row.attribute}`}
                disabled={disabled}
                onChange={({ detail }) => update(index, { value: detail.selectedOption.value ?? '' })}
              />
            ) : (
              <Input
                ref={register(`${String(index)}-value`) as Ref<InputProps.Ref>}
                value={row.value}
                readOnly={disabled}
                autoComplete={false}
                spellcheck={false}
                ariaLabel={row.attribute === '' ? 'Value' : `Value of ${row.attribute}`}
                onChange={({ detail }) => update(index, { value: detail.value })}
              />
            ),
          errorText: (_, index) => (showErrors ? errors?.[index]?.value : undefined),
        },
      ]}
    />
  );
}
