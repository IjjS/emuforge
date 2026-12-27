import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../../components/value-text';

function indicatorType(status: string): StatusIndicatorProps.Type {
  switch (status) {
    case 'ISSUED':
    case 'SUCCESS':
      return 'success';
    case 'PENDING_VALIDATION':
      return 'pending';
    case 'FAILED':
    case 'VALIDATION_TIMED_OUT':
    case 'REVOKED':
    case 'EXPIRED':
      return 'error';
    case 'INACTIVE':
      return 'stopped';
    default:
      return 'info';
  }
}

/** The status of a certificate or of one of its domain validations, in the emulator's own word. */
export function CertificateStatus({ status }: { status: string | undefined }) {
  if (!status) return '-';
  return (
    <StatusIndicator type={indicatorType(status)}>
      <ValueText kind="fixed" value={status} />
    </StatusIndicator>
  );
}
