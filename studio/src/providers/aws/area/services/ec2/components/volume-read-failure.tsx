import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import type { ReadFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';

function ConnectionStatusLink() {
  const follow = useFollow();
  return (
    <Link href="/" onFollow={follow}>
      Connection status
    </Link>
  );
}

/** A known outage in the place of the data. Nothing can be read until the connection is back, so it has no Retry. */
export function VolumeOutage({ state }: { state: ReadFailureState }) {
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p" color="inherit">
          {state.detail}
        </Box>
        <ConnectionStatusLink />
      </SpaceBetween>
    </Box>
  );
}

/** Why no volume can be created during a known outage, and what becomes of the form, above it. */
export function VolumeCreateOutage({ state, reason }: { state: ReadFailureState; reason: string }) {
  return (
    <Alert type="warning" header={reason}>
      <SpaceBetween size="xs">
        <SpaceBetween direction="horizontal" size="s">
          <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
          <ConnectionStatusLink />
        </SpaceBetween>
        <Box variant="p" color="inherit">
          This page reconnects automatically. While you stay here, the form keeps what you typed. It checks your
          Availability Zone, snapshot and KMS key again and clears any choice that is no longer available. Leaving this
          page discards the form.
        </Box>
      </SpaceBetween>
    </Alert>
  );
}

/** The choices a fresh read cleared, each with what follows from it, beside the actions of a long form. */
export function VolumeClearedChoices({ lines }: { lines: string[] }) {
  return (
    <Alert type="warning" header="Check the cleared choices before you create the volume">
      <SpaceBetween size="xxs">
        {lines.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </SpaceBetween>
    </Alert>
  );
}

/** Why a field has no choices, as its constraint text. */
export function VolumeFieldReason({ state }: { state: ReadFailureState }) {
  return (
    <>
      <StatusIndicator type={state.type}>{state.first}</StatusIndicator> {state.detail}
    </>
  );
}

/** A failed read of a field's choices that can be repeated, under the field. */
export function VolumeFieldFailure({
  state,
  thing,
  onRetry,
}: {
  state: ReadFailureState;
  thing: string;
  onRetry: () => void;
}) {
  const summary = `The ${thing} could not be read`;
  return (
    <Box>
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        {state.firstText !== summary && <Box variant="small">{summary}.</Box>}
        {state.detail !== undefined && <Box variant="small">{state.detail}</Box>}
        <Button variant="inline-link" formAction="none" onClick={onRetry}>
          Retry
        </Button>
      </SpaceBetween>
    </Box>
  );
}

/** What a field says once a fresh read no longer holds what was chosen in it before the connection was lost. */
// eslint-disable-next-line react-refresh/only-export-components -- the words of a field stand with its other states
export function previousChoiceMissing(thing: string): string {
  return `The previous ${thing} is no longer available.`;
}

/** Says that a choice made before the connection was lost is being looked for. */
export function PreviousChoiceCheck({ thing, checking }: { thing: string; checking: boolean }) {
  if (!checking) return null;
  return (
    <div role="status">
      <StatusIndicator type="loading">Checking the previous {thing}</StatusIndicator>
    </div>
  );
}
