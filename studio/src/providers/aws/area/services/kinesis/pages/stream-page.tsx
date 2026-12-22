import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { ConsumersSection } from '../components/consumers-section';
import {
  EncryptionActions,
  encryptionUnavailableReason,
  type EncryptionAction,
  type EncryptionFailures,
} from '../components/encryption-actions';
import { EncryptionKeyDialog, StopEncryptionDialog } from '../components/encryption-dialog';
import { PutRecordDialog } from '../components/put-record-dialog';
import { RecordsSection } from '../components/records-section';
import { ShardsTable } from '../components/shards-table';
import { StreamActions } from '../components/stream-actions';
import { StreamDetails, StreamReadFailure } from '../components/stream-details';
import { TagsTable } from '../components/tags-table';
import { useConsumerListing } from '../consumer-queries';
import { isInBetween, isReady } from '../format';
import { STREAMS_PATH, streamName } from '../paths';
import { useStream } from '../queries';
import { useShardListing, useStreamTags } from '../stream-queries';
import { isMissingKinesisResource } from '../streams-api';
import { useSettingsChanges } from './settings-changes';

type EncryptionEdit = { action: EncryptionAction; arn: string; reference: string | undefined };

function NotFound() {
  const follow = useFollow();
  return (
    <Container>
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="s">
          <Box variant="strong">Stream not found</Box>
          <Link href={STREAMS_PATH} onFollow={follow}>
            Streams
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

function StreamView({ connection, name }: { connection: AreaConnection; name: string }) {
  const endpoint = connection.engineOrigin;
  const reading = useStream(endpoint, name);
  const stream = reading.value?.found === true ? reading.value.stream : undefined;
  const [shardGeneration, setShardGeneration] = useState(0);
  const [tagGeneration, setTagGeneration] = useState(0);
  const [previousStatus, setPreviousStatus] = useState(stream?.status);
  const status = stream?.status;
  const [lastRead, setLastRead] = useState(reading.value);
  if (!reading.loading && lastRead !== reading.value) setLastRead(reading.value);
  // Keep the Consumers section mounted while refreshing the count after a deregistration.
  const [keepSummary, setKeepSummary] = useState(false);
  if (!reading.loading && keepSummary) setKeepSummary(false);
  const recordsRead = reading.loading ? lastRead : reading.value;
  const displayedRead = keepSummary ? recordsRead : reading.value;
  const recordsStream = recordsRead?.found === true ? recordsRead.stream : undefined;
  const displayedStream = displayedRead?.found === true ? displayedRead.stream : undefined;
  const [encryption, setEncryption] = useState<EncryptionEdit>();
  const [encryptionFailures, setEncryptionFailures] = useState<EncryptionFailures>({});
  const [missingRefusal, setMissingRefusal] = useState<RequestFailure>();
  const [putOpen, setPutOpen] = useState(false);
  const [putUnavailable, setPutUnavailable] = useState(false);

  if (status !== previousStatus) {
    setPreviousStatus(status);
    if (stream !== undefined && isInBetween(previousStatus) && !isInBetween(status)) {
      // Newly enabled shards already start their first read. Only reset a listing that was enabled.
      if (isReady(previousStatus)) setShardGeneration((current) => current + 1);
      setTagGeneration((current) => current + 1);
    }
  }

  const shards = useShardListing(endpoint, name, displayedRead, shardGeneration);
  const tags = useStreamTags(endpoint, name, displayedRead, tagGeneration);
  const consumers = useConsumerListing(endpoint, name, recordsStream?.arn, isReady(recordsStream?.status), 0);
  const flash = usePageFlash();

  function refreshTags() {
    setTagGeneration((current) => current + 1);
  }

  function refresh() {
    reading.refresh();
    setShardGeneration((current) => current + 1);
    refreshTags();
    consumers.refresh();
  }

  const settings = useSettingsChanges(name, refresh);
  const encryptionReason = encryptionUnavailableReason(stream);
  const currentReference = stream?.encryptionType === 'KMS' ? stream.keyId : undefined;
  const streamMissing = reading.value?.found === false;
  if (encryption !== undefined && streamMissing) setEncryption(undefined);

  function handleOpenEncryption(action: EncryptionAction) {
    if (!stream?.arn || encryptionReason !== undefined) return;
    setMissingRefusal(undefined);
    setEncryption({ action, arn: stream.arn, reference: currentReference });
  }

  function handleEncryptionFailure(failure: RequestFailure) {
    if (failure.kind === 'not-implemented') {
      const kind = encryption?.action === 'stop' ? 'stop' : 'key';
      setEncryptionFailures((current) => ({ ...current, [kind]: failure }));
    }
    if (isMissingKinesisResource(failure)) setMissingRefusal(failure);
    settings.onFailure(failure);
  }

  const missingItem =
    missingRefusal === undefined ? undefined : actionFailureItem(missingRefusal, missingRefusal.operation, endpoint);

  let content;
  if (reading.failure !== undefined) {
    content = (
      <Container>
        <StreamReadFailure failure={reading.failure} connection={connection} resource="stream" onRetry={refresh} />
      </Container>
    );
  } else if (reading.loading && displayedStream === undefined) {
    content = (
      <Container>
        <Box textAlign="center">
          <StatusIndicator type="loading">Loading stream</StatusIndicator>
        </Box>
      </Container>
    );
  } else if (displayedStream === undefined) {
    content = (
      <SpaceBetween size="s">
        {streamMissing && missingItem !== undefined && (
          <Alert type="error" header={missingItem.header}>
            {missingItem.content}
          </Alert>
        )}
        <NotFound />
      </SpaceBetween>
    );
  } else {
    content = (
      <SpaceBetween size="l">
        <StreamDetails
          stream={displayedStream}
          encryptionActions={
            <EncryptionActions stream={displayedStream} failures={encryptionFailures} onOpen={handleOpenEncryption} />
          }
        />
        <ShardsTable connection={connection} ready={isReady(displayedStream.status)} listing={shards} />
        <ConsumersSection
          connection={connection}
          streamName={name}
          status={displayedStream.status}
          listing={consumers}
          onDeregistered={(consumer) => {
            flash.show([{ type: 'success', content: `Consumer ${consumer} deregistered.` }]);
            setKeepSummary(true);
            consumers.refresh();
            reading.refresh();
          }}
        />
        <TagsTable connection={connection} state={tags} onRetry={refreshTags} />
      </SpaceBetween>
    );
  }

  const encryptionDialog =
    encryption === undefined || streamMissing
      ? undefined
      : {
          name,
          connection,
          arn: encryption.arn,
          unavailableReason:
            encryptionReason ??
            (stream?.arn !== encryption.arn || currentReference !== encryption.reference
              ? 'Encryption settings changed. Reopen the dialog to edit the current settings.'
              : undefined),
          onSaved: (message: string) => {
            setMissingRefusal(undefined);
            setEncryption(undefined);
            settings.onSaved(message);
          },
          onFailure: handleEncryptionFailure,
          onDismiss: () => setEncryption(undefined),
        };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <StreamActions
              stream={stream}
              connection={connection}
              tags={tags}
              flash={flash}
              refresh={refresh}
              refreshing={reading.loading && lastRead?.found === true}
              refreshTags={refreshTags}
              onDeleted={(deleted) =>
                flash.handOver(STREAMS_PATH, [{ type: 'success', content: `Stream ${deleted} is being deleted.` }])
              }
            />
          }
        >
          <ValueText kind="name" value={name} none="Stream" />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {content}
        {recordsStream !== undefined && (
          <RecordsSection
            connection={connection}
            name={recordsStream.name}
            status={recordsStream.status}
            putUnavailable={putUnavailable}
            onOpenPut={() => setPutOpen(true)}
          />
        )}
      </SpaceBetween>
      {encryptionDialog !== undefined && encryption?.action === 'stop' && encryption.reference !== undefined && (
        <StopEncryptionDialog {...encryptionDialog} reference={encryption.reference} />
      )}
      {encryptionDialog !== undefined && encryption?.action !== 'stop' && (
        <EncryptionKeyDialog
          {...encryptionDialog}
          reference={encryption?.reference}
          onLookupUnavailable={(failure) => setEncryptionFailures((current) => ({ ...current, key: failure }))}
        />
      )}
      {putOpen && (
        <PutRecordDialog
          connection={connection}
          name={name}
          ready={recordsStream !== undefined && isReady(recordsStream.status)}
          onPut={(message) => {
            setPutOpen(false);
            flash.show([{ type: 'success', content: message }]);
          }}
          onUnavailable={() => setPutUnavailable(true)}
          onDismiss={() => setPutOpen(false)}
        />
      )}
    </ContentLayout>
  );
}

export function StreamPage({ connection }: ScreenPageProps) {
  useShowsResources('streams');
  const [query] = useSearchParams();
  const name = streamName(query);
  return <StreamView key={JSON.stringify([connection.engineOrigin, name])} connection={connection} name={name} />;
}
