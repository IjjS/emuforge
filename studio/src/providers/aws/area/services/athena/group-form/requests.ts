import {
  CreateWorkGroupCommand,
  UpdateWorkGroupCommand,
  type CreateWorkGroupCommandInput,
  type UpdateWorkGroupCommandInput,
} from '@aws-sdk/client-athena';

import { sendAthenaOnce } from '../shared/client';

export const CREATE_WORK_GROUP = 'CreateWorkGroup';
export const UPDATE_WORK_GROUP = 'UpdateWorkGroup';

/** A new group. The emulator chooses what is left out, and other defaults with a `Configuration` than without one. */
export type NewWorkGroup = Pick<CreateWorkGroupCommandInput, 'Description' | 'Configuration' | 'Tags'> & {
  Name: string;
};

/** What changes in the group of this name. What is left out stays as it is. */
export type WorkGroupChanges = Pick<UpdateWorkGroupCommandInput, 'Description' | 'State' | 'ConfigurationUpdates'> & {
  WorkGroup: string;
};

export async function createWorkGroup(endpoint: string, input: NewWorkGroup, signal: AbortSignal): Promise<void> {
  const command = new CreateWorkGroupCommand(input);
  await sendAthenaOnce(endpoint, CREATE_WORK_GROUP, (client, options) => client.send(command, options), signal);
}

export async function updateWorkGroup(endpoint: string, input: WorkGroupChanges, signal: AbortSignal): Promise<void> {
  const command = new UpdateWorkGroupCommand(input);
  await sendAthenaOnce(endpoint, UPDATE_WORK_GROUP, (client, options) => client.send(command, options), signal);
}
