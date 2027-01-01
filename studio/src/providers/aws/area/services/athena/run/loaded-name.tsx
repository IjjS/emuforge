import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Icon from '@cloudscape-design/components/icon';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId } from 'react';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';

interface LoadedNameProps {
  label: string;
  name: string;
  /** What is still to be done about it. */
  guidance: string | undefined;
  /** Go on without a database. A saved query needs one, so it has no such way out. */
  onClear?: (() => void) | undefined;
  /** The database chosen in place of this one, which is cleared with it. */
  replacement?: string | undefined;
}

/** The catalog or database that a loaded query names, whatever the fields below hold. */
export function LoadedName({ label, name, guidance, onClear, replacement }: LoadedNameProps) {
  const effect = useId();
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
        <div>
          <Button formAction="none" onClick={onClear} {...(replacement !== undefined && { ariaDescribedby: effect })}>
            Clear database
          </Button>
          {replacement !== undefined && (
            <Box id={effect} variant="small" display="block">
              Also clears the chosen database {nameIdentity(replacement)}.
            </Box>
          )}
        </div>
      )}
    </SpaceBetween>
  );
}
