import type { KeyMetadata } from '@aws-sdk/client-kms';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { Grants } from './grants';
import { KeyPolicy } from './key-policy';

export interface AccessProps {
  connection: AreaConnection;
  keyId: string;
  /** The key's signing Region, the default when not given. */
  region?: string | undefined;
  writesEnabled?: boolean;
  keyMissing?: boolean;
}

/** The access panel's props: what each part takes, and the key as the page read it (`undefined` until it is). */
export interface AccessPanelProps extends AccessProps {
  metadata: KeyMetadata | undefined;
}

export function Access({
  connection,
  keyId,
  region,
  writesEnabled = true,
  keyMissing = false,
  metadata,
}: AccessPanelProps) {
  const grants = useRef<HTMLDivElement>(null);
  return (
    <SpaceBetween key={JSON.stringify([connection.engineOrigin, region, keyId])} size="l">
      <Link
        href="#kms-grants"
        onFollow={(event) => {
          const section = grants.current;
          if (section === null) return;
          event.preventDefault();
          section.focus({ preventScroll: true });
          section.scrollIntoView({ block: 'start' });
        }}
      >
        Jump to grants
      </Link>
      <KeyPolicy
        connection={connection}
        keyId={keyId}
        region={region}
        writesEnabled={writesEnabled}
        keyMissing={keyMissing}
      />
      <Grants
        connection={connection}
        keyId={keyId}
        region={region}
        writesEnabled={writesEnabled}
        keyMissing={keyMissing}
        metadata={metadata}
        sectionRef={grants}
      />
    </SpaceBetween>
  );
}
