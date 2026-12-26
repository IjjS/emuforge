import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import { useReportEditor } from '../configuration-drafts';
import { useReadAgain, type useFunctionConcurrency } from '../queries';
import {
  ConcurrencyDialog,
  EDIT_RESERVATION,
  REMOVE_RESERVATION,
  SET_RESERVATION,
  ZERO_RESERVATION_WARNING,
  type ConcurrencyAction,
} from './concurrency-dialog';
import { CONCURRENCY_UNAVAILABLE, ConcurrencyFailure } from './concurrency-failure';

interface FunctionConcurrencyProps {
  name: string;
  connection: AreaConnection;
  ready: boolean;
  /** Why the function cannot be changed while not `ready`. */
  unavailableReason?: string | undefined;
  reading: ReturnType<typeof useFunctionConcurrency>;
  onEditorChange?: ((open: boolean) => void) | undefined;
  /** Told the section's heading when its editor is dismissed without a save. */
  onEditorDismiss?: ((heading: HTMLElement | null) => void) | undefined;
}

const LOADING = 'Loading reserved concurrency…';

export function FunctionConcurrency({
  name,
  connection,
  ready,
  unavailableReason,
  reading,
  onEditorChange,
  onEditorDismiss,
}: FunctionConcurrencyProps) {
  const { reservation, loading, failure, refresh } = reading;
  const endpoint = connection.engineOrigin;
  const available =
    ready && connection.result?.kind === 'connected' && !loading && failure === undefined && reservation !== undefined;
  const [action, setAction] = useState<ConcurrencyAction>();
  useReportEditor(action !== undefined, onEditorChange);
  const heading = useRef<HTMLSpanElement>(null);
  const [unavailable, setUnavailable] = useState<Partial<Record<ConcurrencyAction['kind'], true>>>({});
  const sectionReason = loading
    ? LOADING
    : failure === undefined
      ? undefined
      : failure.kind === 'not-implemented'
        ? CONCURRENCY_UNAVAILABLE
        : 'Could not load reserved concurrency.';
  const flash = usePageFlash();
  const reread = useReadAgain(endpoint, name, true);

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            reservation !== undefined && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={!available || unavailable.edit === true}
                  disabledReason={unavailable.edit ? CONCURRENCY_UNAVAILABLE : undefined}
                  onClick={() => setAction({ kind: 'edit', initial: reservation })}
                >
                  {reservation === null ? SET_RESERVATION : EDIT_RESERVATION}
                </Button>
                {reservation !== null && (
                  <Button
                    disabled={!available || unavailable.remove === true}
                    disabledReason={unavailable.remove ? CONCURRENCY_UNAVAILABLE : undefined}
                    onClick={() => setAction({ kind: 'remove' })}
                  >
                    {REMOVE_RESERVATION}
                  </Button>
                )}
              </SpaceBetween>
            )
          }
        >
          <span ref={heading} tabIndex={-1}>
            Reserved concurrency
          </span>
        </Header>
      }
    >
      {loading ? (
        <StatusIndicator type="loading">{LOADING}</StatusIndicator>
      ) : failure !== undefined ? (
        <ConcurrencyFailure failure={failure} endpoint={endpoint} onRetry={() => void refresh()} />
      ) : (
        <SpaceBetween size="s">
          <KeyValuePairs
            columns={1}
            items={[
              {
                label: 'Reserved concurrent executions',
                value:
                  reservation === null ? 'Not reserved' : <ValueText kind="fixed" value={reservation?.toString()} />,
              },
            ]}
          />
          {reservation === 0 && <Alert type="warning">{ZERO_RESERVATION_WARNING}</Alert>}
        </SpaceBetween>
      )}
      {action !== undefined && endpoint !== undefined && (
        <ConcurrencyDialog
          action={action}
          name={name}
          endpoint={endpoint}
          available={available}
          unavailableReason={unavailableReason ?? sectionReason}
          result={connection.result}
          onClose={() => {
            setAction(undefined);
            onEditorDismiss?.(heading.current);
          }}
          onUnavailable={(kind) => setUnavailable((current) => ({ ...current, [kind]: true }))}
          onSaved={(message) => {
            setAction(undefined);
            flash.show([{ type: 'success', content: message }]);
            void refresh();
            void reread();
          }}
        />
      )}
    </Container>
  );
}
