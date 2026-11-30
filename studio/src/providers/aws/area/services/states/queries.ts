import type { ExecutionStatus, StateMachineType } from '@aws-sdk/client-sfn';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import type { tagChanges } from '../../components/tags';
import { failureOf, noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import {
  checkDefinition,
  checkMachineName,
  createStateMachine,
  type DefinitionCheck,
  type NewStateMachine,
} from './create-api';
import {
  describeStateMachine,
  listExecutions,
  listMachineTags,
  MACHINE_OPERATIONS,
  saveMachineTags,
  type ExecutionRow,
  type MachineRead,
} from './machine-api';
import {
  describeExecution,
  EXECUTION_OPERATIONS,
  getExecutionHistory,
  redriveExecution,
  stopExecution,
  type ExecutionRead,
  type HistoryRow,
  type StopReason,
} from './execution-api';
import { deleteStateMachine, listStateMachines, OPERATIONS, type StateMachineRow } from './machines-api';
import { checkExecutionName, startExecution, startSyncExecution, type ExpressResult } from './start-api';
import { updateStateMachine, type MachineChanges } from './update-api';

// The TanStack Query hooks of the Step Functions screens (issue 86, design "The service's files"). Every read is a
// request of its own on every mount, "Refresh" and "Retry", under a key that begins with the service's key and the
// engine's address and holds every token; a delete invalidates every read of the service. The listing itself is the
// area's `useTokenListing`, which pages by the API's tokens.

/** The start of every key of the service's reads. */
export const STATES_KEY = ['aws', 'states'] as const;

/** S1: the state machines, a page of `ListStateMachines` at a time on its own tokens, in the emulator's order. */
export function useStateMachineListing(endpoint: string | undefined): TokenListing<StateMachineRow> {
  return useTokenListing<StateMachineRow>({
    key: [...STATES_KEY, 'state-machines'],
    endpoint,
    operation: OPERATIONS.listStateMachines,
    read: listStateMachines,
  });
}

/** The key of the machines a delete has hidden from S1, per engine origin; it is not under `STATES_KEY`, so no read of the service touches it. */
const hiddenKey = (endpoint: string | undefined) => ['aws', 'states-hidden', endpoint] as const;

/** A deleted machine: its ARN and its creation time (`-1` when the answer gave none). */
export interface HiddenMachine {
  arn: string;
  created: number;
}

const NONE_HIDDEN: readonly HiddenMachine[] = [];

const createdOf = (creationDate: Date | undefined): number => creationDate?.getTime() ?? -1;

/** Whether a row is one a delete hid: its ARN and its creation date both match a recorded machine. */
export function isHiddenMachine(hidden: readonly HiddenMachine[], row: StateMachineRow): boolean {
  const created = createdOf(row.creationDate);
  return hidden.some((entry) => entry.arn === row.arn && entry.created === created);
}

/**
 * The machines a delete has hidden, kept in the query client where S1 and S3 both reach them: the emulator may still
 * list a machine in a read sent right after its delete (1.0.828). A machine made again has a new creation date, so it
 * is not hidden. `forget` drops the entries of the ARNs a read holds with another creation date.
 */
export function useHiddenMachines(endpoint: string | undefined): {
  hidden: readonly HiddenMachine[];
  forget: (rows: readonly StateMachineRow[]) => void;
} {
  const client = useQueryClient();
  const key = hiddenKey(endpoint);
  const { data } = useQuery<readonly HiddenMachine[]>({
    queryKey: key,
    queryFn: () => client.getQueryData<readonly HiddenMachine[]>(key) ?? NONE_HIDDEN,
    initialData: NONE_HIDDEN,
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const forget = useCallback(
    (rows: readonly StateMachineRow[]) => {
      client.setQueryData<readonly HiddenMachine[]>(hiddenKey(endpoint), (previous = NONE_HIDDEN) => {
        const kept = previous.filter(
          (entry) => !rows.some((row) => row.arn === entry.arn && createdOf(row.creationDate) !== entry.created),
        );
        return kept.length === previous.length ? previous : kept;
      });
    },
    [client, endpoint],
  );
  return { hidden: data, forget };
}

/**
 * "Delete" of a state machine, from S1 or S3. On success the machine (its ARN and `creationDate`) is hidden from S1,
 * the service's reads already out are cancelled, and the service's reads are invalidated, so the list reads again: a
 * read out before the delete may answer from before it, and an invalidation does not start a read of a query that has
 * no data yet while one is out. A failure rejects with its `RequestError` and changes nothing that is read.
 */
export function useDeleteStateMachine(
  endpoint: string | undefined,
): (arn: string, creationDate: Date | undefined, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (arn: string, creationDate: Date | undefined, signal: AbortSignal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      await deleteStateMachine(endpoint, arn, signal);
      client.setQueryData<readonly HiddenMachine[]>(hiddenKey(endpoint), (previous = NONE_HIDDEN) => [
        ...previous.filter((entry) => entry.arn !== arn || entry.created !== createdOf(creationDate)),
        { arn, created: createdOf(creationDate) },
      ]);
      await client.cancelQueries({ queryKey: STATES_KEY });
      void client.invalidateQueries({ queryKey: STATES_KEY });
    },
    [client, endpoint],
  );
}

/** One read of a page that is not a list: its answer, its failure, whether it is out, and "Refresh". */
export interface StatesRead<T> {
  /** The answer; while a refresh is out, the answer before it. `undefined` until the first answer or on a failure. */
  value: T | undefined;
  failure: RequestFailure | undefined;
  /** Nothing has been answered yet, or the engine's address is not known. */
  loading: boolean;
  /** A read is out, a refresh included. */
  fetching: boolean;
  /** Reads again; an answer of a read out before is never shown after it. */
  refresh: () => void;
}

/**
 * A read under `key`, made again on every mount and "Refresh": each visit is a key of its own, so a late answer of an
 * earlier visit is never shown; while a visit is out the answer before it stays shown. Disabled, nothing is read.
 */
function useStatesRead<T>(
  key: readonly unknown[],
  endpoint: string | undefined,
  enabled: boolean,
  operation: string,
  read: (endpoint: string, signal: AbortSignal) => Promise<T>,
  readAgainAfter?: (value: T) => number | false,
): StatesRead<T> {
  const [visit, setVisit] = useState(0);
  const active = enabled && endpoint !== undefined;
  const query = useQuery({
    queryKey: [...key, endpoint, visit],
    queryFn: ({ signal }) => read(endpoint ?? noEndpoint(), signal),
    enabled: active,
    placeholderData: (previous) => previous,
    refetchInterval: (current) =>
      readAgainAfter === undefined || current.state.data === undefined || current.state.status === 'error'
        ? false
        : readAgainAfter(current.state.data),
    refetchIntervalInBackground: true,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
  });
  const refresh = useCallback(() => {
    setVisit((current) => current + 1);
  }, []);
  return {
    value: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, operation) : undefined,
    loading: enabled && (endpoint === undefined || (query.data === undefined && !query.isError)),
    fetching: active && query.isFetching,
    refresh,
  };
}

/** S3: the state machine `arn`, `DescribeStateMachine`, found or not found. */
export function useStateMachine(endpoint: string | undefined, arn: string, enabled = true): StatesRead<MachineRead> {
  return useStatesRead(
    [...STATES_KEY, 'machine', arn],
    endpoint,
    enabled,
    MACHINE_OPERATIONS.describeStateMachine,
    (at, signal) => describeStateMachine(at, arn, signal),
  );
}

/** The key of a machine's tags; a tag save invalidates it. */
function tagsKey(arn: string): readonly unknown[] {
  return [...STATES_KEY, 'tags', arn];
}

/** S3: the tags of the machine `arn`, `ListTagsForResource`. */
export function useMachineTags(
  endpoint: string | undefined,
  arn: string,
  enabled = true,
): StatesRead<Record<string, string>> {
  return useStatesRead(tagsKey(arn), endpoint, enabled, MACHINE_OPERATIONS.listTagsForResource, (at, signal) =>
    listMachineTags(at, arn, signal),
  );
}

/** S3: the executions of the machine `arn`, a page of `ListExecutions` at a time; the status chosen, none for all. */
export function useExecutionListing(
  endpoint: string | undefined,
  arn: string,
  status: ExecutionStatus | undefined,
  enabled = true,
): TokenListing<ExecutionRow> {
  return useTokenListing<ExecutionRow>({
    key: [...STATES_KEY, 'executions', arn, status ?? null],
    endpoint,
    enabled,
    operation: MACHINE_OPERATIONS.listExecutions,
    read: (at, token, signal) => listExecutions(at, arn, status, token, signal),
  });
}

/**
 * "Save" of a machine's tags: `UntagResource`, then `TagResource`, each only with something to send. On success the
 * machine's tags read again: a read of them already out is cancelled, so it never answers over the new one. A
 * failure rejects with the `RequestError` of the call that failed and reads nothing.
 */
export function useSaveMachineTags(
  endpoint: string | undefined,
): (arn: string, changes: ReturnType<typeof tagChanges>, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (arn, changes, signal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      await saveMachineTags(endpoint, arn, changes, signal);
      await client.cancelQueries({ queryKey: tagsKey(arn) });
      void client.invalidateQueries({ queryKey: tagsKey(arn) });
    },
    [client, endpoint],
  );
}

/** What "Create" ended with: the machine made, by its ARN, or the name held and nothing sent. */
export type CreateResult = { kind: 'created'; arn: string } | { kind: 'held' };

/**
 * S2's "Create": the name check, then `CreateStateMachine` only when the name is free. On a create the service's
 * reads are invalidated, so S1 lists the new machine. A failure of any of the three calls rejects with its
 * `RequestError`, which names its operation, and nothing after it is sent.
 */
export function useCreateStateMachine(
  endpoint: string | undefined,
): (machine: NewStateMachine, signal: AbortSignal) => Promise<CreateResult> {
  const client = useQueryClient();
  return useCallback(
    async (machine, signal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      if ((await checkMachineName(endpoint, machine.name, signal)) === 'held') {
        return { kind: 'held' };
      }
      const arn = await createStateMachine(endpoint, machine, signal);
      void client.invalidateQueries({ queryKey: STATES_KEY });
      return { kind: 'created', arn };
    },
    [client, endpoint],
  );
}

/** "Check definition" of S2 and S4: `ValidateStateMachineDefinition`, read once per press, nothing cached. */
export function useCheckDefinition(
  endpoint: string | undefined,
): (definition: string, type: StateMachineType, signal: AbortSignal) => Promise<DefinitionCheck> {
  return useCallback(
    (definition, type, signal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      return checkDefinition(endpoint, definition, type, signal);
    },
    [endpoint],
  );
}

/**
 * S4's "Save": `UpdateStateMachine` of `arn` with `changes`. On success the service's reads are invalidated, so the
 * machine's page reads what was saved; a refusal rejects with its `RequestError`.
 */
export function useUpdateStateMachine(
  endpoint: string | undefined,
): (arn: string, changes: MachineChanges, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (arn, changes, signal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      await updateStateMachine(endpoint, arn, changes, signal);
      void client.invalidateQueries({ queryKey: STATES_KEY });
    },
    [client, endpoint],
  );
}

/** How long a running execution waits before it and its history are read again. */
export const RUNNING_READ_MS = 2000;

/** Whether an execution read says the execution is running: then it and its history are read again by themselves. */
export function isRunning(read: ExecutionRead | undefined): boolean {
  return read?.kind === 'found' && read.execution.status === 'RUNNING';
}

/**
 * S6: the execution `arn`, `DescribeExecution`, found or not found. While the last answer says `RUNNING` it is read
 * again every 2 seconds; "Refresh" and every change start a read of a key of their own, so an answer of a read that
 * was out before is never shown after it.
 */
export function useExecution(endpoint: string | undefined, arn: string, enabled = true): StatesRead<ExecutionRead> {
  return useStatesRead(
    [...STATES_KEY, 'execution', arn],
    endpoint,
    enabled,
    EXECUTION_OPERATIONS.describeExecution,
    (at, signal) => describeExecution(at, arn, signal),
    (value) => (isRunning(value) ? RUNNING_READ_MS : false),
  );
}

/**
 * S6: the history of the execution `arn`, a page of `GetExecutionHistory` at a time, oldest first. While `running`
 * the shown page is read again in place every 2 seconds.
 */
export function useExecutionHistory(
  endpoint: string | undefined,
  arn: string,
  running: boolean,
  enabled = true,
): TokenListing<HistoryRow> {
  return useTokenListing<HistoryRow>({
    key: [...STATES_KEY, 'history', arn],
    endpoint,
    enabled,
    operation: EXECUTION_OPERATIONS.getExecutionHistory,
    read: (at, token, signal) => getExecutionHistory(at, arn, token, signal),
    readAgainAfter: () => (running ? RUNNING_READ_MS : false),
  });
}

/** S6's "Stop": `StopExecution` of `arn`; a refusal rejects with its `RequestError`. The page reads again after it. */
export function useStopExecution(
  endpoint: string | undefined,
): (arn: string, reason: StopReason, signal: AbortSignal) => Promise<void> {
  return useCallback(
    (arn, reason, signal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      return stopExecution(endpoint, arn, reason, signal);
    },
    [endpoint],
  );
}

/** S6's "Redrive": `RedriveExecution` of `arn`; a refusal rejects with its `RequestError`. */
export function useRedriveExecution(endpoint: string | undefined): (arn: string, signal: AbortSignal) => Promise<void> {
  return useCallback(
    (arn, signal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      return redriveExecution(endpoint, arn, signal);
    },
    [endpoint],
  );
}

/** What S5's "Start" sends: the machine and its type, the name when given and the input as entered. */
export interface StartRequest {
  machineArn: string;
  /** An `EXPRESS` machine starts synchronously; any other starts as a Standard one. */
  type: StateMachineType;
  /** Empty: none is sent, and a Standard machine's name check is skipped. */
  name: string;
  input: string;
}

/** What "Start" ended with: the name held and nothing sent, a Standard execution started, or an Express result. */
export type StartResult =
  { kind: 'held' } | { kind: 'started'; arn: string } | { kind: 'express'; result: ExpressResult };

/**
 * S5's "Start". A Standard machine: the name check when a name is given, then `StartExecution` only when the name is
 * free; on a start the machine's executions read again. An Express machine: `StartSyncExecution` with no name check,
 * answered when the execution has ended; nothing is read again, since the emulator keeps no Express execution. A
 * failure of any call rejects with its `RequestError`, which names its operation, and nothing after it is sent.
 */
export function useStartExecution(
  endpoint: string | undefined,
): (request: StartRequest, signal: AbortSignal) => Promise<StartResult> {
  const client = useQueryClient();
  return useCallback(
    async ({ machineArn, type, name, input }, signal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      const start = { machineArn, input, ...(name === '' ? {} : { name }) };
      if (type === 'EXPRESS') {
        return { kind: 'express', result: await startSyncExecution(endpoint, start, signal) };
      }
      if (name !== '' && (await checkExecutionName(endpoint, machineArn, name, signal)) === 'held') {
        return { kind: 'held' };
      }
      const { arn } = await startExecution(endpoint, start, signal);
      void client.invalidateQueries({ queryKey: [...STATES_KEY, 'executions'] });
      return { kind: 'started', arn };
    },
    [client, endpoint],
  );
}
