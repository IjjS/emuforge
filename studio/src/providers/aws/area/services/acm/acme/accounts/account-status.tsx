import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../../../components/value-text';

const INDICATOR = new Map<string, StatusIndicatorProps.Type>([
  ['VALID', 'success'],
  ['DEACTIVATED', 'stopped'],
  ['REVOKED', 'error'],
]);

/** The returned status of an ACME account; one not known is shown as it is, with a neutral mark. */
export function AccountStatus({ status }: { status: string | undefined }) {
  if (!status) return '-';
  return (
    <StatusIndicator type={INDICATOR.get(status) ?? 'info'}>
      <ValueText kind="fixed" value={status} />
    </StatusIndicator>
  );
}
