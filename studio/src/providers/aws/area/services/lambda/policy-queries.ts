import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { bindAwsMutationAuthorization, requestFailure, type RequestFailure } from '../../../../../lib/aws/request';
import { usePageFlash } from '../../components/page-flash';
import {
  ADD_PERMISSION,
  GET_POLICY,
  REMOVE_PERMISSION,
  addFunctionPermission,
  readFunctionPolicy,
  removeFunctionPermission,
  type AddPermissionFields,
} from './policy-api';
import type { PermissionDraft } from './policy-form';
import { lambdaKey } from './queries';

type PolicyChange =
  | { operation: typeof ADD_PERMISSION; fields: AddPermissionFields & { StatementId: string } }
  | { operation: typeof REMOVE_PERMISSION; statementId: string };

interface PolicyOptions {
  endpoint: string | undefined;
  name: string;
  scope: string;
  verified: boolean;
  active: boolean;
  ready: boolean;
}

export function useFunctionPolicy({ endpoint, name, scope, verified, active, ready }: PolicyOptions) {
  const client = useQueryClient();
  const flash = usePageFlash();
  const visit = useId();
  const [session, setSession] = useState({ scope, verified, version: 0 });
  if (session.scope !== scope || session.verified !== verified) {
    setSession({ scope, verified, version: session.version + 1 });
  }
  const version = session.version;
  const queryKey = useMemo(
    () => [...lambdaKey(endpoint), 'resource-policy', name, visit, scope, version],
    [endpoint, name, visit, scope, version],
  );
  const filter = useMemo(() => ({ queryKey, exact: true }), [queryKey]);
  const previousError = client.getQueryState(queryKey)?.error;
  const unavailable = previousError != null && requestFailure(GET_POLICY, previousError).kind === 'not-implemented';
  const enabled = verified && active && endpoint !== undefined;
  const reading = useQuery({
    queryKey,
    enabled: enabled && !unavailable,
    queryFn: ({ signal }) => {
      if (endpoint === undefined) throw new Error('The engine endpoint is not known yet.');
      return readFunctionPolicy(endpoint, name, signal);
    },
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const readActive = useRef(false);
  useLayoutEffect(() => {
    if (!enabled) return;
    readActive.current = true;
    return () => {
      readActive.current = false;
      void client.cancelQueries(filter);
    };
  }, [client, enabled, filter]);

  const failure = reading.isError ? requestFailure(GET_POLICY, reading.error) : undefined;
  const [unsupported, setUnsupported] = useState<{ version: number; operations: PolicyChange['operation'][] }>();
  const [draft, setDraft] = useState<{ version: number; value: PermissionDraft }>();
  const [needsRefresh, setNeedsRefresh] = useState<{ version: number; readCount: number }>();
  const blockedOperations = unsupported?.version === version ? unsupported.operations : [];
  const readCount = client.getQueryState(queryKey)?.dataUpdateCount ?? 0;
  const stale = needsRefresh?.version === version && needsRefresh.readCount === readCount;
  const inFlight = useRef<AbortController | undefined>(undefined);
  const retireResult = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(
    () => () => {
      inFlight.current?.abort();
      inFlight.current = undefined;
      retireResult.current?.();
      retireResult.current = undefined;
    },
    [version],
  );

  const mutation = useMutation({
    mutationFn: ({
      endpoint,
      change,
      revisionId,
      signal,
    }: {
      endpoint: string;
      change: PolicyChange;
      revisionId: string | undefined;
      signal: AbortSignal;
      version: number;
    }) =>
      change.operation === ADD_PERMISSION
        ? addFunctionPermission(endpoint, name, change.fields, revisionId, signal)
        : removeFunctionPermission(endpoint, name, change.statementId, revisionId, signal),
    retry: false,
  });
  const pending = mutation.isPending && mutation.variables.version === version;
  const usable = enabled && ready && !reading.isFetching && reading.isSuccess && !stale;

  async function submit(change: PolicyChange): Promise<{ failure?: RequestFailure } | undefined> {
    if (
      !readActive.current ||
      !usable ||
      endpoint === undefined ||
      !navigator.onLine ||
      inFlight.current ||
      blockedOperations.includes(change.operation)
    ) {
      return undefined;
    }
    const policy = reading.data;
    if (
      change.operation === REMOVE_PERMISSION &&
      (policy?.kind !== 'present' || !policy.statements.some(({ Sid }) => Sid === change.statementId))
    ) {
      return undefined;
    }
    const controller = new AbortController();
    const dispose = bindAwsMutationAuthorization(controller, { cancelInFlight: true });
    inFlight.current = controller;
    const revisionId = policy?.kind === 'present' ? policy.revisionId : undefined;
    try {
      await mutation.mutateAsync({ endpoint, change, revisionId, signal: controller.signal, version });
      if (controller.signal.aborted) return undefined;
      await client.cancelQueries(filter);
      if (controller.signal.aborted) return undefined;
      if (change.operation === ADD_PERMISSION) {
        setDraft(undefined);
      }
      const content =
        change.operation === ADD_PERMISSION
          ? `Added statement ${change.fields.StatementId}.`
          : `Removed statement ${change.statementId}.`;
      flash.show([{ type: 'success', content }], (retire) => {
        retireResult.current = retire;
      });
      void client.invalidateQueries({ ...filter, refetchType: readActive.current ? 'active' : 'none' });
      return {};
    } catch (error) {
      if (controller.signal.aborted) return undefined;
      const failure = requestFailure(change.operation, error);
      if (failure.kind === 'not-implemented') {
        setUnsupported((current) => ({
          version,
          operations: [...(current?.version === version ? current.operations : []), change.operation],
        }));
      }
      if (failure.kind === 'other' && failure.code === 'PreconditionFailedException') {
        setNeedsRefresh({ version, readCount });
      }
      return { failure };
    } finally {
      dispose();
      if (inFlight.current === controller) inFlight.current = undefined;
    }
  }

  return {
    data: reading.data,
    failure,
    loading: reading.isPending || reading.isFetching,
    usable,
    pending,
    blockedOperations,
    stale,
    refresh: () => {
      if (enabled && !unavailable && !inFlight.current) void reading.refetch();
    },
    submit,
    draft: draft?.version === version ? draft.value : undefined,
    rememberDraft: (value: PermissionDraft) => setDraft({ version, value }),
  };
}
