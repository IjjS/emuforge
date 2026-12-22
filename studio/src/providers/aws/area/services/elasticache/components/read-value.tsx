import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';

import { CopyValue } from '../../../components/copy-value';
import { ValueText, type ValueKind } from '../../../components/value-text';

export type ReadScalar = string | number | boolean | undefined;

export function ReadValue({ value, kind = 'fixed' }: { value: ReadScalar; kind?: ValueKind | undefined }) {
  return <ValueText kind={kind} value={value === undefined ? undefined : String(value)} none="-" />;
}

export function ReadCopy({
  value,
  label,
  kind = 'name',
}: {
  value: string | undefined;
  label: string;
  kind?: ValueKind | undefined;
}) {
  return <CopyValue label={label} value={value} kind={kind} none="-" />;
}

export interface ReadField {
  label: string;
  value: ReadScalar;
  kind?: ValueKind | undefined;
  copy?: boolean;
}

export function ReadFields({ fields, columns = 3 }: { fields: ReadField[]; columns?: 1 | 2 | 3 | 4 }) {
  return (
    <KeyValuePairs
      columns={columns}
      items={fields.map(({ label, value, kind, copy }) => ({
        label,
        value: copy ? (
          <ReadCopy label={label} value={typeof value === 'string' ? value : undefined} kind={kind} />
        ) : (
          <ReadValue value={value} kind={kind} />
        ),
      }))}
    />
  );
}
