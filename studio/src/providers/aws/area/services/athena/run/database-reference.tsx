import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Icon from '@cloudscape-design/components/icon';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { NameText } from '../../../components/name-text';

interface DatabaseReferenceProps {
  label: string;
  name: string;
  /** What to do about it, for as long as the emulator does not list the pair that is chosen. */
  guidance: string | undefined;
  /** Go on without a database. A saved query needs one, so it has no such way out. */
  onClear: (() => void) | undefined;
}

/** The database that a loaded query names, whatever the fields below hold. */
export function DatabaseReference({ label, name, guidance, onClear }: DatabaseReferenceProps) {
  return (
    <SpaceBetween size="xs">
      <div>
        <Box variant="awsui-key-label">{label}</Box>
        <NameText name={name} />
        {guidance !== undefined && (
          // A status indicator would break its words anywhere in the narrow column.
          <Box color="text-status-warning">
            <Box variant="span" color="inherit" margin={{ right: 'xxs' }}>
              <Icon name="status-warning" />
            </Box>
            {guidance}
          </Box>
        )}
      </div>
      {onClear !== undefined && (
        <Button formAction="none" onClick={onClear}>
          Clear database
        </Button>
      )}
    </SpaceBetween>
  );
}
