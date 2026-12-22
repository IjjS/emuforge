import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';

import { CopyValue } from '../../../components/copy-value';
import { NameText } from '../../../components/name-text';
import { ValueText, type ValueKind } from '../../../components/value-text';

export function ApiName({ name }: { name: string | undefined }) {
  return <NameText name={name} none={name === '' ? 'Unnamed API' : '-'} />;
}

export function ReadValue({
  value,
  kind = 'fixed',
}: {
  value: string | number | boolean | undefined;
  kind?: ValueKind | undefined;
}) {
  const text = typeof value === 'boolean' ? (value ? 'Enabled' : 'Disabled') : value?.toString();
  return <ValueText kind={kind} value={text} none={text === '' ? 'Empty' : '-'} />;
}

type ReadField =
  | { label: string; value: string | number | boolean | undefined; kind?: ValueKind; copy?: false }
  | { label: string; value: string | undefined; kind: ValueKind; copy: true };

function fieldValue(field: ReadField) {
  const { label, value, kind } = field;
  return field.copy ? (
    <CopyValue label={label} value={field.value} kind={field.kind} none={value === '' ? 'Empty' : '-'} />
  ) : (
    <ReadValue value={value} kind={kind} />
  );
}

export function ReadFields({ fields }: { fields: ReadField[] }) {
  return (
    <KeyValuePairs
      columns={2}
      minColumnWidth={220}
      items={fields.map((field) => ({ label: field.label, value: fieldValue(field) }))}
    />
  );
}
