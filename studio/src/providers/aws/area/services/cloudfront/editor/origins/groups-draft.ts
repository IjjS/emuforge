import type { OriginGroup, OriginGroups } from '@aws-sdk/client-cloudfront';

import type { ChoiceOption } from '../../../../components/use-paged-choices';
import type { OriginsDraft } from './origins-draft';

export const REPLACE_GROUP_MEMBER = 'Choose a replacement origin for this group.';
export const FAILOVER_CODES = [400, 403, 404, 416, 429, 500, 502, 503, 504] as const;

export interface OriginGroupRow {
  key: string;
  group: OriginGroup;
  starting: OriginGroup | undefined;
}

export interface OriginGroupsDraft {
  rows: OriginGroupRow[];
  starting: OriginGroups | undefined;
}

export function createOriginGroupsDraft(starting?: OriginGroups): OriginGroupsDraft {
  return {
    starting,
    rows: (starting?.Items ?? []).map((group, index) => ({ key: String(index), group, starting: group })),
  };
}

export function newOriginGroup(): OriginGroupRow {
  return {
    key: crypto.randomUUID(),
    group: { Id: undefined, Members: undefined, FailoverCriteria: undefined },
    starting: undefined,
  };
}

export function memberAt(group: OriginGroup | undefined, index: number): string | undefined {
  return group?.Members?.Items?.[index]?.OriginId;
}

export function chooseGroupMember(group: OriginGroup, index: number, id: string): OriginGroup {
  const items = [...(group.Members?.Items ?? [])];
  while (items.length < 2) items.push({ OriginId: undefined });
  items[index] = { ...items[index], OriginId: id };
  return { ...group, Members: { ...group.Members, Quantity: items.length, Items: items } };
}

export function chooseFailoverCodes(group: OriginGroup, codes: number[]): OriginGroup {
  return {
    ...group,
    FailoverCriteria: {
      ...group.FailoverCriteria,
      StatusCodes: { ...group.FailoverCriteria?.StatusCodes, Quantity: codes.length, Items: codes },
    },
  };
}

export function originGroupsOutput({ rows, starting }: OriginGroupsDraft): OriginGroups | undefined {
  const items = rows.map(({ group }) => group);
  if (
    starting &&
    items.length === (starting.Items ?? []).length &&
    items.every((group, index) => group === starting.Items?.[index])
  ) {
    return starting;
  }
  if (items.length === 0) return undefined;
  return { ...starting, Items: items, Quantity: items.length };
}

type Target = { id: string | undefined; description: string | undefined };

function optionsFor(targets: Target[]): ChoiceOption[] {
  const descriptions = new Map<string, Set<string>>();
  for (const { id, description } of targets) {
    if (id === undefined) continue;
    if (!descriptions.has(id)) descriptions.set(id, new Set());
    if (description) descriptions.get(id)?.add(description);
  }
  return [...descriptions].map(([value, details]) => ({
    value,
    label: value,
    ...(details.size ? { description: [...details].join(' · ') } : {}),
  }));
}

function originsTargets(draft: OriginsDraft): Target[] {
  return draft.rows.map(({ origin }) => ({ id: origin.Id, description: origin.DomainName }));
}

function groupsTargets(draft: OriginGroupsDraft): Target[] {
  return draft.rows.map(({ group }) => ({
    id: group.Id,
    description: group.Members?.Items?.flatMap(({ OriginId }) => OriginId ?? []).join(' → '),
  }));
}

export function originOptions(draft: OriginsDraft): ChoiceOption[] {
  return optionsFor(originsTargets(draft));
}

export function originGroupOptions(draft: OriginGroupsDraft): ChoiceOption[] {
  return optionsFor(groupsTargets(draft));
}

export function originTargetOptions(origins: OriginsDraft, groups: OriginGroupsDraft): ChoiceOption[] {
  return optionsFor([...originsTargets(origins), ...groupsTargets(groups)]);
}

export function groupMemberStatus(
  row: OriginGroupRow,
  index: number,
  current: ReadonlySet<string>,
  starting: ReadonlySet<string>,
): 'unset' | 'current' | 'missing-stored' | 'removed' {
  const id = memberAt(row.group, index);
  if (id === undefined) return 'unset';
  if (current.has(id)) return 'current';
  if (id === memberAt(row.starting, index) && !starting.has(id)) return 'missing-stored';
  return 'removed';
}

export interface OriginGroupErrors {
  id: string | undefined;
  codes: string | undefined;
  members: (string | undefined)[];
}

export type OriginGroupsErrors = Record<string, OriginGroupErrors>;

export function validateOriginGroups(draft: OriginGroupsDraft, origins: OriginsDraft): OriginGroupsErrors {
  const current = new Set(originOptions(origins).map(({ value }) => value));
  const starting = new Set((origins.starting?.Items ?? []).flatMap(({ Id }) => Id ?? []));
  const errors: OriginGroupsErrors = {};
  for (const row of draft.rows) {
    const members = [0, 1].map((index) => {
      switch (groupMemberStatus(row, index, current, starting)) {
        case 'unset':
          return index === 0 ? 'Choose a primary origin.' : 'Choose a secondary origin.';
        case 'removed':
          return REPLACE_GROUP_MEMBER;
      }
    });
    const id = row.group.Id === undefined ? 'Enter an origin group ID.' : undefined;
    const codes = row.group.FailoverCriteria?.StatusCodes?.Items?.length
      ? undefined
      : 'Choose at least one failover status code.';
    if (id || codes || members.some(Boolean)) errors[row.key] = { id, codes, members };
  }
  return errors;
}
