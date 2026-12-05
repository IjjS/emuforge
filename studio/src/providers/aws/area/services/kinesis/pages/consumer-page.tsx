import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import type { Tag } from '../../../components/tags';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { ConsumerStatus } from '../components/consumer-status';
import { DeregisterConsumerDialog } from '../components/deregister-consumer-dialog';
import { ManageTagsDialog } from '../components/manage-tags-dialog';
import { StreamReadFailure } from '../components/stream-details';
import { TagsTable } from '../components/tags-table';
import { CONSUMER_OPERATIONS, tagConsumer, untagConsumer, type ConsumerRow } from '../consumer-api';
import { useConsumer, useConsumerTags } from '../consumer-queries';
import { isReady } from '../format';
import { consumerAddress, isConsumerName, STREAMS_PATH, streamPath } from '../paths';
import { useInvalidateStreamReads, useStream } from '../queries';

const INACTIVE_REASON = 'Consumers can be changed only while the stream is active or updating.';

type OpenDialog =
  { kind: 'deregister'; consumer: ConsumerRow } | { kind: 'tags'; consumer: ConsumerRow; initialTags: readonly Tag[] };

function NotFound({ stream }: { stream?: string }) {
  const follow = useFollow();
  return (
    <Container>
      <Box textAlign="center">
        <SpaceBetween size="s">
          <Box variant="strong">{stream === undefined ? 'Stream not found' : 'Consumer not found'}</Box>
          <Link href={stream === undefined ? STREAMS_PATH : streamPath(stream)} onFollow={follow}>
            <ValueText kind="name" value={stream ?? 'Streams'} />
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

function ConsumerDetails({ consumer, stream }: { consumer: ConsumerRow; stream: string }) {
  const follow = useFollow();
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <SpaceBetween size="m">
        <KeyValuePairs items={[{ label: 'ARN', value: <CopyValue label="ARN" value={consumer.arn} /> }]} />
        <KeyValuePairs
          columns={3}
          items={[
            { label: 'Status', value: <ConsumerStatus status={consumer.status} /> },
            { label: 'Registered', value: <ValueText kind="fixed" value={creationDateText(consumer.registeredAt)} /> },
            {
              label: 'Stream',
              value: (
                <Link href={streamPath(stream)} onFollow={follow}>
                  <ValueText kind="name" value={stream} />
                </Link>
              ),
            },
          ]}
        />
      </SpaceBetween>
    </Container>
  );
}

function ConsumerView({ connection, stream, name }: { connection: AreaConnection; stream: string; name: string }) {
  const endpoint = connection.engineOrigin;
  const streamRead = useStream(endpoint, stream);
  const parent = streamRead.value?.found === true ? streamRead.value.stream : undefined;
  const consumerRead = useConsumer(endpoint, parent?.arn, name);
  const consumer = consumerRead.value?.found === true ? consumerRead.value.consumer : undefined;
  const [tagGeneration, setTagGeneration] = useState(0);
  const tags = useConsumerTags(endpoint, consumer?.arn, tagGeneration);
  const [openDialog, setOpenDialog] = useState<OpenDialog>();
  const flash = usePageFlash();
  const invalidateStreamReads = useInvalidateStreamReads();
  const changeReason = isReady(parent?.status) ? undefined : INACTIVE_REASON;
  const tagReason =
    changeReason ??
    (tags.kind === 'loading' ? 'Loading tags' : tags.kind === 'failed' ? 'Tags could not be read.' : undefined);

  function refreshTags() {
    setTagGeneration((current) => current + 1);
  }

  function handleDismiss() {
    setOpenDialog(undefined);
  }

  function handleDeregistered(deregistered: string) {
    invalidateStreamReads(stream);
    flash.handOver(streamPath(stream), [{ type: 'success', content: `Consumer ${deregistered} deregistered.` }]);
  }

  let content;
  const failure = streamRead.failure ?? consumerRead.failure;
  if (failure !== undefined) {
    const failedRead = streamRead.failure === undefined ? consumerRead : streamRead;
    content = (
      <Container>
        <StreamReadFailure
          failure={failure}
          connection={connection}
          resource={failedRead === streamRead ? 'stream' : 'consumer'}
          onRetry={failedRead.refresh}
        />
      </Container>
    );
  } else if (streamRead.loading || (parent?.arn !== undefined && consumerRead.loading)) {
    content = (
      <Container>
        <Box textAlign="center">
          <StatusIndicator type="loading">Loading consumer</StatusIndicator>
        </Box>
      </Container>
    );
  } else if (parent === undefined) {
    content = <NotFound />;
  } else if (consumer === undefined) {
    content = <NotFound stream={stream} />;
  } else {
    content = (
      <SpaceBetween size="l">
        <ConsumerDetails consumer={consumer} stream={stream} />
        <SpaceBetween size="xs">
          <Box textAlign="right">
            <Button
              disabled={tagReason !== undefined}
              disabledReason={tagReason}
              onClick={() => {
                if (tags.kind === 'ready') setOpenDialog({ kind: 'tags', consumer, initialTags: tags.tags });
              }}
            >
              Manage tags
            </Button>
          </Box>
          <TagsTable connection={connection} state={tags} onRetry={refreshTags} />
        </SpaceBetween>
      </SpaceBetween>
    );
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <>
              {consumer !== undefined && (
                <Button
                  disabled={changeReason !== undefined}
                  disabledReason={changeReason}
                  onClick={() => setOpenDialog({ kind: 'deregister', consumer })}
                >
                  Deregister
                </Button>
              )}
              {openDialog?.kind === 'deregister' && (
                <DeregisterConsumerDialog
                  streamName={stream}
                  consumerName={openDialog.consumer.name}
                  consumerArn={openDialog.consumer.arn}
                  connection={connection}
                  onDeregistered={handleDeregistered}
                  onDismiss={handleDismiss}
                />
              )}
            </>
          }
        >
          <ValueText kind="name" value={consumer?.name ?? (isConsumerName(name) ? name : 'Consumer')} />
        </Header>
      }
    >
      {content}
      {openDialog?.kind === 'tags' && (
        <ManageTagsDialog
          endpoint={endpoint}
          initialTags={openDialog.initialTags}
          state={consumer?.arn === openDialog.consumer.arn ? tags : { kind: 'loading' }}
          removeTags={(at, keys, signal) => untagConsumer(at, openDialog.consumer.arn, keys, signal)}
          putTags={(at, changes, signal) => tagConsumer(at, openDialog.consumer.arn, changes, signal)}
          operations={{ remove: CONSUMER_OPERATIONS.untagConsumer, put: CONSUMER_OPERATIONS.tagConsumer }}
          savedMessage={`Tags of consumer ${openDialog.consumer.name} saved.`}
          onSaved={(message) => {
            handleDismiss();
            flash.show([{ type: 'success', content: message }]);
            refreshTags();
          }}
          onPartialSave={(message) => {
            flash.show([{ type: 'error', content: message, announcedInDialog: true }]);
            refreshTags();
          }}
          onDismiss={handleDismiss}
        />
      )}
    </ContentLayout>
  );
}

export function ConsumerPage({ connection }: ScreenPageProps) {
  useShowsResources('consumers');
  const [query] = useSearchParams();
  const { stream, name } = consumerAddress(query);
  return <ConsumerView key={JSON.stringify([stream, name])} connection={connection} stream={stream} name={name} />;
}
