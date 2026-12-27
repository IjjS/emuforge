import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useLayoutEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { failureOf } from '../../../../components/use-token-listing';
import { AcmReadFailure } from '../../shared/read-failure';
import { BINDING_OPERATIONS, getAcmeExternalAccountBindingCredentials, type BindingCredentials } from './api';

type Reveal =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'shown'; credentials: BindingCredentials }
  | { kind: 'failed'; failure: RequestFailure };

interface CredentialsProps {
  arn: string;
  connection: AreaConnection;
  /** Why the credentials cannot be asked for. */
  unavailable: string | undefined;
  onUnsupported: () => void;
}

/**
 * The credentials of one binding, read by a press alone and held by this component alone, outside every cache. Hiding
 * them or leaving ends a read still under way, so a late answer shows nothing.
 */
function CredentialsReveal({ arn, connection, unavailable, onUnsupported }: CredentialsProps) {
  const request = useRef<AbortController>(undefined);
  const [reveal, setReveal] = useState<Reveal>({ kind: 'hidden' });
  useLayoutEffect(() => () => request.current?.abort(), []);

  function handleHide() {
    request.current?.abort();
    request.current = undefined;
    setReveal({ kind: 'hidden' });
  }

  async function handleShow() {
    const endpoint = connection.engineOrigin;
    if (endpoint === undefined || request.current !== undefined) return;
    const controller = new AbortController();
    request.current = controller;
    setReveal({ kind: 'loading' });
    try {
      const credentials = await getAcmeExternalAccountBindingCredentials(endpoint, arn, controller.signal);
      if (!controller.signal.aborted) setReveal({ kind: 'shown', credentials });
    } catch (error) {
      if (controller.signal.aborted) return;
      const failure = failureOf(error, BINDING_OPERATIONS.credentials);
      if (failure.kind === 'not-implemented') onUnsupported();
      setReveal({ kind: 'failed', failure });
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  }

  const open = reveal.kind === 'loading' || reveal.kind === 'shown';
  return (
    <SpaceBetween size="m">
      <Button
        disabled={connection.engineOrigin === undefined || unavailable !== undefined}
        disabledReason={unavailable}
        onClick={open ? handleHide : () => void handleShow()}
      >
        {open ? 'Hide credentials' : 'Show binding credentials'}
      </Button>
      {reveal.kind === 'loading' && <StatusIndicator type="loading">Loading binding credentials…</StatusIndicator>}
      {reveal.kind === 'shown' && (
        <KeyValuePairs
          columns={2}
          minColumnWidth={200}
          items={[
            {
              label: 'Key ID',
              value: <CopyValue label="key ID" kind="name" value={reveal.credentials.keyId} none="-" />,
            },
            {
              label: 'MAC key',
              value: <CopyValue label="MAC key" kind="name" value={reveal.credentials.macKey} none="-" />,
            },
          ]}
        />
      )}
      {reveal.kind === 'failed' && (
        <AcmReadFailure
          failure={reveal.failure}
          connection={connection}
          resource="binding credentials"
          onRetry={() => void handleShow()}
        />
      )}
    </SpaceBetween>
  );
}

interface CredentialsSectionProps extends CredentialsProps {
  revoked: boolean;
}

/** The credentials of a binding, on request. One found revoked shows none, and nothing is left of an earlier answer. */
export function CredentialsSection({ revoked, unavailable, ...props }: CredentialsSectionProps) {
  return (
    <Container
      header={
        <Header variant="h2" description="The key ID and the MAC key are read only when you show them.">
          Binding credentials
        </Header>
      }
    >
      <CredentialsReveal
        key={revoked ? 'revoked' : 'held'}
        {...props}
        unavailable={revoked ? 'This external account binding is revoked.' : unavailable}
      />
    </Container>
  );
}
