import { useQueryClient, type Query } from '@tanstack/react-query';

import { RequestError } from '../../../../../lib/aws/request';
import type { ChoiceSource } from '../../components/use-paged-choices';
import { noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import { engineText } from './format';
import {
  FAMILIES_OPERATION,
  PARAMETER_GROUP_CALLS,
  PARAMETER_GROUP_OPERATIONS,
  readParameterFamilies,
  type GroupParameter,
  type NewParameterGroup,
  type ParameterChange,
  type ParameterFamily,
  type ParameterGroup,
  type ParameterGroupKind,
} from './parameter-group-api';
import { RDS_KEY, RDS_KEYS, useRdsRead, type RdsRead } from './queries';

// The reads and writes of the parameter group screens. The kind is in every key: an equal name is another group.

const listsKey = (kind: ParameterGroupKind) => [...RDS_KEY, 'parameter-groups', kind];
const groupKey = (kind: ParameterGroupKind, name: string) => [...RDS_KEY, 'parameter-group', kind, name];
const parametersKey = (kind: ParameterGroupKind, name: string) => [...RDS_KEY, 'parameters', kind, name];

/** The other forms' choices of a kind's groups: the restore of a DB snapshot offers DB parameter groups. */
const choiceKeys = (kind: ParameterGroupKind) => (kind === 'db' ? [RDS_KEYS.choices('restore-parameter-groups')] : []);

/** The parameter groups of `kind`, a page at a time. */
export function useParameterGroupListing(
  kind: ParameterGroupKind,
  endpoint: string | undefined,
): TokenListing<ParameterGroup> {
  return useTokenListing({
    key: listsKey(kind),
    endpoint,
    operation: PARAMETER_GROUP_OPERATIONS[kind].list,
    read: PARAMETER_GROUP_CALLS[kind].list,
  });
}

/** The parameter group `name` of `kind`, or `null` when the answer does not hold it. */
export function useParameterGroup(
  kind: ParameterGroupKind,
  endpoint: string | undefined,
  name: string,
): RdsRead<ParameterGroup | null> {
  return useRdsRead({
    key: groupKey(kind, name),
    endpoint,
    operation: PARAMETER_GROUP_OPERATIONS[kind].list,
    read: async (at, signal) => (await PARAMETER_GROUP_CALLS[kind].get(at, name, signal)) ?? null,
  });
}

/** The parameters of the group `name` of `kind`, a page at a time. */
export function useParameterListing(
  kind: ParameterGroupKind,
  endpoint: string | undefined,
  name: string,
): TokenListing<GroupParameter> {
  return useTokenListing({
    key: parametersKey(kind, name),
    endpoint,
    operation: PARAMETER_GROUP_OPERATIONS[kind].parameters,
    read: (at, marker, signal) => PARAMETER_GROUP_CALLS[kind].parameters(at, name, marker, signal),
  });
}

/** A read the emulator answered 501 is not sent again by a write. */
const canReadAgain = ({ state: { error } }: Query) =>
  !(error instanceof RequestError && error.failure.kind === 'not-implemented');

export function useParameterGroupActions(kind: ParameterGroupKind, endpoint: string | undefined) {
  const client = useQueryClient();
  const calls = PARAMETER_GROUP_CALLS[kind];

  /** Reads `keys` again once `request` is answered, where they can be; a read that started before it is dropped. */
  const thenRefresh = async <T>(request: Promise<T>, keys: readonly (readonly unknown[])[]): Promise<T> => {
    try {
      return await request;
    } finally {
      await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
      for (const queryKey of keys) void client.invalidateQueries({ queryKey, predicate: canReadAgain });
    }
  };

  return {
    create: async (group: NewParameterGroup, signal: AbortSignal) =>
      thenRefresh(calls.create(endpoint ?? noEndpoint(), group, signal), [listsKey(kind), ...choiceKeys(kind)]),
    modify: async (name: string, change: ParameterChange, signal: AbortSignal) =>
      thenRefresh(calls.modify(endpoint ?? noEndpoint(), name, change, signal), [
        parametersKey(kind, name),
        groupKey(kind, name),
        listsKey(kind),
      ]),
    remove: async (name: string, signal: AbortSignal) =>
      thenRefresh(calls.remove(endpoint ?? noEndpoint(), name, signal), [listsKey(kind), ...choiceKeys(kind)]),
  };
}

/** Every family of the engine version catalogue, each with an engine version of it. */
export function parameterFamilyChoices(endpoint: string | undefined): ChoiceSource<ParameterFamily> {
  return {
    key: RDS_KEYS.choices('parameter-families'),
    endpoint,
    operation: FAMILIES_OPERATION,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => ({ items: await readParameterFamilies(at, signal) }),
    optionOf: ({ family, engine, version }) => {
      const description = engineText(engine, version);
      return { value: family, label: family, ...(description === undefined ? {} : { description }) };
    },
  };
}
