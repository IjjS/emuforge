import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import { useImperativeHandle, useRef, type Ref } from 'react';

import type { TagRow, TagRowError, TagValueError } from '../lib/tag-rows';

export interface TagsFieldRef {
  focusKey: (index: number) => void;
  focusValue: (index: number) => void;
}

interface TagsFieldProps {
  header?: string;
  addButtonText?: string;
  numberRemoveButtons?: boolean;
  rows: readonly TagRow[];
  onChange: (rows: TagRow[]) => void;
  errors?: readonly (TagRowError | undefined)[] | undefined;
  valueErrors?: readonly (TagValueError | undefined)[] | undefined;
  disabled?: boolean | undefined;
  /** Lock the rows while keeping their inputs focusable. */
  readOnly?: boolean | undefined;
  /** The most rows the field takes; with that many "Add tag" is unavailable and `maxRowsReason` says why. */
  maxRows?: number | undefined;
  maxRowsReason?: string | undefined;
  /** What a tag may be, shown under "Add tag" at all times; the limit's reason follows it. */
  guidance?: string | undefined;
  ref?: Ref<TagsFieldRef> | undefined;
}

/**
 * The optional tags section. The form validates its rows on submit, shows each key's and each value's message at its
 * field and focuses the first failing field.
 */
export function TagsField({
  header = 'Tags - optional',
  addButtonText = 'Add tag',
  numberRemoveButtons = false,
  rows,
  onChange,
  errors,
  valueErrors,
  disabled,
  readOnly = false,
  maxRows,
  maxRowsReason,
  guidance,
  ref,
}: TagsFieldProps) {
  const keys = useRef(new Map<number, InputProps.Ref>());
  const values = useRef(new Map<number, InputProps.Ref>());
  useImperativeHandle(
    ref,
    () => ({
      focusKey: (index) => keys.current.get(index)?.focus(),
      focusValue: (index) => values.current.get(index)?.focus(),
    }),
    [],
  );

  const changeRow = (index: number, changes: Partial<TagRow>) => {
    if (readOnly) return;
    onChange(rows.map((row, rowIndex) => (index === rowIndex ? { ...row, ...changes } : row)));
  };

  const items = numberRemoveButtons ? rows.map((row) => ({ ...row })) : rows;
  const locked = disabled === true || readOnly;
  const atLimit = maxRows !== undefined && rows.length >= maxRows;
  const limitReason = atLimit ? maxRowsReason : undefined;
  const additionalInfo =
    guidance !== undefined && limitReason !== undefined ? (
      <>
        <div>{guidance}</div>
        <div>{limitReason}</div>
      </>
    ) : (
      (guidance ?? limitReason)
    );

  return (
    <Container header={<Header variant="h2">{header}</Header>}>
      <AttributeEditor
        items={items}
        addButtonText={addButtonText}
        removeButtonText="Remove"
        {...(numberRemoveButtons && {
          removeButtonAriaLabel: (row: TagRow) => `Remove tag ${String(items.indexOf(row) + 1)}`,
        })}
        disableAddButton={locked || atLimit}
        {...(additionalInfo !== undefined && { additionalInfo })}
        isItemRemovable={() => !locked}
        onAddButtonClick={() => onChange([...rows, { key: '', value: '' }])}
        onRemoveButtonClick={({ detail }) => onChange(rows.filter((_, index) => index !== detail.itemIndex))}
        definition={[
          {
            label: 'Key',
            errorText: (_, index) => errors?.[index],
            control: (row, index) => (
              <Input
                ref={(key) => {
                  if (key === null) {
                    keys.current.delete(index);
                  } else {
                    keys.current.set(index, key);
                  }
                }}
                value={row.key}
                disabled={disabled === true}
                readOnly={readOnly}
                onChange={({ detail }) => changeRow(index, { key: detail.value })}
              />
            ),
          },
          {
            label: 'Value - optional',
            errorText: (_, index) => valueErrors?.[index],
            control: (row, index) => (
              <Input
                ref={(value) => {
                  if (value === null) {
                    values.current.delete(index);
                  } else {
                    values.current.set(index, value);
                  }
                }}
                value={row.value}
                disabled={disabled === true}
                readOnly={readOnly}
                onChange={({ detail }) => changeRow(index, { value: detail.value })}
              />
            ),
          },
        ]}
      />
    </Container>
  );
}
