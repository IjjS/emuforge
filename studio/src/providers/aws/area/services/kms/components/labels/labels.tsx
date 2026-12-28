import type { KeyMetadata } from '@aws-sdk/client-kms';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../../components/emulator-line';
import { Aliases } from './aliases';
import { Tags } from './tags';

export function Labels({
  connection,
  keyId,
  region,
  writesEnabled = true,
  keyMissing = false,
  metadata,
}: {
  connection: AreaConnection;
  keyId: string;
  /** The key's signing Region, the default when not given. */
  region?: string | undefined;
  writesEnabled?: boolean;
  keyMissing?: boolean;
  /** The key as the page read it; `undefined` until it is read. */
  metadata: KeyMetadata | undefined;
}) {
  // The AWS area remounts the whole page on target changes, independently of connection status.
  const scope = JSON.stringify([connection.engineOrigin, region, keyId]);

  return (
    <SpaceBetween key={scope} size="l">
      <Aliases
        connection={connection}
        keyId={keyId}
        region={region}
        writesEnabled={writesEnabled}
        keyMissing={keyMissing}
        keyState={metadata?.KeyState}
      />
      <Tags
        connection={connection}
        keyId={keyId}
        region={region}
        writesEnabled={writesEnabled}
        keyMissing={keyMissing}
      />
    </SpaceBetween>
  );
}
