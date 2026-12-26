import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import type { AsyncInvocationSettings } from '../api';
import { EDIT_ASYNC_INVOCATION, MAXIMUM_EVENT_AGE, MAXIMUM_RETRY_ATTEMPTS } from '../async-invocation-form';
import { useReportEditor } from '../configuration-drafts';
import { useReadAgain, type useAsyncInvocation } from '../queries';
import { AsyncInvocationDialog } from './async-invocation-dialog';
import { AsyncInvocationFailure } from './async-invocation-failure';

interface AsyncInvocationSectionProps {
  name: string;
  connection: AreaConnection;
  ready: boolean;
  /** Why the function cannot be changed while not `ready`. */
  unavailableReason?: string | undefined;
  reading: ReturnType<typeof useAsyncInvocation>;
  onEditorChange?: ((open: boolean) => void) | undefined;
  /** Told the section's heading when its editor is dismissed without a save. */
  onEditorDismiss?: ((heading: HTMLElement | null) => void) | undefined;
}

const LOADING = 'Loading asynchronous invocation settings…';

export function AsyncInvocationSection({
  name,
  connection,
  ready,
  unavailableReason,
  reading,
  onEditorChange,
  onEditorDismiss,
}: AsyncInvocationSectionProps) {
  const { settings, loading, failure, refresh } = reading;
  const endpoint = connection.engineOrigin;
  const available =
    ready && connection.result?.kind === 'connected' && !loading && failure === undefined && settings !== undefined;
  const [initial, setInitial] = useState<AsyncInvocationSettings | null>();
  useReportEditor(initial !== undefined, onEditorChange);
  const heading = useRef<HTMLSpanElement>(null);
  const [unavailable, setUnavailable] = useState<Partial<Record<'put' | 'update', true>>>({});
  const editUnavailable = unavailable[settings === null ? 'put' : 'update'] === true;
  const sectionReason = loading
    ? LOADING
    : failure === undefined
      ? undefined
      : failure.kind === 'not-implemented'
        ? 'Not implemented by the emulator'
        : 'Could not load asynchronous invocation settings.';
  const flash = usePageFlash();
  const reread = useReadAgain(endpoint, name, true);

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            settings !== undefined &&
            failure === undefined && (
              <Button
                disabled={!available || editUnavailable}
                disabledReason={editUnavailable ? 'Not implemented by the emulator' : undefined}
                onClick={() => setInitial(settings)}
              >
                {settings === null ? 'Set asynchronous invocation settings' : EDIT_ASYNC_INVOCATION}
              </Button>
            )
          }
        >
          <span ref={heading} tabIndex={-1}>
            Asynchronous invocation
          </span>
        </Header>
      }
    >
      {loading ? (
        <StatusIndicator type="loading">{LOADING}</StatusIndicator>
      ) : failure !== undefined ? (
        <AsyncInvocationFailure failure={failure} endpoint={endpoint} onRetry={() => void refresh()} />
      ) : settings === null ? (
        <Box>No asynchronous invocation settings.</Box>
      ) : settings !== undefined ? (
        <KeyValuePairs
          columns={2}
          items={[
            {
              label: MAXIMUM_RETRY_ATTEMPTS,
              value: <ValueText kind="fixed" value={settings.maximumRetryAttempts?.toString()} none="Not set" />,
            },
            {
              label: MAXIMUM_EVENT_AGE,
              value: <ValueText kind="fixed" value={settings.maximumEventAgeInSeconds?.toString()} none="Not set" />,
            },
          ]}
        />
      ) : null}
      {initial !== undefined && endpoint !== undefined && (
        <AsyncInvocationDialog
          initial={initial}
          name={name}
          endpoint={endpoint}
          available={available}
          unavailableReason={unavailableReason ?? sectionReason}
          result={connection.result}
          onClose={() => {
            setInitial(undefined);
            onEditorDismiss?.(heading.current);
          }}
          onUnavailable={() =>
            setUnavailable((current) => ({ ...current, [initial === null ? 'put' : 'update']: true }))
          }
          onSaved={() => {
            setInitial(undefined);
            flash.show([{ type: 'success', content: 'Asynchronous invocation settings saved.' }]);
            void refresh();
            void reread();
          }}
        />
      )}
    </Container>
  );
}
