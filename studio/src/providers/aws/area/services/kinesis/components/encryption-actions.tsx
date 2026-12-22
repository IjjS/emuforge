import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { settingsUnavailableReason } from '../settings-state';
import type { StreamDetails } from '../streams-api';

export type EncryptionAction = 'start' | 'change' | 'stop';
type Action = (typeof ACTIONS)[number];

const ACTIONS = [
  ['start', 'Start encryption'],
  ['change', 'Change key'],
  ['stop', 'Stop encryption'],
  ['edit', 'Edit encryption'],
] as const;

const NO_KEY_ID = 'The stream did not return a key ID.';

// eslint-disable-next-line react-refresh/only-export-components -- the page and the controls share availability.
export function encryptionUnavailableReason(stream: StreamDetails | undefined): string | undefined {
  const inactive = settingsUnavailableReason(stream);
  if (inactive !== undefined) return inactive;
  if (stream?.encryptionType === 'KMS') return stream.keyId ? undefined : NO_KEY_ID;
  if (stream?.encryptionType !== 'NONE') return 'Encryption is unavailable.';
}

export interface EncryptionFailures {
  key?: RequestFailure;
  stop?: RequestFailure;
}

function unavailableOperation(failure: RequestFailure | undefined) {
  if (failure !== undefined) return `Not implemented by the emulator (${failure.operation}).`;
}

function actionsFor(type: string | undefined): readonly Action[] {
  if (type === 'NONE') return [ACTIONS[0]];
  if (type === 'KMS') return [ACTIONS[1], ACTIONS[2]];
  return [ACTIONS[3]];
}

export function EncryptionActions({
  stream,
  failures,
  onOpen,
}: {
  stream: StreamDetails;
  failures: EncryptionFailures;
  onOpen: (action: EncryptionAction) => void;
}) {
  const reason = encryptionUnavailableReason(stream);
  return (
    <SpaceBetween size="xxs">
      <SpaceBetween size="s">
        {actionsFor(stream.encryptionType).map(([action, label]) => {
          const unavailable = unavailableOperation(action === 'stop' ? failures.stop : failures.key);
          return (
            <Button
              key={action}
              variant={action === 'stop' ? 'normal' : 'inline-link'}
              {...(reason !== undefined || unavailable !== undefined ? { disabledReason: reason ?? unavailable } : {})}
              disabled={reason !== undefined || unavailable !== undefined}
              onClick={() => {
                if (action !== 'edit') onOpen(action);
              }}
            >
              {label}
            </Button>
          );
        })}
      </SpaceBetween>
      {reason !== undefined && (
        <Box variant="span" color="text-body-secondary">
          {reason}
        </Box>
      )}
    </SpaceBetween>
  );
}
