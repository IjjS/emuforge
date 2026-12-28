import AttributeEditor, { type AttributeEditorProps } from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef } from 'react';

import type { Change } from '../common/contract';
import { useFields } from '../common/fields-context';
import { newRow, type Row } from './rows';

interface RowFieldsProps<Member extends string> {
  path: string;
  /** What the rows are together: "Column mappings". */
  label: string;
  description?: string;
  /** One row by name: "mapping". */
  noun: string;
  members: readonly { member: Member; label: string }[];
  rows: readonly Row<Member>[];
  onChange: Change<readonly Row<Member>[]>;
}

/** Rows of texts in their order. An added row takes the focus, and the add button takes it from a removed one. */
export function RowFields<Member extends string>({
  path,
  label,
  description,
  noun,
  members,
  rows,
  onChange,
}: RowFieldsProps<Member>) {
  const { errors, pending, bind, focus } = useFields();
  const editor = useRef<AttributeEditorProps.Ref>(null);
  const added = useRef(false);
  const first = members[0]?.member;
  const last = rows.length - 1;
  useEffect(() => {
    if (added.current && first !== undefined) focus(`${path}.${String(last)}.${first}`);
    added.current = false;
  }, [last, first, path, focus]);

  return (
    <div role="group" aria-label={label}>
      <SpaceBetween size="xs">
        <div>
          <Box variant="awsui-key-label">{label}</Box>
          {description !== undefined && (
            <Box color="text-body-secondary" fontSize="body-s">
              {description}
            </Box>
          )}
        </div>
        <AttributeEditor
          ref={editor}
          items={rows}
          addButtonText={`Add ${noun}`}
          removeButtonText="Remove"
          removeButtonAriaLabel={(row) => `Remove ${noun} ${String(rows.indexOf(row) + 1)}`}
          disableAddButton={pending}
          isItemRemovable={() => !pending}
          onAddButtonClick={() => {
            added.current = true;
            const row = newRow(members.map(({ member }) => member));
            onChange((latest) => [...latest, row]);
          }}
          onRemoveButtonClick={({ detail }) => {
            const removed = rows[detail.itemIndex]?.id;
            editor.current?.focusAddButton();
            onChange((latest) => latest.filter(({ id }) => id !== removed));
          }}
          definition={members.map(({ member, label: name }) => ({
            label: name,
            errorText: (_: Row<Member>, index: number) => errors[`${path}.${String(index)}.${member}`],
            control: ({ id, texts }: Row<Member>, index: number) => (
              <Input
                ref={bind(`${path}.${String(index)}.${member}`)}
                value={texts[member]}
                readOnly={pending}
                onChange={({ detail }) =>
                  onChange((latest) =>
                    latest.map((row) =>
                      row.id === id ? { ...row, texts: { ...row.texts, [member]: detail.value } } : row,
                    ),
                  )
                }
              />
            ),
          }))}
        />
      </SpaceBetween>
    </div>
  );
}
