import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import type { PageFlash } from '../../../components/page-flash';
import type { StreamTagsState } from '../stream-queries';
import type { StreamDetails } from '../streams-api';
import { DeleteStreamDialog } from './delete-stream-dialog';

interface StreamActionsProps {
  stream: StreamDetails | undefined;
  connection: AreaConnection;
  tags: StreamTagsState;
  refresh: () => void;
  refreshTags: () => void;
  flash: PageFlash;
  onDeleted: (name: string) => void;
}

export function StreamActions({ stream, connection, refresh, onDeleted }: StreamActionsProps) {
  const [deleting, setDeleting] = useState<string>();
  return (
    <>
      {stream !== undefined && (
        <SpaceBetween direction="horizontal" size="xs">
          <Button iconName="refresh" ariaLabel="Refresh" onClick={refresh} />
          <Button onClick={() => setDeleting(stream.name)}>Delete</Button>
        </SpaceBetween>
      )}
      {deleting !== undefined && (
        <DeleteStreamDialog
          name={deleting}
          connection={connection}
          onDeleted={(name) => {
            setDeleting(undefined);
            onDeleted(name);
          }}
          onDismiss={() => setDeleting(undefined)}
        />
      )}
    </>
  );
}
