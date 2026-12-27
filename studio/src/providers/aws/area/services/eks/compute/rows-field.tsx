import AttributeEditor, { type AttributeEditorProps } from '@cloudscape-design/components/attribute-editor';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import { useLayoutEffect, useRef } from 'react';

type TextRow<Key extends string> = Record<Key, string>;

interface RowsFieldProps<Key extends string> {
  label: string;
  description?: string;
  constraintText?: string | undefined;
  errorText?: string | undefined;
  /** One row's name in words, as in "Add node pool". */
  item: string;
  columns: readonly { key: Key; label: string; numeric?: boolean }[];
  rows: readonly TextRow<Key>[];
  onChange: (update: (rows: readonly TextRow<Key>[]) => TextRow<Key>[]) => void;
  rowError: (index: number, key: Key) => string | undefined;
  empty: string;
  /** The last row has no remove button. */
  keepLast?: boolean;
  disabled: boolean;
}

/** Repeated rows of text, in order. Focus follows an added row, and stays by a removed one. */
export function RowsField<Key extends string>({
  label,
  description,
  constraintText,
  errorText,
  item,
  columns,
  rows,
  onChange,
  rowError,
  empty,
  keepLast = false,
  disabled,
}: RowsFieldProps<Key>) {
  const editor = useRef<AttributeEditorProps.Ref>(null);
  const firstInputs = useRef(new Map<number, InputProps.Ref>());
  const moved = useRef<{ added: number } | { removed: number }>(undefined);
  const removable = !disabled && !(keepLast && rows.length === 1);

  useLayoutEffect(() => {
    const move = moved.current;
    moved.current = undefined;
    if (move === undefined) return;
    if ('added' in move) firstInputs.current.get(move.added)?.focus();
    else if (rows.length > 0 && removable) editor.current?.focusRemoveButton(Math.min(move.removed, rows.length - 1));
    else editor.current?.focusAddButton();
  }, [rows.length, removable]);

  return (
    <FormField
      label={label}
      stretch
      {...(description !== undefined && { description })}
      {...(constraintText !== undefined && { constraintText })}
      {...(errorText !== undefined && { errorText })}
    >
      <AttributeEditor
        ref={editor}
        items={rows.map((row, index) => ({ row, index }))}
        addButtonText={`Add ${item}`}
        removeButtonText="Remove"
        removeButtonAriaLabel={({ index }) => `Remove ${item} ${String(index + 1)}`}
        empty={empty}
        disableAddButton={disabled}
        isItemRemovable={() => removable}
        onAddButtonClick={() => {
          moved.current = { added: rows.length };
          onChange((current) => [...current, Object.fromEntries(columns.map(({ key }) => [key, ''])) as TextRow<Key>]);
        }}
        onRemoveButtonClick={({ detail: { itemIndex } }) => {
          moved.current = { removed: itemIndex };
          onChange((current) => current.filter((_, index) => index !== itemIndex));
        }}
        definition={columns.map(({ key, label: columnLabel, numeric = false }, column) => ({
          label: columnLabel,
          errorText: (_: unknown, index: number) => rowError(index, key),
          control: ({ row }: { row: TextRow<Key> }, index: number) => (
            <Input
              ref={(input) => {
                if (column !== 0) return;
                if (input === null) firstInputs.current.delete(index);
                else firstInputs.current.set(index, input);
              }}
              value={row[key]}
              disabled={disabled}
              {...(numeric && { inputMode: 'numeric' as const })}
              onChange={({ detail }) =>
                onChange((current) =>
                  current.map((each, at) => (at === index ? { ...each, [key]: detail.value } : each)),
                )
              }
            />
          ),
        }))}
      />
    </FormField>
  );
}
