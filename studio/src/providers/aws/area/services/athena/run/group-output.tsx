import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ValueText } from '../../../components/value-text';
import type { AthenaRead } from '../queries';
import { AthenaReadFailure } from '../shared/read-failure';
import type { WorkGroupDetail } from '../shared/work-groups';

const NO_VALUE = 'No value returned';

const flag = (value: boolean | undefined, on: string, off: string) =>
  value === undefined ? NO_VALUE : value ? on : off;

/** What the chosen group says of results. A query can run whatever comes of this read. */
export function GroupOutput({ group }: { group: AthenaRead<WorkGroupDetail> }) {
  const { value, failure, loading, reading, refresh } = group;
  const {
    ResultConfiguration: result,
    ManagedQueryResultsConfiguration: managed,
    EnforceWorkGroupConfiguration: enforced,
  } = value?.Configuration ?? {};
  return (
    <SpaceBetween size="xs">
      <SpaceBetween direction="horizontal" size="xs" alignItems="center">
        <Box variant="h3">Work group output</Box>
        <Button
          variant="icon"
          iconName="refresh"
          formAction="none"
          ariaLabel="Refresh work group settings"
          disabled={reading || failure?.kind === 'not-implemented'}
          onClick={refresh}
        />
      </SpaceBetween>
      <Box color="text-body-secondary">
        Choose an output location or use a work group with result storage configured. Work group settings can override
        your output settings.
      </Box>
      {loading && <StatusIndicator type="loading">Loading work group settings…</StatusIndicator>}
      {failure !== undefined && <AthenaReadFailure failure={failure} things="work group settings" onRetry={refresh} />}
      {value !== undefined && (
        <KeyValuePairs
          ariaLabel="Work group output"
          items={[
            {
              label: 'Output location',
              value: <ValueText kind="address" value={result?.OutputLocation} none={NO_VALUE} />,
            },
            { label: 'Managed results', value: flag(managed?.Enabled, 'Enabled', 'Disabled') },
            { label: 'Enforce work group settings', value: flag(enforced, 'Yes', 'No') },
          ]}
        />
      )}
    </SpaceBetween>
  );
}
