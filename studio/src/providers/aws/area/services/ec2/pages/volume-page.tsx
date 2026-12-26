import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { actionFailureItem, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { Ec2ReadFailure } from '../components/ec2-read-action';
import { unavailableRead, unavailableReason } from '../components/ec2-read-unavailable';
import { VolumeAttachDialog } from '../components/volume-attach-dialog';
import { VolumeDeleteDialog } from '../components/volume-delete-dialog';
import { VolumeDetachDialog } from '../components/volume-detach-dialog';
import { volumeOutage } from '../components/volume-outage';
import { VolumeOutage } from '../components/volume-read-failure';
import { VolumeTags } from '../components/volume-tags';
import { instanceHref, NONE } from '../format';
import {
  attachVolume,
  deleteVolume,
  detachVolume,
  VOLUME_OPERATIONS,
  type AttachmentTarget,
  type Volume,
  type VolumeAttachment,
} from '../volume-api';
import { VOLUMES_PATH, VOLUMES_WORD, volumeSizeText } from '../volume-format';
import {
  ATTACHMENT_CONFIRMATION_MS,
  attachmentChangeConfirmed,
  useRefreshVolumeData,
  useVolume,
  type AttachmentChange,
} from '../volume-queries';

type Action = 'attach' | 'detach' | 'delete';
type Dialog = { action: 'detach'; target: AttachmentTarget } | { action: 'attach' | 'delete' };
type VolumeMutation = AttachmentChange | { action: 'delete' };
const TIMEOUT_DETAIL = 'The details below show the latest state reported by the emulator.';
const timeoutHeadings = {
  attach: 'Attachment confirmation timed out',
  detach: 'Detachment confirmation timed out',
};

const actions = {
  attach: { operation: VOLUME_OPERATIONS.attachVolume, label: 'Attach volume' },
  detach: { operation: VOLUME_OPERATIONS.detachVolume, label: 'Detach volume' },
  delete: { operation: VOLUME_OPERATIONS.deleteVolume, label: 'Delete volume' },
};

/** Yes and No as returned; an answer without the field says neither. */
function encryptedText(encrypted: boolean | undefined): string | undefined {
  if (encrypted === undefined) return undefined;
  return encrypted ? 'Yes' : 'No';
}

/** Why a volume in `state` cannot be attached. */
function attachReason(state: string | undefined): string {
  const rule = 'Only an available volume can be attached.';
  return state === undefined ? rule : `${rule} The state of this volume is ${state}.`;
}

function Details({ volume }: { volume: Volume }) {
  return (
    <Container header={<Header variant="h2">Volume details</Header>}>
      <KeyValuePairs
        ariaLabel="Volume details"
        columns={3}
        // Room for a whole volume ID and its copy control: at 390 wide the pairs stand one above the other.
        minColumnWidth={220}
        items={[
          { label: 'Volume ID', value: <CopyValue label="Volume ID" kind="name" value={volume.id} /> },
          { label: 'Size', value: <ValueText kind="fixed" value={volumeSizeText(volume.size)} none={NONE} /> },
          { label: 'Type', value: <ValueText kind="fixed" value={volume.type} none={NONE} /> },
          { label: 'Availability Zone', value: <ValueText kind="fixed" value={volume.zone} none={NONE} /> },
          { label: 'State', value: <ValueText kind="fixed" value={volume.state} none={NONE} /> },
          {
            label: 'Encrypted',
            value: <ValueText kind="fixed" value={encryptedText(volume.encrypted)} none={NONE} />,
          },
          {
            label: 'KMS key',
            value: (
              <CopyValue
                label="KMS key"
                kind={volume.kmsKeyId?.startsWith('arn:') ? 'address' : 'name'}
                value={volume.kmsKeyId}
                none={NONE}
              />
            ),
          },
          {
            label: 'Source snapshot',
            value: <CopyValue label="Source snapshot" kind="name" value={volume.snapshotId} none={NONE} />,
          },
        ]}
      />
    </Container>
  );
}

function Attachments({
  volume,
  detachDisabled,
  onDetach,
}: {
  volume: Volume;
  detachDisabled: boolean;
  onDetach: (target: AttachmentTarget) => void;
}) {
  const follow = useFollow();
  return (
    <Table<VolumeAttachment>
      variant="container"
      header={<Header variant="h2">Attachments</Header>}
      items={volume.attachments}
      wrapLines
      empty={
        <Box textAlign="center" variant="strong" color="inherit">
          No attachments
        </Box>
      }
      columnDefinitions={[
        {
          id: 'instance',
          header: 'Instance ID',
          isRowHeader: true,
          minWidth: 220,
          cell: ({ instanceId, device, state }) =>
            instanceId === undefined ? (
              NONE
            ) : (
              <SpaceBetween size="xs">
                <Link href={instanceHref(instanceId)} onFollow={follow}>
                  <ValueText kind="name" value={instanceId} />
                </Link>
                {device !== undefined && (
                  <Button
                    disabled={detachDisabled || state !== 'attached'}
                    onClick={() => {
                      onDetach({ instanceId, device });
                    }}
                  >
                    Detach volume
                  </Button>
                )}
              </SpaceBetween>
            ),
        },
        {
          id: 'device',
          header: 'Device',
          minWidth: 'calc(24ch + 40px)',
          cell: ({ device }) => <ValueText kind="name" value={device} none={NONE} />,
        },
        { id: 'state', header: 'State', cell: ({ state }) => <ValueText kind="fixed" value={state} none={NONE} /> },
      ]}
    />
  );
}

function NotFound() {
  const follow = useFollow();
  return (
    <Container>
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xs">
          <Box variant="strong">Volume not found</Box>
          <Link href={VOLUMES_PATH} onFollow={follow}>
            View volumes
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

function VolumeVisit({
  connection,
  id,
  endpoint,
}: Pick<ScreenPageProps, 'connection'> & {
  id: string;
  endpoint: string | undefined;
}) {
  const [dialog, setDialog] = useState<Dialog>();
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState<Action[]>([]);
  const [settlement, setSettlement] = useState<{ change: AttachmentChange; expired: boolean }>();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const pageSignal = usePageSignal();
  const flash = usePageFlash();
  const refreshData = useRefreshVolumeData();
  const [announcement, announce] = useAnnouncer();
  const tracking = settlement?.expired === false ? settlement.change : undefined;
  const { value: read, failure: readFailure, refresh } = useVolume(endpoint, id, tracking);
  useEffect(() => {
    if (tracking === undefined) return;
    const timer = setTimeout(() => {
      setSettlement((current) => (current?.change === tracking ? { change: tracking, expired: true } : current));
    }, ATTACHMENT_CONFIRMATION_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [tracking]);
  const volume = read?.found === true ? read.volume : undefined;
  const failureState = readFailure === undefined ? undefined : readFailureState(readFailure, connection, 'volume');
  const outage = volumeOutage(connection, 'volume');
  const unavailableDetail = unavailableRead(readFailure);
  const [seenFailure, setSeenFailure] = useState<string>();
  const [announcedTimeout, setAnnouncedTimeout] = useState<AttachmentChange>();
  const expiredChange = settlement?.expired === true ? settlement.change : undefined;
  const timeoutHeading = expiredChange === undefined ? undefined : timeoutHeadings[expiredChange.action];
  if (failureState?.firstText !== seenFailure) {
    setSeenFailure(failureState?.firstText);
    if (failureState !== undefined) announce(failureState.firstText);
  }
  if (
    settlement !== undefined &&
    read !== undefined &&
    (volume === undefined || attachmentChangeConfirmed(volume, settlement.change))
  ) {
    setSettlement(undefined);
  } else if (volume !== undefined && timeoutHeading !== undefined && expiredChange !== announcedTimeout) {
    setAnnouncedTimeout(expiredChange);
    announce(`${timeoutHeading}. ${TIMEOUT_DETAIL}`);
  }

  const open = (next: Dialog) => {
    setFailure(undefined);
    setDialog(next);
  };

  async function confirm(operation: VolumeMutation) {
    const { action } = operation;
    if (endpoint === undefined || inFlight.current || unavailable.includes(action)) return;

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      if (operation.action === 'delete') {
        await deleteVolume(endpoint, id, signal);
        if (signal.aborted) return;
        flash.handOver(VOLUMES_PATH, [{ type: 'success', content: `Volume ${id} deleted.` }]);
        refreshData(id);
      } else {
        const request = operation.action === 'attach' ? attachVolume : detachVolume;
        await request(endpoint, id, operation.target, signal);
        if (signal.aborted) return;
        setSettlement({ change: operation, expired: false });
        const result = operation.action === 'attach' ? 'Attachment' : 'Detachment';
        flash.show([{ type: 'success', content: `${result} requested for ${id}.` }]);
        refreshData(id, operation.target.instanceId);
      }
      setDialog(undefined);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, actions[action].operation);
      if (reason.kind === 'not-implemented') {
        setUnavailable((current) => [...current, action]);
        if (action === 'delete') {
          setDialog(undefined);
          flash.show([actionFailureItem(reason, actions[action].label, endpoint)]);
          return;
        }
      }
      setFailure(actionFailureItem(reason, actions[action].label, endpoint));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  const dialogStatus = {
    pending,
    failure,
    unavailable: dialog !== undefined && unavailable.includes(dialog.action),
    onDismiss: () => {
      setDialog(undefined);
    },
  };
  const settling = tracking !== undefined;
  const attachBlocked = settling || unavailable.includes('attach');

  let content;
  if (outage !== undefined) {
    content = (
      <Container>
        <VolumeOutage state={outage} />
      </Container>
    );
  } else if (readFailure !== undefined && failureState !== undefined) {
    content = (
      <Container>
        <Ec2ReadFailure failure={readFailure} state={failureState} onRetry={refresh} />
      </Container>
    );
  } else if (read === undefined) {
    content = (
      <Container>
        <Box textAlign="center" color="inherit">
          <StatusIndicator type="loading">Loading volume</StatusIndicator>
        </Box>
      </Container>
    );
  } else if (volume === undefined) {
    content = <NotFound />;
  } else {
    content = (
      <SpaceBetween size="l">
        {timeoutHeading !== undefined && (
          <Alert type="warning" header={timeoutHeading}>
            {TIMEOUT_DETAIL}
          </Alert>
        )}
        <Details volume={volume} />
        <Attachments
          volume={volume}
          detachDisabled={settling || unavailable.includes('detach')}
          onDetach={(target) => {
            open({ action: 'detach', target });
          }}
        />
        <VolumeTags tags={volume.tags ?? []} />
      </SpaceBetween>
    );
  }

  return (
    <>
      <ContentLayout
        header={
          <Header
            variant="h1"
            actions={
              <SpaceBetween size="xs" direction="horizontal">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh"
                  disabled={endpoint === undefined || pending || unavailableDetail !== undefined}
                  {...(unavailableDetail !== undefined && { disabledReason: unavailableReason(unavailableDetail) })}
                  onClick={refresh}
                />
                {volume !== undefined && (
                  <Button
                    disabled={attachBlocked || volume.state !== 'available'}
                    {...(!attachBlocked && { disabledReason: attachReason(volume.state) })}
                    onClick={() => {
                      open({ action: 'attach' });
                    }}
                  >
                    Attach volume
                  </Button>
                )}
                {volume !== undefined && (
                  <Button
                    disabled={settling || unavailable.includes('delete')}
                    onClick={() => {
                      open({ action: 'delete' });
                    }}
                  >
                    Delete volume
                  </Button>
                )}
              </SpaceBetween>
            }
          >
            <ValueText kind="name" value={id} />
          </Header>
        }
      >
        {content}
      </ContentLayout>
      {announcement}
      {dialog?.action === 'attach' && endpoint !== undefined && (
        <VolumeAttachDialog
          {...dialogStatus}
          connection={connection}
          endpoint={endpoint}
          zone={volume?.zone}
          onConfirm={(target) => {
            void confirm({ action: 'attach', target });
          }}
        />
      )}
      {dialog?.action === 'detach' && (
        <VolumeDetachDialog
          {...dialogStatus}
          id={id}
          target={dialog.target}
          onConfirm={() => {
            void confirm(dialog);
          }}
        />
      )}
      {dialog?.action === 'delete' && (
        <VolumeDeleteDialog
          {...dialogStatus}
          id={id}
          onConfirm={() => {
            void confirm({ action: 'delete' });
          }}
        />
      )}
    </>
  );
}

export function VolumePage({ connection, params }: ScreenPageProps) {
  useShowsResources(VOLUMES_WORD);
  const id = params['id'] ?? '';
  const endpoint = volumeOutage(connection, 'volume') === undefined ? connection.engineOrigin : undefined;
  // Losing the connection ends the visit's reads and mutations, even when the engine origin stays the same.
  return <VolumeVisit key={JSON.stringify([id, endpoint])} connection={connection} id={id} endpoint={endpoint} />;
}
