import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';
import { failureOf, noEndpoint } from '../../../components/use-token-listing';
import { useStreamChangeRequest } from '../pages/settings-changes';
import { KINESIS_KEY } from '../queries';
import { mergeShards, RESHARD_OPERATIONS, splitShard, type ReshardAction } from '../reshard-api';
import {
  adjacentTo,
  openShard,
  readMatchingShards,
  RESHARD_LABELS,
  reshardChoices,
  shardIdentity,
  splitBounds,
  validSplitKey,
} from '../shard-choices';
import { STREAM_OPERATIONS, type StreamShard } from '../stream-api';
import { StreamChangeFailure } from './retention-dialog';

interface Props {
  action: ReshardAction;
  connection: AreaConnection;
  name: string;
  unavailableReason?: string | undefined;
  accountLimits: ReactNode;
  onSaved: (message: string) => void;
  onFailure: (failure: RequestFailure) => void;
  onDismiss: () => void;
}

interface NeighborChoice {
  shard: StreamShard;
  parent: StreamShard;
}

export function ReshardDialog({
  action,
  connection,
  name,
  unavailableReason,
  accountLimits,
  onSaved,
  onFailure,
  onDismiss,
}: Props) {
  const endpoint = connection.engineOrigin;
  const title = RESHARD_LABELS[action];
  const split = action === 'split';
  const form = useId();
  const shardRef = useRef<SelectProps.Ref>(null);
  const neighborRef = useRef<SelectProps.Ref>(null);
  const keyRef = useRef<ComponentRef<typeof Input>>(null);
  const [parent, setParent] = useState<StreamShard>();
  const [neighbor, setNeighbor] = useState<NeighborChoice>();
  const [hashKey, setHashKey] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [opened, setOpened] = useState(false);

  const entry = useQuery({
    queryKey: [...KINESIS_KEY, 'reshard-entry', endpoint, name, form],
    queryFn: ({ signal }) =>
      endpoint === undefined ? noEndpoint() : readMatchingShards(endpoint, name, undefined, signal, openShard),
    enabled: endpoint !== undefined && !opened,
    gcTime: 0,
    retry: false,
  });

  // A neighbor selected under a different parent has to occur in the new parent's fresh choices.
  const checking = neighbor !== undefined && parent !== undefined && neighbor.parent !== parent;
  const review = useQuery({
    queryKey: [...KINESIS_KEY, 'reshard-neighbor', endpoint, name, form, ...shardIdentity(parent), neighbor?.shard.id],
    queryFn: async ({ signal }) => {
      if (endpoint === undefined || parent === undefined || neighbor === undefined) return noEndpoint();
      const page = await readMatchingShards(
        endpoint,
        name,
        undefined,
        signal,
        (shard) => shard.id === neighbor.shard.id && adjacentTo(parent, shard),
      );
      return page.items[0] ?? null;
    },
    enabled: checking && endpoint !== undefined,
    gcTime: 0,
    retry: false,
  });
  if (checking && review.data !== undefined) {
    setNeighbor(review.data === null ? undefined : { shard: review.data, parent });
  }

  const bounds = parent === undefined ? undefined : splitBounds(parent);
  const canSplit = bounds !== undefined && bounds.min <= bounds.max;
  const splitRule = canSplit
    ? `Enter a whole number from ${bounds.min} to ${bounds.max} without leading zeros.`
    : undefined;
  const keyValid = canSplit && validSplitKey(hashKey, bounds);
  const adjacent = checking ? undefined : neighbor?.shard;
  const request = useStreamChangeRequest({
    endpoint,
    operation: RESHARD_OPERATIONS[action],
    canSave: unavailableReason === undefined && parent !== undefined && (split ? keyValid : adjacent !== undefined),
    onSaved,
    onFailure,
    onDismiss,
    save: async (at, signal) => {
      if (parent === undefined) return undefined;
      if (split) {
        await splitShard(at, name, parent.id, hashKey, signal);
        return `Split requested for ${parent.id}.`;
      }
      if (adjacent === undefined) return undefined;
      await mergeShards(at, name, parent.id, adjacent.id, signal);
      return `Merge requested for ${parent.id} and ${adjacent.id}.`;
    },
  });

  const { pending, failure, refusal } = request;
  const parentError = attempted && parent === undefined;
  const neighborError = attempted && parent !== undefined && adjacent === undefined && !checking;
  const keyError = attempted && canSplit && !keyValid;
  const keyConstraint = parent === undefined ? 'Choose a shard first.' : splitRule;
  const disabled =
    endpoint === undefined ||
    unavailableReason !== undefined ||
    failure?.kind === 'not-implemented' ||
    (split && parent !== undefined && !canSplit) ||
    checking;

  function handleSubmit() {
    if (disabled || pending) return;
    flushSync(() => setAttempted(true));
    if (parent === undefined) shardRef.current?.focus();
    else if (split && !keyValid) keyRef.current?.focus();
    else if (!split && adjacent === undefined) neighborRef.current?.focus();
    else void request.submit();
  }

  function failureState(error: unknown, onRetry: () => void) {
    const state = readFailureState(failureOf(error, STREAM_OPERATIONS.listShards), connection, 'shards');
    return <ReadFailure state={state} onRetry={onRetry} />;
  }

  return (
    <AreaModal
      visible
      header={title}
      closeAriaLabel="Close dialog"
      onDismiss={request.dismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={request.dismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={disabled} loading={pending} form={form} formAction="submit">
              {title}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <form
        id={form}
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit();
        }}
      >
        <SpaceBetween size="m">
          <Box>
            {split
              ? 'This shard closes and two new shards take its place. The second starts at this key.'
              : 'Both shards close and one new shard covers their combined range.'}
          </Box>
          <FormField label="Shard" errorText={parentError ? 'Choose a shard.' : undefined}>
            <ChoiceSelect
              ariaLabel="Shard"
              source={reshardChoices(endpoint, name, 'open')}
              connection={connection}
              things="shards"
              none="No open shards"
              placeholder="Choose a shard"
              triggerVariant="option"
              value={parent}
              invalid={parentError}
              selectRef={shardRef}
              onOpen={() => setOpened(true)}
              onChange={(choice) => {
                if (!pending) setParent(choice);
              }}
            />
          </FormField>
          {!opened && entry.isFetching && <StatusIndicator type="loading">Loading shards</StatusIndicator>}
          {!opened && entry.data?.items.length === 0 && <StatusIndicator type="info">No open shards</StatusIndicator>}
          {!opened && entry.isError && failureState(entry.error, () => void entry.refetch())}
          {split ? (
            <FormField
              label="New starting hash key"
              constraintText={keyError ? undefined : keyConstraint}
              errorText={keyError ? splitRule : undefined}
            >
              <Input
                ref={keyRef}
                value={hashKey}
                inputMode="numeric"
                disabled={!canSplit}
                readOnly={pending}
                onChange={({ detail }) => setHashKey(detail.value)}
              />
            </FormField>
          ) : (
            <FormField
              label="Adjacent shard"
              constraintText={parent === undefined ? 'Choose a shard first.' : undefined}
              errorText={neighborError ? 'Choose an adjacent shard.' : undefined}
            >
              <ChoiceSelect
                ariaLabel="Adjacent shard"
                source={reshardChoices(endpoint, name, 'adjacent', parent)}
                connection={connection}
                things="shards"
                none="No adjacent open shard"
                placeholder="Choose an adjacent shard"
                lockedBy={parent === undefined ? 'a shard' : undefined}
                held={checking && review.isFetching ? 'Loading shards' : undefined}
                triggerVariant="option"
                value={adjacent}
                invalid={neighborError}
                selectRef={neighborRef}
                onChange={(choice) => {
                  if (!pending && parent !== undefined) {
                    setNeighbor(choice === undefined ? undefined : { shard: choice, parent });
                  }
                }}
              />
            </FormField>
          )}
          {split && parent !== undefined && !canSplit && (
            <StatusIndicator type="info">This range is too small to split.</StatusIndicator>
          )}
          {checking && review.isError && failureState(review.error, () => void review.refetch())}
          {unavailableReason !== undefined && <StatusIndicator type="info">{unavailableReason}</StatusIndicator>}
          {refusal !== undefined && <StreamChangeFailure refusal={refusal} endpoint={endpoint} />}
          {accountLimits}
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}
