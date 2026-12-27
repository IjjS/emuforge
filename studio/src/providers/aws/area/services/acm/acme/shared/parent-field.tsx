import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { Fragment, type ReactNode } from 'react';

import { ChoiceSelect, NOT_IN_LIST } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ValueText } from '../../../../components/value-text';
import { ENDPOINT_OPERATIONS, listAcmeEndpoints } from '../endpoints/api';
import { ACM_KEY } from '../../shared/queries';
import { AcmReadFailure } from '../../shared/read-failure';
import { useGuidedSource } from './guided-source';
import { heldEndpoints, type HeldEndpoint, type ParentEndpoint, type ParentState } from './parent-endpoint';

/** An endpoint as chosen: of one that is not read, or not held, only the ARN is known. */
type EndpointChoice = Pick<HeldEndpoint, 'arn'> & Partial<HeldEndpoint> & { missing?: boolean };

function endpointChoices(engineOrigin: string | undefined): ChoiceSource<EndpointChoice> {
  return {
    key: [...ACM_KEY, ENDPOINT_OPERATIONS.list, 'choices'],
    endpoint: engineOrigin,
    operation: ENDPOINT_OPERATIONS.list,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const { items, ...page } = await listAcmeEndpoints(at, token, signal);
      return { ...page, items: heldEndpoints(items) };
    },
    optionOf: ({ arn, status, url, missing }) => ({
      value: arn,
      label: arn,
      description: missing ? NOT_IN_LIST : [status, url].filter(Boolean).join(' · '),
    }),
  };
}

function chosenEndpoint(state: ParentState): EndpointChoice | undefined {
  switch (state.kind) {
    case 'none':
      return undefined;
    case 'held':
      return state.endpoint;
    default:
      return { arn: state.arn, missing: state.kind === 'missing' };
  }
}

/** The chosen endpoint in full, which the closed select cuts. */
function ChosenEndpoint({ endpoint: { arn, status, url } }: { endpoint: HeldEndpoint }) {
  return (
    <>
      <ValueText kind="address" value={arn} />
      {status && <> · {status}</>}
      {url && (
        <>
          {' '}
          · <ValueText kind="address" value={url} />
        </>
      )}
    </>
  );
}

interface ParentFieldProps {
  parent: ParentEndpoint;
  connection: AreaConnection;
  /** The form's own message, as when nothing is chosen on submit. */
  error?: string | undefined;
}

/** The choice of the held endpoint whose children a list shows or a form makes. */
export function ParentField({ parent, connection, error }: ParentFieldProps) {
  const [source, guidance] = useGuidedSource(endpointChoices(connection.engineOrigin));
  const { state, choose } = parent;
  const missing = state.kind === 'missing' ? `${NOT_IN_LIST}. Choose another ACME endpoint.` : undefined;
  return (
    <FormField
      label="ACME endpoint"
      constraintText={guidance ?? (state.kind === 'held' && <ChosenEndpoint endpoint={state.endpoint} />)}
      errorText={missing ?? error}
      stretch
    >
      <ChoiceSelect
        source={source}
        connection={connection}
        things="ACME endpoints"
        placeholder="Choose an ACME endpoint"
        none="No ACME endpoints to choose from. Create an ACME endpoint first."
        value={chosenEndpoint(state)}
        onChange={(choice) => {
          if (choice !== undefined) choose(choice.arn);
        }}
      />
    </FormField>
  );
}

interface ParentScopeProps {
  parent: ParentEndpoint;
  connection: AreaConnection;
  /** What needs the endpoint. It starts afresh for each one, so nothing of another endpoint stays. */
  children: (endpoint: HeldEndpoint) => ReactNode;
}

/** Shows its children for the held endpoint alone, and otherwise what is missing for them. */
export function ParentScope({ parent: { state, refresh }, connection, children }: ParentScopeProps) {
  switch (state.kind) {
    case 'none':
      return <Box>Choose an endpoint first.</Box>;
    case 'loading':
      return <StatusIndicator type="loading">Loading ACME endpoint…</StatusIndicator>;
    case 'missing':
      return <Box>The local emulator could not find this ACME endpoint.</Box>;
    case 'failed':
      return (
        <AcmReadFailure failure={state.failure} connection={connection} resource="ACME endpoint" onRetry={refresh} />
      );
    case 'held':
      return <Fragment key={state.arn}>{children(state.endpoint)}</Fragment>;
  }
}
