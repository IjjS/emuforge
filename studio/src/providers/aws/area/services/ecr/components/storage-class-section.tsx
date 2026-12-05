import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { ImageStatus } from '../image-api';
import { UPDATE_IMAGE_STORAGE_CLASS, isActivating, storageClassActions } from '../storage-class-api';

interface StorageClassSectionProps {
  status: ImageStatus;
  pending?: 'ARCHIVE' | 'STANDARD' | undefined;
  unavailable: boolean;
  onUpdate: (target: 'ARCHIVE' | 'STANDARD') => void;
}

export function StorageClassSection({ status, pending, unavailable, onUpdate }: StorageClassSectionProps) {
  const { archive, restore } = storageClassActions(status);
  const disabledReason = unavailable ? `${UPDATE_IMAGE_STORAGE_CLASS} is not implemented by the emulator.` : undefined;

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {(archive || pending === 'ARCHIVE') && (
                <Button
                  disabled={unavailable || pending === 'STANDARD'}
                  disabledReason={disabledReason}
                  loading={pending === 'ARCHIVE'}
                  onClick={() => {
                    if (pending === undefined) onUpdate('ARCHIVE');
                  }}
                >
                  Archive
                </Button>
              )}
              {(restore || pending === 'STANDARD') && (
                <Button
                  disabled={unavailable || pending === 'ARCHIVE'}
                  disabledReason={disabledReason}
                  loading={pending === 'STANDARD'}
                  onClick={() => {
                    if (pending === undefined) onUpdate('STANDARD');
                  }}
                >
                  Restore
                </Button>
              )}
            </SpaceBetween>
          }
        >
          Storage class
        </Header>
      }
    >
      <SpaceBetween size="xs">
        <Box variant="p">
          Archived images keep their tags and manifest. Restoring makes an image active again; it is activating until
          then.
        </Box>
        {isActivating(status) && (
          <>
            <StatusIndicator type="in-progress">Restoring</StatusIndicator>
            <Box variant="p">The image is being restored.</Box>
          </>
        )}
      </SpaceBetween>
    </Container>
  );
}
