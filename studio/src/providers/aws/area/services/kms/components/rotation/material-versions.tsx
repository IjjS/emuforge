import Box from '@cloudscape-design/components/box';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { AreaConnection } from '../../../../components/emulator-line';
import { ReadFailure } from '../../../../components/failure-states';
import { ValueText } from '../../../../components/value-text';
import { readFailureState } from '../../queries';
import { STAGE_FIRST, type MaterialRotation } from './use-material-rotation';
import { useRotationRetryFocus } from './use-rotation-retry-focus';

/** The current and the staged version of imported material, between which an on-demand rotation changes. */
export function MaterialVersions({
  versions,
  connection,
  onRetry,
}: {
  versions: NonNullable<MaterialRotation['versions']>;
  connection: AreaConnection;
  onRetry: () => void;
}) {
  const { heading, retryRegion } = useRotationRetryFocus();
  const { failure } = versions;
  return (
    <div role="group" aria-label="Rotation of imported material">
      <Box variant="h3">
        <span ref={heading} tabIndex={-1}>
          Imported material
        </span>
      </Box>
      {failure !== undefined ? (
        <div ref={retryRegion} role="status">
          <ReadFailure
            state={readFailureState(failure, connection, `key material (${failure.operation})`)}
            onRetry={onRetry}
          />
        </div>
      ) : (
        <KeyValuePairs
          ariaLabel="Imported material versions"
          columns={2}
          items={[
            { label: 'Current material', value: <ValueText kind="name" value={versions.current} none="–" /> },
            {
              label: 'Staged material',
              value: versions.reading ? (
                <StatusIndicator type="loading">Reading…</StatusIndicator>
              ) : versions.staged.length === 0 ? (
                `None. ${STAGE_FIRST}`
              ) : (
                versions.staged.map((id) => (
                  <div key={id}>
                    <ValueText kind="name" value={id} />
                  </div>
                ))
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
