import {
  GetWorkGroupCommand,
  ListWorkGroupsCommand,
  type WorkGroup,
  type WorkGroupSummary,
} from '@aws-sdk/client-athena';

import type { TokenPage } from '../../../components/use-token-listing';
import { sendAthena, unreadable } from './client';
import { findOnPages, pageInput, tokenPage, type PageRequest } from './pages';

export const LIST_WORK_GROUPS = 'ListWorkGroups';
export const GET_WORK_GROUP = 'GetWorkGroup';

/** The group every account has, which cannot be deleted. */
export const PRIMARY_WORK_GROUP = 'primary';

/** A group as listed, members it did not return absent. */
export type ListedWorkGroup = WorkGroupSummary & { Name: string };

/** One group with its configuration, as returned. */
export type WorkGroupDetail = WorkGroup & { Name: string };

const isNamed = (group: WorkGroupSummary): group is ListedWorkGroup => Boolean(group.Name);

/** Whether `group` is the one an address asks for by its exact name, or `primary` when the address asks for none. */
export function isScopeGroup(group: Pick<ListedWorkGroup, 'Name'>, requested: string | undefined): boolean {
  return group.Name === (requested ?? PRIMARY_WORK_GROUP);
}

export function isPrimaryWorkGroup(name: string): boolean {
  return name === PRIMARY_WORK_GROUP;
}

export async function listWorkGroups(
  endpoint: string,
  request: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<ListedWorkGroup>> {
  const command = new ListWorkGroupsCommand(pageInput(request));
  const answer = await sendAthena(
    endpoint,
    LIST_WORK_GROUPS,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage((answer.WorkGroups ?? []).filter(isNamed), answer.NextToken);
}

/** The listed group that `isScopeGroup` accepts, disabled or not. `undefined` when the emulator lists none. */
export function findScopeGroup(
  endpoint: string,
  requested: string | undefined,
  signal: AbortSignal,
): Promise<ListedWorkGroup | undefined> {
  return findOnPages(
    (token) => listWorkGroups(endpoint, { token }, signal),
    (group) => isScopeGroup(group, requested),
    LIST_WORK_GROUPS,
  );
}

/** A group that is gone is refused with a generic code. Show the refusal, never "not found", from this read alone. */
export async function getWorkGroup(endpoint: string, name: string, signal: AbortSignal): Promise<WorkGroupDetail> {
  const command = new GetWorkGroupCommand({ WorkGroup: name });
  const { WorkGroup: group } = await sendAthena(
    endpoint,
    GET_WORK_GROUP,
    (client, options) => client.send(command, options),
    signal,
  );
  if (group?.Name !== name) {
    throw unreadable(GET_WORK_GROUP, 'The response did not identify the requested work group.');
  }
  return { ...group, Name: name };
}
