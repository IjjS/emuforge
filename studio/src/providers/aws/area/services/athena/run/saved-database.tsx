import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { NameText } from '../../../components/name-text';

export const CHOOSE_DATABASE = 'Choose a database for this query.';

/** The database a saved query names. The guidance stays until the emulator lists the pair that is chosen. */
export function SavedDatabase({ name, verified }: { name: string; verified: boolean }) {
  return (
    <div>
      <Box variant="awsui-key-label">Saved database</Box>
      <NameText name={name} />
      {!verified && (
        <Box>
          <StatusIndicator type="warning">{CHOOSE_DATABASE}</StatusIndicator>
        </Box>
      )}
    </div>
  );
}
