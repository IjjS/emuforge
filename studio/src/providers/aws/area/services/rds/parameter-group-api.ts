import {
  CreateDBClusterParameterGroupCommand,
  CreateDBParameterGroupCommand,
  DeleteDBClusterParameterGroupCommand,
  DeleteDBParameterGroupCommand,
  DescribeDBClusterParameterGroupsCommand,
  DescribeDBClusterParametersCommand,
  DescribeDBEngineVersionsCommand,
  DescribeDBParameterGroupsCommand,
  DescribeDBParametersCommand,
  ModifyDBClusterParameterGroupCommand,
  ModifyDBParameterGroupCommand,
  type DBClusterParameterGroup as SdkClusterGroup,
  type DBParameterGroup as SdkDbGroup,
  type Parameter as SdkParameter,
} from '@aws-sdk/client-rds';

import type { TokenPage } from '../../components/use-token-listing';
import type { TagRow } from '../../lib/tag-rows';
import { sendRds, text, withValues } from './api';
import { CHOICE_OPERATIONS, CHOICES_PAGE_SIZE } from './choices-api';

// The calls of the parameter group screens (issue 582). DB parameter groups and DB cluster parameter groups are two
// kinds that may hold equal names: each has commands and a name member of its own, and no call reaches the other kind.
// The emulator may give a new group another name than the one asked for (it lowers its case), so a creation answers the
// name it gave and never the one asked for.

export type ParameterGroupKind = 'db' | 'cluster';

export const PARAMETER_GROUP_OPERATIONS = {
  db: {
    list: 'DescribeDBParameterGroups',
    create: 'CreateDBParameterGroup',
    modify: 'ModifyDBParameterGroup',
    delete: 'DeleteDBParameterGroup',
    parameters: 'DescribeDBParameters',
  },
  cluster: {
    list: 'DescribeDBClusterParameterGroups',
    create: 'CreateDBClusterParameterGroup',
    modify: 'ModifyDBClusterParameterGroup',
    delete: 'DeleteDBClusterParameterGroup',
    parameters: 'DescribeDBClusterParameters',
  },
} as const;

/** The operation the families are read by. */
export const FAMILIES_OPERATION = CHOICE_OPERATIONS.describeDBEngineVersions;

/** How many groups or parameters one page asks for. */
export const PARAMETER_GROUPS_PAGE_SIZE = 20;

/** A parameter group of either kind. A value the answer lacks is absent. */
export interface ParameterGroup {
  name: string;
  family?: string;
  description?: string;
  arn?: string;
}

/** What a new parameter group is made from. */
export interface NewParameterGroup {
  name: string;
  description: string;
  family: string;
  tags: readonly TagRow[];
}

/** A parameter of a group, as the API describes it. A value the answer lacks is absent. */
export interface GroupParameter {
  name: string;
  /** Absent when no value was returned, which is not the empty string. */
  value?: string;
  description?: string;
  source?: string;
  applyType?: string;
  dataType?: string;
  allowedValues?: string;
  modifiable?: boolean;
  applyMethod?: string;
  minimumEngineVersion?: string;
  engineModes?: string[];
}

export const APPLY_METHODS = ['immediate', 'pending-reboot'] as const;
export type ApplyMethod = (typeof APPLY_METHODS)[number];

/** One parameter's whole new setting: the emulator reads an omitted method as "immediate". */
export interface ParameterChange {
  name: string;
  value: string;
  method: ApplyMethod;
}

/** A parameter group family, with the first engine version that names it. */
export interface ParameterFamily {
  family: string;
  engine?: string;
  version?: string;
}

const paged = (marker: string | undefined, size = PARAMETER_GROUPS_PAGE_SIZE) => ({
  MaxRecords: size,
  ...(marker === undefined ? {} : { Marker: marker }),
});

function tokenPage<T>(items: T[], marker: unknown): TokenPage<T> {
  const next = text(marker);
  return next === undefined ? { items } : { items, next };
}

const tagsInput = (tags: readonly TagRow[]) =>
  tags.length === 0 ? {} : { Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) };

const changeInput = ({ name, value, method }: ParameterChange) => [
  { ParameterName: name, ParameterValue: value, ApplyMethod: method },
];

function groupOf(rawName: unknown, raw: SdkDbGroup | SdkClusterGroup, arn: unknown): ParameterGroup[] {
  const name = text(rawName);
  return name === undefined
    ? []
    : [
        withValues<ParameterGroup>(
          { name },
          { family: text(raw.DBParameterGroupFamily), description: text(raw.Description), arn: text(arn) },
        ),
      ];
}

const dbGroups = (groups: readonly SdkDbGroup[] | undefined) =>
  (groups ?? []).flatMap((raw) => groupOf(raw.DBParameterGroupName, raw, raw.DBParameterGroupArn));

const clusterGroups = (groups: readonly SdkClusterGroup[] | undefined) =>
  (groups ?? []).flatMap((raw) => groupOf(raw.DBClusterParameterGroupName, raw, raw.DBClusterParameterGroupArn));

/** The group of a read by name, which the emulator looks up in any case. */
const named = (groups: readonly ParameterGroup[], name: string) =>
  groups.find((group) => group.name.toLowerCase() === name.toLowerCase());

function parametersOf(parameters: readonly SdkParameter[] | undefined): GroupParameter[] {
  return (parameters ?? []).flatMap((raw) => {
    const name = text(raw.ParameterName);
    if (name === undefined) return [];
    const modes = (raw.SupportedEngineModes ?? []).flatMap((mode) => text(mode) ?? []);
    return [
      withValues<GroupParameter>(
        { name },
        {
          value: raw.ParameterValue,
          description: text(raw.Description),
          source: text(raw.Source),
          applyType: text(raw.ApplyType),
          dataType: text(raw.DataType),
          allowedValues: text(raw.AllowedValues),
          modifiable: raw.IsModifiable,
          applyMethod: text(raw.ApplyMethod),
          minimumEngineVersion: text(raw.MinimumEngineVersion),
          engineModes: modes.length === 0 ? undefined : modes,
        },
      ),
    ];
  });
}

// ---------------------------------------------------------------------------------------------------------------
// DB parameter groups

/** One page of the DB parameter groups, the defaults included. */
export async function listDbParameterGroups(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ParameterGroup>> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.db.list,
    (client, abortSignal) => client.send(new DescribeDBParameterGroupsCommand(paged(marker)), { abortSignal }),
    signal,
  );
  return tokenPage(dbGroups(output.DBParameterGroups), output.Marker);
}

export async function getDbParameterGroup(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<ParameterGroup | undefined> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.db.list,
    (client, abortSignal) =>
      client.send(new DescribeDBParameterGroupsCommand({ DBParameterGroupName: name }), { abortSignal }),
    signal,
  );
  return named(dbGroups(output.DBParameterGroups), name);
}

/** Creates a DB parameter group; answers the name the emulator gave it, `undefined` when its answer has none. */
export async function createDbParameterGroup(
  endpoint: string,
  { name, description, family, tags }: NewParameterGroup,
  signal: AbortSignal,
): Promise<string | undefined> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.db.create,
    (client, abortSignal) =>
      client.send(
        new CreateDBParameterGroupCommand({
          DBParameterGroupName: name,
          Description: description,
          DBParameterGroupFamily: family,
          ...tagsInput(tags),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.DBParameterGroup?.DBParameterGroupName);
}

/** One page of the parameters of the DB parameter group `name`. */
export async function listDbParameters(
  endpoint: string,
  name: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<GroupParameter>> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.db.parameters,
    (client, abortSignal) =>
      client.send(new DescribeDBParametersCommand({ DBParameterGroupName: name, ...paged(marker) }), { abortSignal }),
    signal,
  );
  return tokenPage(parametersOf(output.Parameters), output.Marker);
}

/** Changes one parameter of the DB parameter group `name`; answers the group's name. */
export async function modifyDbParameterGroup(
  endpoint: string,
  name: string,
  change: ParameterChange,
  signal: AbortSignal,
): Promise<string> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.db.modify,
    (client, abortSignal) =>
      client.send(new ModifyDBParameterGroupCommand({ DBParameterGroupName: name, Parameters: changeInput(change) }), {
        abortSignal,
      }),
    signal,
  );
  return text(output.DBParameterGroupName) ?? name;
}

export async function deleteDbParameterGroup(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.db.delete,
    (client, abortSignal) =>
      client.send(new DeleteDBParameterGroupCommand({ DBParameterGroupName: name }), { abortSignal }),
    signal,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// DB cluster parameter groups

/** One page of the DB cluster parameter groups, the defaults included. */
export async function listClusterParameterGroups(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ParameterGroup>> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.cluster.list,
    (client, abortSignal) => client.send(new DescribeDBClusterParameterGroupsCommand(paged(marker)), { abortSignal }),
    signal,
  );
  return tokenPage(clusterGroups(output.DBClusterParameterGroups), output.Marker);
}

export async function getClusterParameterGroup(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<ParameterGroup | undefined> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.cluster.list,
    (client, abortSignal) =>
      client.send(new DescribeDBClusterParameterGroupsCommand({ DBClusterParameterGroupName: name }), { abortSignal }),
    signal,
  );
  return named(clusterGroups(output.DBClusterParameterGroups), name);
}

/** Creates a DB cluster parameter group; answers the name the emulator gave it, `undefined` when its answer has none. */
export async function createClusterParameterGroup(
  endpoint: string,
  { name, description, family, tags }: NewParameterGroup,
  signal: AbortSignal,
): Promise<string | undefined> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.cluster.create,
    (client, abortSignal) =>
      client.send(
        new CreateDBClusterParameterGroupCommand({
          DBClusterParameterGroupName: name,
          Description: description,
          DBParameterGroupFamily: family,
          ...tagsInput(tags),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.DBClusterParameterGroup?.DBClusterParameterGroupName);
}

/** One page of the parameters of the DB cluster parameter group `name`. */
export async function listClusterParameters(
  endpoint: string,
  name: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<GroupParameter>> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.cluster.parameters,
    (client, abortSignal) =>
      client.send(new DescribeDBClusterParametersCommand({ DBClusterParameterGroupName: name, ...paged(marker) }), {
        abortSignal,
      }),
    signal,
  );
  return tokenPage(parametersOf(output.Parameters), output.Marker);
}

/** Changes one parameter of the DB cluster parameter group `name`; answers the group's name. */
export async function modifyClusterParameterGroup(
  endpoint: string,
  name: string,
  change: ParameterChange,
  signal: AbortSignal,
): Promise<string> {
  const output = await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.cluster.modify,
    (client, abortSignal) =>
      client.send(
        new ModifyDBClusterParameterGroupCommand({
          DBClusterParameterGroupName: name,
          Parameters: changeInput(change),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.DBClusterParameterGroupName) ?? name;
}

export async function deleteClusterParameterGroup(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  await sendRds(
    endpoint,
    PARAMETER_GROUP_OPERATIONS.cluster.delete,
    (client, abortSignal) =>
      client.send(new DeleteDBClusterParameterGroupCommand({ DBClusterParameterGroupName: name }), { abortSignal }),
    signal,
  );
}

/** The calls of each kind, for the screens both share. */
export const PARAMETER_GROUP_CALLS = {
  db: {
    list: listDbParameterGroups,
    get: getDbParameterGroup,
    create: createDbParameterGroup,
    parameters: listDbParameters,
    modify: modifyDbParameterGroup,
    remove: deleteDbParameterGroup,
  },
  cluster: {
    list: listClusterParameterGroups,
    get: getClusterParameterGroup,
    create: createClusterParameterGroup,
    parameters: listClusterParameters,
    modify: modifyClusterParameterGroup,
    remove: deleteClusterParameterGroup,
  },
} as const;

// ---------------------------------------------------------------------------------------------------------------
// The families

/** Each family once, by the first engine version that names it. */
export function distinctFamilies(families: readonly ParameterFamily[]): ParameterFamily[] {
  const first = new Map<string, ParameterFamily>();
  for (const each of families) {
    if (!first.has(each.family)) first.set(each.family, each);
  }
  return [...first.values()];
}

/** The families one page of the whole engine version catalogue names. Either kind of group takes any of them. */
export async function listParameterFamilies(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ParameterFamily>> {
  const output = await sendRds(
    endpoint,
    FAMILIES_OPERATION,
    (client, abortSignal) =>
      client.send(new DescribeDBEngineVersionsCommand(paged(marker, CHOICES_PAGE_SIZE)), { abortSignal }),
    signal,
  );
  const families = (output.DBEngineVersions ?? []).flatMap((row): ParameterFamily[] => {
    const family = text(row.DBParameterGroupFamily);
    return family === undefined
      ? []
      : [withValues<ParameterFamily>({ family }, { engine: text(row.Engine), version: text(row.EngineVersion) })];
  });
  return tokenPage(distinctFamilies(families), output.Marker);
}

/** Every family of the catalogue: one can be named on any page, and on several. */
export async function readParameterFamilies(endpoint: string, signal: AbortSignal): Promise<ParameterFamily[]> {
  const families: ParameterFamily[] = [];
  let marker: string | undefined;
  do {
    const page = await listParameterFamilies(endpoint, marker, signal);
    families.push(...page.items);
    marker = page.next;
  } while (marker !== undefined);
  return distinctFamilies(families);
}
