import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import { useEffect, useRef } from 'react';

import { MAX_TAGS } from '../../../../components/tags';
import type { TagRow } from '../../../../lib/tag-rows';
import type { Change } from '../../forms/common/contract';
import { useFields } from '../../forms/common/fields-context';
import { checkTags } from './draft';

/**
 * The tags of a new stream, with what a tag may be told inside the card (the area's `TagsField` holds no guidance).
 * The rows are one field of the form, `Tags`: its focus goes to the first input that is wrong.
 */
export function TagsSection({ rows, onChange }: { rows: readonly TagRow[]; onChange: Change<readonly TagRow[]> }) {
  const { errors, pending, bind } = useFields();
  const inputs = useRef(new Map<string, InputProps.Ref>());
  const check = checkTags(rows);
  const shown = errors.Tags !== undefined;
  const { firstInvalid } = check;
  const invalidPart = firstInvalid !== undefined && check.errors[firstInvalid] !== undefined ? 'key' : 'value';
  useEffect(() => {
    if (firstInvalid === undefined) return;
    const register = bind('Tags');
    register({ focus: () => inputs.current.get(`${String(firstInvalid)}-${invalidPart}`)?.focus() });
    return () => register(null);
  }, [bind, firstInvalid, invalidPart]);

  function field(row: TagRow, at: number, part: keyof TagRow) {
    const id = `${String(at)}-${part}`;
    return (
      <Input
        ref={(input) => {
          if (input === null) inputs.current.delete(id);
          else inputs.current.set(id, input);
        }}
        value={row[part]}
        readOnly={pending}
        onChange={({ detail }) =>
          onChange((latest) => latest.map((each, index) => (index === at ? { ...each, [part]: detail.value } : each)))
        }
      />
    );
  }

  return (
    <Container header={<Header variant="h2">Tags - optional</Header>}>
      <AttributeEditor
        items={rows}
        addButtonText="Add tag"
        removeButtonText="Remove"
        removeButtonAriaLabel={(row) => `Remove tag ${String(rows.indexOf(row) + 1)}`}
        disableAddButton={pending || rows.length >= MAX_TAGS}
        additionalInfo={`Use up to ${String(MAX_TAGS)} tags. Keys cannot start with aws:.`}
        isItemRemovable={() => !pending}
        onAddButtonClick={() => onChange((latest) => [...latest, { key: '', value: '' }])}
        onRemoveButtonClick={({ detail }) => onChange((latest) => latest.filter((_, at) => at !== detail.itemIndex))}
        definition={[
          {
            label: 'Key',
            control: (row, at) => field(row, at, 'key'),
            errorText: (_, at) => (shown ? check.errors[at] : undefined),
          },
          {
            label: 'Value - optional',
            control: (row, at) => field(row, at, 'value'),
            errorText: (_, at) => (shown ? check.valueErrors[at] : undefined),
          },
        ]}
      />
    </Container>
  );
}
