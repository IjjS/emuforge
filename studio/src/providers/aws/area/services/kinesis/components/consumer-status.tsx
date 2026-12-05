import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../../components/value-text';
import { statusText } from '../format';

export function ConsumerStatus({ status }: { status: string | undefined }) {
  switch (status) {
    case 'ACTIVE':
      return <StatusIndicator type="success">{statusText(status)}</StatusIndicator>;
    case 'CREATING':
    case 'DELETING':
      return <StatusIndicator type="in-progress">{statusText(status)}</StatusIndicator>;
    default:
      return <ValueText kind="fixed" value={status} none="-" />;
  }
}
