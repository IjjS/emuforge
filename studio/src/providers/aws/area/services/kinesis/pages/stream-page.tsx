import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { PutRecordDialog } from '../components/put-record-dialog';
import { RecordsSection } from '../components/records-section';
import { ShardsTable } from '../components/shards-table';
import { StreamActions } from '../components/stream-actions';
import { StreamDetails, StreamReadFailure } from '../components/stream-details';
import { TagsTable } from '../components/tags-table';
import { isInBetween, isReady } from '../format';
import { STREAMS_PATH, streamName } from '../paths';
import { useStream } from '../queries';
import { useShardListing, useStreamTags } from '../stream-queries';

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
  const [lastStream, setLastStream] = useState(stream);
  if (!reading.loading && lastStream !== stream) setLastStream(stream);
  const recordsStream = reading.loading ? lastStream : stream;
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

  const shards = useShardListing(endpoint, name, reading.value, shardGeneration);
  const tags = useStreamTags(endpoint, name, reading.value, tagGeneration);
  const flash = usePageFlash();

  function refreshTags() {
    setTagGeneration((current) => current + 1);
  }

  function refresh() {
    reading.refresh();
    setShardGeneration((current) => current + 1);
    refreshTags();
  }

  let content;
  if (reading.failure !== undefined) {
    content = (
      <Container>
        <StreamReadFailure failure={reading.failure} connection={connection} resource="stream" onRetry={refresh} />
      </Container>
    );
  } else if (reading.loading) {
    content = (
      <Container>
        <Box textAlign="center">
          <StatusIndicator type="loading">Loading stream</StatusIndicator>
        </Box>
      </Container>
    );
  } else if (stream === undefined) {
    content = <NotFound />;
  } else {
    content = (
      <SpaceBetween size="l">
        <StreamDetails stream={stream} />
        <ShardsTable connection={connection} ready={isReady(status)} listing={shards} />
        <TagsTable connection={connection} state={tags} onRetry={refreshTags} />
      </SpaceBetween>
    );
  }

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
  return <StreamView key={name} connection={connection} name={name} />;
}
