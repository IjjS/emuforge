import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useLayoutEffect, useRef, useState, type ComponentType } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import type { ScreenPageProps } from '../../../../screens';
import { STREAMS_PATH, STREAMS_TITLE } from '../../entries';
import { streamNameFrom } from '../../paths';
import { useStream } from '../../queries';
import type { StreamDescription, StreamRead } from '../../requests/streams';
import { FirehoseReadFailure } from '../list/read-failure';
import { useUpdateAccepted } from './outcomes';
import { StreamDetails } from './stream-details';

/** What the page hands to the actions and the tags it is given. */
export interface StreamSlotProps {
  connection: AreaConnection;
  name: string;
  /**
   * The current description. `undefined` while there is none, as after a failed refresh. The slots stay mounted
   * then, so an open dialog and the result it shows are kept, and nothing can be started from an old description.
   */
  stream: StreamDescription | undefined;
  /**
   * The last description that was read says that the stream does not exist. It holds while the stream is read again and
   * when that read fails, until one finds the stream. The slots stay mounted then too, for the whole visit, so a write
   * that is still pending can show how it ends. They offer nothing meanwhile.
   */
  missing: boolean;
  /** Grows with each Refresh of the page, for a slot with reads of its own. */
  refreshes: number;
  /**
   * Call it when a write that changes the description is accepted, from the write's `accepted` callback. If the
   * description then cannot be read, the page says that the request was accepted.
   */
  onAccepted: () => void;
}

export interface StreamDetailPageProps extends ScreenPageProps {
  /** The stream's actions, beside Refresh in the page's header. A component of its own module, never an inline one. */
  Actions?: ComponentType<StreamSlotProps>;
  /** The stream's tags, below its settings. They have a read of their own. */
  Tags?: ComponentType<StreamSlotProps>;
}

export function StreamDetailPage({ params, ...page }: StreamDetailPageProps) {
  useShowsResources('delivery streams');
  const name = streamNameFrom(params);
  // Another stream is another visit, with nothing of this one.
  return <StreamVisit key={JSON.stringify([page.connection.engineOrigin, name])} {...page} name={name} />;
}

function StreamVisit({ connection, name, Actions, Tags }: Omit<StreamDetailPageProps, 'params'> & { name: string }) {
  const follow = useFollow();
  const read = useStream(connection, name);
  const { value, failure } = read;
  const [refreshes, setRefreshes] = useState(0);
  // An accepted write that has not been read back, with the answer shown when it was accepted.
  const updated = useUpdateAccepted();
  const [accepted, setAccepted] = useState<{ before: StreamRead | undefined } | undefined>(
    updated ? { before: undefined } : undefined,
  );
  if (accepted !== undefined && value !== undefined && value !== accepted.before) setAccepted(undefined);

  // A write can be accepted long after the render that sent it.
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  }, [value]);

  // What the slots go by. A read that is pending or failed does not say that a missing stream is back.
  const [missing, setMissing] = useState(false);
  if (value !== undefined && missing === value.found) setMissing(!value.found);
  const stream = value?.found ? value.stream : undefined;
  const slot: StreamSlotProps = {
    connection,
    name,
    stream,
    missing,
    refreshes,
    onAccepted: () => setAccepted({ before: latest.current }),
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              loading={read.reading}
              // While there is nothing to show, the page says itself that it is loading.
              loadingText={read.loading ? '' : 'Refreshing delivery stream'}
              disabled={failure?.kind === 'not-implemented'}
              onClick={() => {
                read.refresh();
                setRefreshes((count) => count + 1);
              }}
            />
            {Actions && <Actions {...slot} />}
          </SpaceBetween>
        }
      >
        <NameText name={name} />
      </Header>
      {stream !== undefined && <StreamDetails stream={stream} />}
      {stream === undefined && (
        <Container>
          {read.loading && (
            <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
              <StatusIndicator type="loading">Loading delivery stream…</StatusIndicator>
            </Box>
          )}
          {failure !== undefined && (
            <FirehoseReadFailure
              failure={failure}
              connection={connection}
              item="delivery stream"
              onRetry={read.refresh}
              accepted={accepted !== undefined}
            />
          )}
          {value?.found === false && (
            <SpaceBetween size="xs" alignItems="center">
              <Box nativeAttributes={{ role: 'status' }}>
                Delivery stream <NameText name={name} /> was not found.
              </Box>
              <Link href={STREAMS_PATH} onFollow={follow}>
                {STREAMS_TITLE}
              </Link>
            </SpaceBetween>
          )}
        </Container>
      )}
      {Tags && <Tags {...slot} />}
    </SpaceBetween>
  );
}
