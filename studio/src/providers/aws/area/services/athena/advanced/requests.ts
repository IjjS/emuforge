import {
  ListApplicationDPUSizesCommand,
  ListEngineVersionsCommand,
  type ApplicationDPUSizes,
  type EngineVersion,
} from '@aws-sdk/client-athena';
import { ListInstancesCommand, type InstanceMetadata } from '@aws-sdk/client-sso-admin';

import type { TokenPage } from '../../../components/use-token-listing';
import { sendAthena, sendSsoAdmin } from '../shared/client';
import { pageInput, tokenPage, type PageRequest } from '../shared/pages';

export const LIST_ENGINE_VERSIONS = 'ListEngineVersions';
export const LIST_APPLICATION_DPU_SIZES = 'ListApplicationDPUSizes';
export const LIST_INSTANCES = 'ListInstances';

/** The most that a page of engine versions takes, fewer than Athena's other lists. */
const ENGINE_PAGE_SIZE = 10;

export type ListedEngineVersion = EngineVersion & { SelectedEngineVersion: string };
export type ListedInstance = InstanceMetadata & { InstanceArn: string };

const isNamedEngine = (engine: EngineVersion): engine is ListedEngineVersion => Boolean(engine.SelectedEngineVersion);
const isNamedInstance = (instance: InstanceMetadata): instance is ListedInstance => Boolean(instance.InstanceArn);

/** The engine versions a group can select, `AUTO` among them where the emulator returns it. */
export async function listEngineVersions(
  endpoint: string,
  { token, limit = ENGINE_PAGE_SIZE }: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<ListedEngineVersion>> {
  const command = new ListEngineVersionsCommand(pageInput({ token, limit }));
  const answer = await sendAthena(
    endpoint,
    LIST_ENGINE_VERSIONS,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage((answer.EngineVersions ?? []).filter(isNamedEngine), answer.NextToken);
}

/** Every runtime with the sizes it supports. `sizesOf` takes from them those of one part of an engine. */
export async function listApplicationDPUSizes(
  endpoint: string,
  request: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<ApplicationDPUSizes>> {
  const command = new ListApplicationDPUSizesCommand(pageInput(request));
  const answer = await sendAthena(
    endpoint,
    LIST_APPLICATION_DPU_SIZES,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage(answer.ApplicationDPUSizes ?? [], answer.NextToken);
}

/** The IAM Identity Center instances. */
export async function listInstances(
  endpoint: string,
  request: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<ListedInstance>> {
  const command = new ListInstancesCommand(pageInput(request));
  const answer = await sendSsoAdmin(
    endpoint,
    LIST_INSTANCES,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage((answer.Instances ?? []).filter(isNamedInstance), answer.NextToken);
}

/** The part of an engine a size is for. */
export type EnginePart = 'coordinator' | 'worker';

/** One size that a runtime supports. */
export interface RuntimeSize {
  runtime: string;
  size: number;
}

/** The emulator's own ID of the first runtime is "PySpark Cordinator". */
const RUNTIMES: Record<EnginePart, RegExp> = { coordinator: /coo?rdinator/i, worker: /worker/i };

export function sizesOf(part: EnginePart, runtimes: readonly ApplicationDPUSizes[]): RuntimeSize[] {
  return runtimes.flatMap(({ ApplicationRuntimeId: runtime = '', SupportedDPUSizes: sizes = [] }) =>
    RUNTIMES[part].test(runtime) ? sizes.map((size) => ({ runtime, size })) : [],
  );
}

// Whether a listed resource is the one a saved reference names.

export const isEngineVersion = (engine: ListedEngineVersion, name: string) => engine.SelectedEngineVersion === name;
export const isInstance = (instance: ListedInstance, arn: string) => instance.InstanceArn === arn;
export const isRole = (role: { arn: string }, arn: string) => role.arn === arn;
export const isLogGroup = (group: { logGroupName?: string | undefined }, name: string) => group.logGroupName === name;
export const isSize = ({ size }: RuntimeSize, text: string) => String(size) === text;
