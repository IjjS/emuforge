import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useId, useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState, useAnnouncer, type ReadFailureState } from '../../../components/failure-states';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useManifest } from '../image-page-queries';
import { BATCH_GET_IMAGE } from '../manifest-api';

interface ManifestSectionProps {
  connection: AreaConnection;
  name: string;
  digest: string;
}

function ManifestText({ text }: { text: string }) {
  const paneRef = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const measure = () => setOverflows(pane.scrollWidth > pane.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [text]);

  return (
    <SpaceBetween size="xxs">
      {overflows && (
        <Box id={hintId} variant="small">
          Scroll sideways to read the full manifest.
        </Box>
      )}
      <div
        ref={paneRef}
        role="region"
        aria-label="Manifest text"
        aria-describedby={overflows ? hintId : undefined}
        tabIndex={0}
        style={{ maxHeight: '20em', overflow: 'auto' }}
      >
        <Box variant="pre">{text}</Box>
      </div>
    </SpaceBetween>
  );
}

export function ManifestSection({ connection, name, digest }: ManifestSectionProps) {
  const read = useManifest(connection.engineOrigin, name, digest);
  const refusal = read.data?.kind === 'refused' ? read.data : undefined;
  const requestFailure = read.isError
    ? failureOf(read.error, BATCH_GET_IMAGE)
    : refusal?.code !== undefined && {
        kind: 'other' as const,
        operation: BATCH_GET_IMAGE,
        code: refusal.code,
        ...(refusal.reason === undefined ? {} : { message: refusal.reason }),
      };
  const failure: ReadFailureState | undefined = requestFailure
    ? readFailureState(requestFailure, connection, 'manifest')
    : refusal && {
        type: 'error',
        first: 'BatchGetImage failed',
        firstText: 'BatchGetImage failed',
        detail: refusal.reason ?? 'The emulator returned no manifest.',
        recovery: false,
      };
  const failureText = failure?.firstText;
  const [announcement, announce] = useAnnouncer();

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  const manifest = read.data?.kind === 'manifest' ? read.data : undefined;

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            !failure &&
            manifest?.text !== undefined && (
              <CopyToClipboard
                variant="button"
                textToCopy={manifest.text}
                copyButtonText="Copy manifest"
                copyButtonAriaLabel="Copy manifest"
                copySuccessText="Manifest copied"
                copyErrorText="Manifest could not be copied"
                popoverRenderWithPortal={false}
              />
            )
          }
        >
          Manifest
        </Header>
      }
    >
      {failure ? (
        <ReadFailure state={failure} onRetry={() => void read.refetch()} />
      ) : manifest === undefined ? (
        <Box textAlign="center">
          <StatusIndicator type="loading">Loading manifest</StatusIndicator>
        </Box>
      ) : (
        <SpaceBetween size="m">
          <KeyValuePairs
            columns={2}
            items={[
              { label: 'Media type', value: <ValueText kind="name" value={manifest.mediaType} none="-" /> },
              { label: 'Size', value: manifest.size === undefined ? '-' : `${manifest.size} bytes` },
            ]}
          />
          {manifest.text !== undefined && <ManifestText text={manifest.text} />}
        </SpaceBetween>
      )}
      {announcement}
    </Container>
  );
}
