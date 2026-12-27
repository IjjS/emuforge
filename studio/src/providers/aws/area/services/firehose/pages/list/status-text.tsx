import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../../../components/value-text';

const TYPES: ReadonlyMap<string, StatusIndicatorProps.Type> = new Map([
  ['ACTIVE', 'success'],
  ['CREATING', 'in-progress'],
  ['DELETING', 'in-progress'],
  ['CREATING_FAILED', 'error'],
  ['DELETING_FAILED', 'error'],
  // Of stream encryption.
  ['ENABLED', 'success'],
  ['ENABLING', 'in-progress'],
  ['DISABLING', 'in-progress'],
  ['DISABLED', 'stopped'],
  ['ENABLING_FAILED', 'error'],
  ['DISABLING_FAILED', 'error'],
]);

/** The status of a stream or of its encryption, as returned. */
export function StatusText({ status }: { status: string | undefined }) {
  if (!status) return <>-</>;
  return (
    <StatusIndicator type={TYPES.get(status) ?? 'info'}>
      <ValueText kind="fixed" value={status} />
    </StatusIndicator>
  );
}
