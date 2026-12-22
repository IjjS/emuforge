import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { AccountLimitsRead } from '../limits-queries';

const LABELS = [
  { key: 'shards', label: 'Open shards in the account' },
  { key: 'onDemandStreams', label: 'On-demand streams in the account' },
  { key: 'channels', label: 'Channels in the account' },
] as const;

function LimitsBody({ connection, limits }: { connection: AreaConnection; limits: AccountLimitsRead }) {
  const { failure, loading, value } = limits;
  const follow = useFollow();
  if (loading) return <StatusIndicator type="loading">Loading account limits</StatusIndicator>;
  if (failure !== undefined) {
    const state = readFailureState(failure, connection, 'account limits');
    return (
      <SpaceBetween size="xs">
        <div role="status">
          <StatusIndicator type={state.type}>
            {failure.kind === 'other' && !state.recovery ? `${failure.operation} failed` : state.first}
          </StatusIndicator>
          {state.detail !== undefined && <div>{state.detail}</div>}
        </div>
        {state.recovery && (
          <Link href="/" onFollow={follow}>
            Connection status
          </Link>
        )}
      </SpaceBetween>
    );
  }
  if (
    value === undefined ||
    Object.values(value).every(({ used, limit }) => used === undefined && limit === undefined)
  ) {
    return <StatusIndicator type="info">No account limits returned</StatusIndicator>;
  }

  return (
    <KeyValuePairs
      columns={3}
      items={LABELS.map(({ key, label }) => {
        const { used, limit } = value[key];
        return {
          label,
          value: <ValueText kind="fixed" value={`${used ?? 'Not reported'} of ${limit ?? 'Not reported'}`} />,
        };
      })}
    />
  );
}

export function AccountLimits({
  connection,
  limits,
  inDialog = false,
}: {
  connection: AreaConnection;
  limits: AccountLimitsRead;
  inDialog?: boolean;
}) {
  const unsupported = limits.failure?.kind === 'not-implemented';
  const header = (
    <Header
      variant={inDialog ? 'h3' : 'h2'}
      actions={
        <Button iconName="refresh" formAction="none" disabled={unsupported} onClick={limits.refresh}>
          {limits.failure === undefined || unsupported ? 'Refresh account limits' : 'Retry'}
        </Button>
      }
    >
      Account limits
    </Header>
  );
  const body = <LimitsBody connection={connection} limits={limits} />;
  return inDialog ? (
    <SpaceBetween size="s">
      {header}
      {body}
    </SpaceBetween>
  ) : (
    <Container header={header}>{body}</Container>
  );
}
