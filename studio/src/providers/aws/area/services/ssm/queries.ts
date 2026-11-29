import type { GetResourcePoliciesResponseEntry, ParameterMetadata, Tag } from '@aws-sdk/client-ssm';
import { skipToken, useQuery, useQueryClient, type QueryClient, type QueryFilters } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { bindAwsMutationAuthorization, type RequestFailure } from '../../../../../lib/aws/request';
import { targetOf } from '../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../components/emulator-line';
import { usePageFlash } from '../../components/page-flash';
import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { DESCRIBE_PARAMETERS, describeParameters, findParameter } from './api';
import {
  addParameterTag,
  deleteResourcePolicy,
  GET_RESOURCE_POLICIES,
  LIST_TAGS,
  listParameterTags,
  listResourcePolicies,
  putResourcePolicy,
  removeParameterTag,
  type PolicyRevision,
} from './resource-api';
import { getParameterValue } from './form-api';
import { GET_PARAMETER_HISTORY, getParameterHistory } from './version-api';

const SERVICE_KEY = ['aws', 'ssm'] as const;
const PAGE_SIZE = 50;

function targetKey(connection: AreaConnection) {
  const target = connection.result === undefined ? undefined : targetOf(connection.result);
  return [...SERVICE_KEY, connection.engineOrigin, target] as const;
}

function readFailure({ result }: AreaConnection): RequestFailure | undefined {
  switch (result?.kind) {
    case 'engine-unreachable':
      return { kind: 'engine-did-not-answer', operation: DESCRIBE_PARAMETERS };
    case 'emulator-unreachable':
      return { kind: 'emulator-did-not-answer', operation: DESCRIBE_PARAMETERS, message: result.message };
    case 'engine-error':
      return { kind: 'other', operation: DESCRIBE_PARAMETERS, code: result.code ?? `HTTP ${String(result.status)}` };
  }
}

function useReadScope(connection: AreaConnection) {
  const failure = readFailure(connection);
  const disconnected = failure !== undefined;
  const checkedAt = connection.result?.checkedAt;
  const key = JSON.stringify(targetKey(connection));
  const [state, setState] = useState({ key, disconnected, generation: 0, retryAt: undefined as number | undefined });
  if (
    state.key !== key ||
    state.disconnected !== disconnected ||
    (state.retryAt !== undefined && state.retryAt !== checkedAt)
  ) {
    setState({ key, disconnected, generation: state.generation + 1, retryAt: undefined });
  }
  return {
    generation: state.generation,
    failure: state.retryAt === undefined ? failure : undefined,
    disconnected,
    retry: () =>
      setState({ ...state, generation: state.generation + 1, retryAt: disconnected ? checkedAt : undefined }),
  };
}

/** A 501 applies to the operation for this engine and target, including its other entry points. */
export function useUnsupportedOperation(connection: AreaConnection, operation: string) {
  const client = useQueryClient();
  const [, , endpoint, target] = targetKey(connection);
  const { data } = useQuery<RequestFailure>({
    queryKey: [...SERVICE_KEY, endpoint, target, 'unsupported', operation],
    queryFn: skipToken,
    staleTime: Infinity,
  });
  const markUnsupported = useCallback(
    (failure: RequestFailure) =>
      client.setQueryData([...SERVICE_KEY, endpoint, target, 'unsupported', operation], failure),
    [client, endpoint, target, operation],
  );
  return { failure: data, markUnsupported };
}

export function useParameterListing(connection: AreaConnection) {
  const scope = useReadScope(connection);
  const [readReset, setReadReset] = useState(0);
  const unsupported = useUnsupportedOperation(connection, DESCRIBE_PARAMETERS);
  const key = [...targetKey(connection), 'list'];
  const { data: revision = 0 } = useQuery<number>({ queryKey: [...key, 'revision'], queryFn: skipToken });
  const listing = useTokenListing<ParameterMetadata>({
    key: [...key, 'page', PAGE_SIZE, scope.generation, readReset, revision],
    endpoint: connection.engineOrigin,
    enabled: scope.failure === undefined && unsupported.failure === undefined,
    operation: DESCRIBE_PARAMETERS,
    read: async (endpoint, token, signal) => {
      const { Parameters, NextToken } = await describeParameters(
        endpoint,
        { MaxResults: PAGE_SIZE, NextToken: token },
        signal,
      );
      signal.throwIfAborted();
      return { items: Parameters ?? [], ...(NextToken ? { next: NextToken } : {}) };
    },
  });
  const failure = unsupported.failure ?? scope.failure ?? listing.failure;
  return {
    ...listing,
    failure,
    rememberFailure: unsupported.markUnsupported,
    disconnected: scope.disconnected,
    generation: scope.generation,
    selectionKey: JSON.stringify([scope.generation, readReset, revision, listing.currentPage]),
    refresh: () => {
      if (failure?.kind === 'not-implemented') return;
      if (scope.disconnected) scope.retry();
      else setReadReset((reset) => reset + 1);
    },
  };
}

/**
 * The value an edit replaces, read when the form opens, for a parameter that is not a SecureString (the value of a
 * SecureString is never read unasked). Read again on each opening; nothing of it is kept after the form is left.
 */
export function useParameterValue(connection: AreaConnection, name: string, enabled: boolean) {
  const endpoint = connection.engineOrigin;
  const query = useQuery({
    queryKey: [...targetKey(connection), 'value', name],
    queryFn: ({ signal }) => getParameterValue(endpoint ?? noEndpoint(), name, signal),
    enabled: enabled && endpoint !== undefined && name !== '' && connection.result?.kind === 'connected',
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  return {
    value: query.data,
    loading: query.isPending && query.fetchStatus !== 'idle',
    failure: query.isError ? failureOf(query.error, 'GetParameter') : undefined,
  };
}

export function useParameterMetadata(connection: AreaConnection, name: string) {
  const scope = useReadScope(connection);
  const endpoint = connection.engineOrigin;
  const emulatorEndpoint = connection.result?.kind === 'connected' ? connection.result.emulator.endpoint : undefined;
  const unsupported = useUnsupportedOperation(connection, DESCRIBE_PARAMETERS);
  const query = useQuery({
    queryKey: [...targetKey(connection), 'metadata', name, scope.generation, emulatorEndpoint],
    queryFn: ({ signal }) => findParameter(endpoint ?? noEndpoint(), name, signal),
    enabled: endpoint !== undefined && name !== '' && scope.failure === undefined && unsupported.failure === undefined,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const failure =
    unsupported.failure ?? scope.failure ?? (query.isError ? failureOf(query.error, DESCRIBE_PARAMETERS) : undefined);
  return {
    metadata: failure === undefined ? query.data : undefined,
    retainedMetadata:
      connection.result?.kind === 'connected' && failure?.kind === 'not-implemented' ? query.data : undefined,
    metadataUpdatedAt: query.dataUpdatedAt,
    failure,
    rememberFailure: unsupported.markUnsupported,
    disconnected: scope.disconnected,
    loading: failure === undefined && name !== '' && (query.isPending || query.isFetching),
    refresh: () => {
      if (failure?.kind === 'not-implemented') return;
      if (scope.failure !== undefined) scope.retry();
      else void query.refetch();
    },
  };
}

/** Discard every list token and reconcile any open metadata affected by a write. */
export function useRefreshParameterReads(connection: AreaConnection) {
  const client = useQueryClient();
  const key = targetKey(connection);
  return (names: readonly string[]) => {
    const list: QueryFilters = { queryKey: [...key, 'list', 'page'] };
    void client.cancelQueries(list);
    void client.invalidateQueries({ ...list, refetchType: 'none' });
    client.setQueryData<number>([...key, 'list', 'revision'], (revision = 0) => revision + 1);

    if (client.getQueryData([...key, 'unsupported', DESCRIBE_PARAMETERS]) !== undefined) return;
    for (const name of names) {
      const metadata = { queryKey: [...key, 'metadata', name] };
      void client.cancelQueries(metadata);
      void client.invalidateQueries(metadata);
    }
  };
}

/** Save refreshes the resource reads and any cached version history for the edited name. */
export function useRefreshParameterSave(connection: AreaConnection) {
  const client = useQueryClient();
  const refresh = useRefreshParameterReads(connection);
  return (name: string, editing: boolean) => {
    if (editing) {
      const history = { queryKey: [...targetKey(connection), 'history', name] };
      void client.cancelQueries(history);
      void client.invalidateQueries(history);
    }
    refresh([name]);
  };
}

export function useParameterHistory(connection: AreaConnection, name: string, enabled: boolean) {
  return useTokenListing({
    key: [...targetKey(connection), 'history', name],
    endpoint: connection.engineOrigin,
    enabled,
    operation: GET_PARAMETER_HISTORY,
    read: async (endpoint, token, signal) => {
      const page = await getParameterHistory(endpoint, name, token, signal);
      signal.throwIfAborted();
      return page;
    },
  });
}

export function useRefreshParameterLabels(connection: AreaConnection) {
  const client = useQueryClient();
  const refresh = useRefreshParameterReads(connection);
  return (name: string) => {
    const key = targetKey(connection);
    const history = { queryKey: [...key, 'history', name] };
    void client.cancelQueries(history);
    const blockedRead = client.getQueryData([...key, 'unsupported', GET_PARAMETER_HISTORY]);
    void client.invalidateQueries({ ...history, refetchType: blockedRead === undefined ? 'active' : 'none' });
    refresh([name]);
  };
}

const tagKey = (name: string) => ['tags', name] as const;
const policyKey = (arn: string) => ['resource-policies', arn] as const;
type ResourceKey = ReturnType<typeof tagKey> | ReturnType<typeof policyKey>;
const resourceReadOperation = { tags: LIST_TAGS, 'resource-policies': GET_RESOURCE_POLICIES } as const;

type ResourceRows<T> = { items: T | undefined; acknowledgedItems?: T };

function reconcileResourceRows<T>(
  client: QueryClient,
  queryKey: readonly unknown[],
  reconcile: (items: T | undefined) => T | undefined,
  showWhileRefreshing = false,
) {
  client.setQueryData<ResourceRows<T>>(queryKey, (current) => {
    const acknowledgedItems = reconcile(current?.acknowledgedItems ?? current?.items);
    if (acknowledgedItems === undefined) return current;
    return {
      items: showWhileRefreshing ? reconcile(current?.items) : current?.items,
      acknowledgedItems,
    };
  });
}

export function useEvictDeletedParameterResources(connection: AreaConnection) {
  const client = useQueryClient();
  const key = targetKey(connection);
  return (names: readonly string[]) => {
    if (names.length === 0) return;
    for (const name of names) {
      client.removeQueries({ queryKey: [...key, ...tagKey(name)], exact: true });
    }
    const resources = new Set(names.map((name) => `parameter/${name.replace(/^\//, '')}`));
    client.removeQueries({
      queryKey: [...key, 'resource-policies'],
      predicate: ({ queryKey }) => {
        const arn = queryKey[key.length + 1];
        return typeof arn === 'string' && resources.has(arn.split(':', 6)[5] ?? '');
      },
    });
  };
}

function useResourceRead<T>(
  connection: AreaConnection,
  key: ResourceKey,
  read: (endpoint: string, id: string, signal: AbortSignal) => Promise<T>,
) {
  const endpoint = connection.engineOrigin;
  const operation = resourceReadOperation[key[0]];
  const unsupported = useUnsupportedOperation(connection, operation);
  const query = useQuery<ResourceRows<T>>({
    queryKey: [...targetKey(connection), ...key],
    queryFn:
      endpoint === undefined ? skipToken : async ({ signal }) => ({ items: await read(endpoint, key[1], signal) }),
    enabled: endpoint !== undefined && unsupported.failure === undefined,
    retry: false,
    // A refused read cannot restore confirmed rows after the observer unmounts.
    ...(unsupported.failure ? { gcTime: Infinity } : {}),
    refetchOnMount: 'always',
  });
  const failure =
    unsupported.failure ?? (query.isError && query.isFetchedAfterMount ? failureOf(query.error, operation) : undefined);
  const { markUnsupported } = unsupported;
  useEffect(() => {
    if (failure?.kind === 'not-implemented') markUnsupported(failure);
  }, [failure, markUnsupported]);
  return {
    // A successful read replaces the entire snapshot. A refusal leaves acknowledged writes available.
    items:
      failure?.kind === 'not-implemented'
        ? (query.data?.acknowledgedItems ?? query.data?.items)
        : failure === undefined && query.isFetchedAfterMount
          ? query.data?.items
          : undefined,
    failure,
    loading: endpoint !== undefined && !failure && (query.isPending || query.isFetching),
    retry: () => {
      if (failure?.kind !== 'not-implemented') void query.refetch();
    },
  };
}

export function useParameterTags(connection: AreaConnection, name: string) {
  return useResourceRead(connection, tagKey(name), listParameterTags);
}

export function useParameterResourcePolicies(connection: AreaConnection, arn: string) {
  return useResourceRead(connection, policyKey(arn), listResourcePolicies);
}

export function useParameterTagWrite(connection: AreaConnection, name: string, operation: string) {
  const client = useQueryClient();
  const key = tagKey(name);
  const queryKey = [...targetKey(connection), ...key];
  const { run, ...write } = useParameterResourceWrite(connection, name, key, operation);
  return {
    ...write,
    save: (tag: Tag, message: string, onClose: () => void) =>
      run(
        (endpoint, signal) => addParameterTag(endpoint, name, tag, signal),
        message,
        onClose,
        () => {
          reconcileResourceRows<Tag[]>(client, queryKey, (tags = []) =>
            tags.some(({ Key }) => Key === tag.Key)
              ? tags.map((existing) => (existing.Key === tag.Key ? tag : existing))
              : [...tags, tag],
          );
        },
      ),
    remove: (keyToRemove: string, message: string, onClose: () => void) =>
      run(
        (endpoint, signal) => removeParameterTag(endpoint, name, keyToRemove, signal),
        message,
        onClose,
        () => {
          reconcileResourceRows<Tag[]>(client, queryKey, (tags) => tags?.filter(({ Key }) => Key !== keyToRemove));
        },
      ),
  };
}

export function useParameterPolicyWrite(connection: AreaConnection, name: string, arn: string, operation: string) {
  const client = useQueryClient();
  const key = policyKey(arn);
  const queryKey = [...targetKey(connection), ...key];
  const { run, ...write } = useParameterResourceWrite(connection, name, key, operation);
  return {
    ...write,
    create: (document: string, onClose: () => void) =>
      run(
        (endpoint, signal) => putResourcePolicy(endpoint, arn, document, undefined, signal),
        `Resource policy created for ${name}.`,
        onClose,
        ({ PolicyId, PolicyHash }) => {
          if (!PolicyId || !PolicyHash) return;
          reconcileResourceRows<GetResourcePoliciesResponseEntry[]>(client, queryKey, (policies = []) => [
            ...policies.filter((policy) => policy.PolicyId !== PolicyId),
            { PolicyId, PolicyHash, Policy: document },
          ]);
        },
      ),
    edit: (document: string, revision: PolicyRevision, onClose: () => void) =>
      run(
        (endpoint, signal) => putResourcePolicy(endpoint, arn, document, revision, signal),
        `Resource policy updated for ${name}.`,
        onClose,
        ({ PolicyId, PolicyHash }) => {
          if (!PolicyId || !PolicyHash) return;
          reconcileResourceRows<GetResourcePoliciesResponseEntry[]>(
            client,
            queryKey,
            (policies) =>
              policies?.map((policy) =>
                policy.PolicyId === revision.PolicyId && policy.PolicyHash === revision.PolicyHash
                  ? { PolicyId, PolicyHash, Policy: document }
                  : policy,
              ),
            true,
          );
        },
      ),
    remove: (revision: PolicyRevision, onClose: () => void) =>
      run(
        (endpoint, signal) => deleteResourcePolicy(endpoint, arn, revision, signal),
        `Resource policy ${revision.PolicyId} deleted from ${name}.`,
        onClose,
        () => {
          reconcileResourceRows<GetResourcePoliciesResponseEntry[]>(
            client,
            queryKey,
            (policies) =>
              policies?.filter(
                (policy) => policy.PolicyId !== revision.PolicyId || policy.PolicyHash !== revision.PolicyHash,
              ),
            true,
          );
        },
      ),
  };
}

function useParameterResourceWrite(connection: AreaConnection, name: string, key: ResourceKey, operation: string) {
  const endpoint = connection.engineOrigin;
  const unsupported = useUnsupportedOperation(connection, operation);
  const client = useQueryClient();
  const flash = usePageFlash();
  const refresh = useRefreshParameterReads(connection);
  const request = useRef<AbortController | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = undefined;
    },
    [],
  );

  const disabled = endpoint === undefined || pending || unsupported.failure !== undefined;
  async function run<T>(
    write: (endpoint: string, signal: AbortSignal) => Promise<T>,
    message: string,
    onClose: () => void,
    onSuccess?: (result: T) => void,
  ) {
    if (disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const release = bindAwsMutationAuthorization(controller, { cancelInFlight: true });
    setPending(true);
    setFailure(undefined);
    try {
      const result = await write(endpoint, controller.signal);
      if (controller.signal.aborted) return;
      const resource = { queryKey: [...targetKey(connection), ...key] };
      void client.cancelQueries(resource);
      const readBlocked =
        client.getQueryData([...targetKey(connection), 'unsupported', resourceReadOperation[key[0]]]) !== undefined;
      onSuccess?.(result);
      void client.invalidateQueries({ ...resource, refetchType: readBlocked ? 'none' : 'active' });
      flash.show([{ type: 'success', content: message }]);
      refresh([name]);
      onClose();
    } catch (error) {
      if (controller.signal.aborted) return;
      const nextFailure = failureOf(error, operation);
      if (nextFailure.kind === 'not-implemented') {
        unsupported.markUnsupported(nextFailure);
        onClose();
      } else {
        setFailure(nextFailure);
      }
    } finally {
      release();
      if (request.current === controller) {
        request.current = undefined;
        setPending(false);
      }
    }
  }

  return { pending, disabled, failure, run };
}
