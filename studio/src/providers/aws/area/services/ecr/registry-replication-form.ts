import type { PutReplicationConfigurationCommandInput, ReplicationRule } from '@aws-sdk/client-ecr';

export interface DestinationRow {
  key: string;
  region: string;
  registryId: string;
}

export interface PrefixRow {
  key: string;
  prefix: string;
}

export interface ReplicationRuleRow {
  key: string;
  destinations: DestinationRow[];
  prefixes: PrefixRow[];
}

export function replicationDraft(rules: ReplicationRule[]): ReplicationRuleRow[] {
  return rules.map((rule, index) => ({
    key: String(index),
    destinations: (rule.destinations ?? []).map(({ region, registryId }, position) => ({
      key: String(position),
      region: region ?? '',
      registryId: registryId ?? '',
    })),
    prefixes: (rule.repositoryFilters ?? []).map(({ filter }, position) => ({
      key: String(position),
      prefix: filter ?? '',
    })),
  }));
}

export function isRegistryId(value: string): boolean {
  return /^[0-9]{12}$/.test(value);
}

export function validReplicationRules(rules: ReplicationRuleRow[]): boolean {
  return rules.every(
    (rule) =>
      rule.destinations.every(({ region, registryId }) => region !== '' && isRegistryId(registryId)) &&
      rule.prefixes.every(({ prefix }) => prefix !== ''),
  );
}

export function replicationInput(rules: ReplicationRuleRow[]): PutReplicationConfigurationCommandInput {
  return {
    replicationConfiguration: {
      rules: rules.map(({ destinations, prefixes }) => ({
        destinations: destinations.map(({ region, registryId }) => ({ region, registryId })),
        ...(prefixes.length === 0
          ? {}
          : { repositoryFilters: prefixes.map(({ prefix }) => ({ filter: prefix, filterType: 'PREFIX_MATCH' })) }),
      })),
    },
  };
}
