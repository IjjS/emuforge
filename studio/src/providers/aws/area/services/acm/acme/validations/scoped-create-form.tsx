import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { failureOf } from '../../../../components/use-token-listing';
import { ObtainForm } from '../../certificates/obtain/obtain-form';
import { useCertificateWrite } from '../../certificates/obtain/use-certificate-write';
import { useParentEndpoint, type ParentState } from '../shared/parent-endpoint';
import { ParentField, ParentScope } from '../shared/parent-field';
import { scopedPath, useScopedHandOver, type ScopedKind } from './scoped-results';

interface FormTexts {
  submitText: string;
  pendingText: string;
  /** The heading of a refusal, as in "Could not create domain validation." */
  failedTitle: string;
}

interface ScopedCreateFormProps<T> extends FormTexts {
  kind: ScopedKind;
  operation: string;
  connection: AreaConnection;
  /** The fields differ from those the form opened with. */
  dirty: boolean;
  /** What to create, or `undefined` after marking the fields that need attention. */
  onSubmit: () => T | undefined;
  /** Create it for the chosen endpoint and return its ARN. */
  create: (endpoint: string, endpointArn: string, created: T, token: string, signal: AbortSignal) => Promise<string>;
  children: (pending: boolean) => ReactNode;
}

const NOT_HELD: Record<Exclude<ParentState['kind'], 'held'>, string | undefined> = {
  none: 'Choose an ACME endpoint.',
  loading: 'Wait for the ACME endpoint to load, then submit again.',
  failed: 'Load the ACME endpoint again, or choose another one.',
  // The field says itself that the emulator does not hold it.
  missing: undefined,
};

interface EndpointFormProps extends FormTexts {
  kind: ScopedKind;
  operation: string;
  endpointArn: string;
  connection: AreaConnection;
  dirty: boolean;
  unsupported: boolean;
  onUnsupported: () => void;
  onSubmit: () => ((endpoint: string, signal: AbortSignal) => Promise<string>) | undefined;
  children: (pending: boolean) => ReactNode;
}

/** The form for one endpoint. Its write ends with it, so an answer after the endpoint changed does nothing. */
function EndpointForm({
  kind,
  operation,
  endpointArn,
  connection,
  dirty,
  unsupported,
  onUnsupported,
  onSubmit,
  children,
  failedTitle,
  ...texts
}: EndpointFormProps) {
  const handOver = useScopedHandOver(kind);
  const { pending, run } = useCertificateWrite({ operation, failedTitle, connection });

  function handleSubmit() {
    const send = onSubmit();
    if (send === undefined) return false;
    void run(
      async (endpoint, signal) => {
        try {
          return await send(endpoint, signal);
        } catch (error) {
          if (failureOf(error, operation).kind === 'not-implemented') onUnsupported();
          throw error;
        }
      },
      (arn) => handOver({ endpointArn, operation, arn }),
    );
    return true;
  }

  return (
    <ObtainForm
      {...texts}
      dirty={dirty}
      returnTo={scopedPath(kind.listPath, endpointArn)}
      pending={pending}
      unsupported={unsupported ? operation : undefined}
      onSubmit={handleSubmit}
    >
      {children(pending)}
    </ObtainForm>
  );
}

/**
 * The create form of a child of an ACME endpoint: the choice of the endpoint, then the caller's fields, whose values
 * the caller keeps, so they stay when another endpoint is chosen.
 */
export function ScopedCreateForm<T>({
  connection,
  dirty,
  onSubmit,
  create,
  children,
  ...form
}: ScopedCreateFormProps<T>) {
  const parent = useParentEndpoint(connection.engineOrigin);
  const { state } = parent;
  const endpointArn = state.kind === 'none' ? '' : state.arn;
  const [openedFor] = useState(endpointArn);
  const [tried, setTried] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [refusals, setRefusals] = useState(0);
  const picker = useRef<HTMLDivElement>(null);
  const submission = useRef<{ content: string; token: string }>(undefined);

  // The endpoint stands before the form, so it takes focus from the first field the form found wrong.
  useEffect(() => {
    if (refusals > 0) picker.current?.querySelector('button')?.focus();
  }, [refusals]);

  function handleSubmit() {
    setTried(true);
    const created = onSubmit();
    if (state.kind !== 'held') setRefusals((current) => current + 1);
    if (created === undefined || state.kind !== 'held') return undefined;
    const content = JSON.stringify([endpointArn, created]);
    if (submission.current?.content !== content) {
      submission.current = { content, token: crypto.randomUUID().replaceAll('-', '') };
    }
    const { token } = submission.current;
    return (endpoint: string, signal: AbortSignal) => create(endpoint, endpointArn, created, token, signal);
  }

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">ACME endpoint</Header>}>
        <SpaceBetween size="s">
          <div ref={picker}>
            <ParentField
              parent={parent}
              connection={connection}
              error={tried && state.kind !== 'held' ? NOT_HELD[state.kind] : undefined}
            />
          </div>
          {(state.kind === 'loading' || state.kind === 'failed') && (
            <ParentScope parent={parent} connection={connection}>
              {() => null}
            </ParentScope>
          )}
        </SpaceBetween>
      </Container>
      <EndpointForm
        key={endpointArn}
        {...form}
        endpointArn={endpointArn}
        connection={connection}
        dirty={dirty || endpointArn !== openedFor}
        unsupported={unsupported}
        onUnsupported={() => setUnsupported(true)}
        onSubmit={handleSubmit}
      >
        {children}
      </EndpointForm>
    </SpaceBetween>
  );
}
