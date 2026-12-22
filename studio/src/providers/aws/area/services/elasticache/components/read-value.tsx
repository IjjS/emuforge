import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { CopyValue } from '../../../components/copy-value';
import { ValueText, type ValueKind } from '../../../components/value-text';

export type ReadScalar = string | number | boolean | undefined;

export function ReadValue({ value, kind = 'fixed' }: { value: ReadScalar; kind?: ValueKind | undefined }) {
  const text = typeof value === 'boolean' ? (value ? 'Enabled' : 'Disabled') : value?.toString();
  return <ValueText kind={kind} value={text} none="-" />;
}

const STATUS_TYPES = new Map<string, StatusIndicatorProps.Type>([
  ['available', 'success'],
  ['creating', 'in-progress'],
  ['modifying', 'in-progress'],
  ['deleting', 'in-progress'],
  ['rebooting', 'in-progress'],
  ['rebooting cluster nodes', 'in-progress'],
  ['snapshotting', 'in-progress'],
]);

export function ReadStatus({ value }: { value: string | undefined }) {
  if (!value) return <>-</>;
  return (
    <StatusIndicator type={STATUS_TYPES.get(value) ?? 'info'}>
      <ValueText kind="fixed" value={value} />
    </StatusIndicator>
  );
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

export type ReadField =
  | { label: string; value: string | undefined; status: true }
  | { label: string; value: ReadScalar; kind?: ValueKind | undefined; copy?: boolean; status?: never };

function fieldValue(field: ReadField) {
  if (field.status) return <ReadStatus value={field.value} />;
  const { value, kind, label, copy } = field;
  if (copy) return <ReadCopy label={label} value={typeof value === 'string' ? value : undefined} kind={kind} />;
  return <ReadValue value={value} kind={kind} />;
}

export function ReadFields({ fields, columns = 3 }: { fields: ReadField[]; columns?: 1 | 2 | 3 | 4 }) {
  return (
    <KeyValuePairs
      columns={columns}
      items={fields.map((field) => ({ label: field.label, value: fieldValue(field) }))}
    />
  );
}
