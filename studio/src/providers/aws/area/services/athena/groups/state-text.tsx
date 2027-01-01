import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../../components/value-text';
import { workGroupStatus, type WorkGroupStatus } from './requests';

const TYPES: Readonly<Record<WorkGroupStatus, StatusIndicatorProps.Type>> = {
  enabled: 'success',
  disabled: 'stopped',
  other: 'info',
};

/** A group's state in the emulator's own word. */
export function StateText({ state }: { state: string }) {
  return (
    <StatusIndicator type={TYPES[workGroupStatus(state)]}>
      <ValueText kind="fixed" value={state} />
    </StatusIndicator>
  );
}
