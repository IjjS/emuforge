import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../../components/value-text';
import { statusText } from '../format';

export function ConsumerStatus({ status }: { status: string | undefined }) {
  const statusValue = <ValueText kind="fixed" value={statusText(status)} />;
  switch (status) {
    case 'ACTIVE':
      return <StatusIndicator type="success">{statusValue}</StatusIndicator>;
    case 'CREATING':
    case 'DELETING':
      return <StatusIndicator type="in-progress">{statusValue}</StatusIndicator>;
    default:
      return <ValueText kind="fixed" value={status} none="-" />;
  }
}
