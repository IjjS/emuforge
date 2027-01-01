import {
  DeleteWorkGroupCommand,
  ListTagsForResourceCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from '@aws-sdk/client-athena';
import { GetCallerIdentityCommand } from '@aws-sdk/client-sts';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { TokenPage } from '../../../components/use-token-listing';
import type { TagRow } from '../../../lib/tag-rows';
import { athenaRegion, sendAthena, sendAthenaOnce, sendSts, unreadable } from '../shared/client';
import { findOnPages, tokenPage } from '../shared/pages';

export const GET_CALLER_IDENTITY = 'GetCallerIdentity';
export const LIST_TAGS_FOR_RESOURCE = 'ListTagsForResource';
export const TAG_RESOURCE = 'TagResource';
export const UNTAG_RESOURCE = 'UntagResource';
export const DELETE_WORK_GROUP = 'DeleteWorkGroup';

export type WorkGroupStatus = 'enabled' | 'disabled' | 'other';

const STATUSES: ReadonlyMap<string, WorkGroupStatus> = new Map([
  ['ENABLED', 'enabled'],
  ['DISABLED', 'disabled'],
]);

export function workGroupStatus(state: string): WorkGroupStatus {
  return STATUSES.get(state) ?? 'other';
}

/** The account the engine signs for. */
export async function getCallerIdentity(endpoint: string, signal: AbortSignal): Promise<{ account: string }> {
  const { Account: account } = await sendSts(
    endpoint,
    GET_CALLER_IDENTITY,
    (client, options) => client.send(new GetCallerIdentityCommand({}), options),
    signal,
  );
  if (!account) throw unreadable(GET_CALLER_IDENTITY, 'The response did not contain an account.');
  return { account };
}

/** The ARN that names a group in tag requests. No Athena read returns it. */
export async function workGroupArn(endpoint: string, name: string, signal: AbortSignal): Promise<string> {
  const { account } = await getCallerIdentity(endpoint, signal);
  return `arn:aws:athena:${await athenaRegion(endpoint)}:${account}:workgroup/${name}`;
}

/** One page of tags, of the size the emulator chooses: it refuses a page size below 75. */
export async function listTagsForResource(
  endpoint: string,
  arn: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<TagRow>> {
  const command = new ListTagsForResourceCommand({
    ResourceARN: arn,
    ...(token !== undefined && { NextToken: token }),
  });
  const answer = await sendAthena(
    endpoint,
    LIST_TAGS_FOR_RESOURCE,
    (client, options) => client.send(command, options),
    signal,
  );
  const tags = (answer.Tags ?? []).flatMap(({ Key: key, Value: value }) =>
    key === undefined ? [] : [{ key, value: value ?? '' }],
  );
  return tokenPage(tags, answer.NextToken);
}

export interface TagChanges {
  /** What to send: new keys, and saved keys with another value. */
  changed: TagRow[];
  /** The keys among them whose saved value is replaced. */
  replaced: string[];
  /** The keys saved with the same value, which are not sent. */
  unchanged: string[];
}

export function tagChanges(saved: readonly TagRow[], entered: readonly TagRow[]): TagChanges {
  const values = new Map(saved.map(({ key, value }) => [key, value]));
  const changed = entered.filter(({ key, value }) => values.get(key) !== value);
  return {
    changed,
    replaced: changed.filter(({ key }) => values.has(key)).map(({ key }) => key),
    unchanged: entered.filter(({ key, value }) => values.get(key) === value).map(({ key }) => key),
  };
}

/** Add tags, or overwrite those with the same key. Other tags stay. */
export async function tagResource(
  endpoint: string,
  { arn, tags }: { arn: string; tags: readonly TagRow[] },
  signal: AbortSignal,
): Promise<void> {
  const command = new TagResourceCommand({
    ResourceARN: arn,
    Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })),
  });
  await sendAthenaOnce(endpoint, TAG_RESOURCE, (client, options) => client.send(command, options), signal);
}

/** Every tag of `arn`, from all the pages the emulator returns. Fails when they cannot be read to their end. */
async function savedTags(endpoint: string, arn: string, signal: AbortSignal): Promise<TagRow[]> {
  const tags: TagRow[] = [];
  const collect = async (token: string | undefined) => {
    const page = await listTagsForResource(endpoint, arn, token, signal);
    tags.push(...page.items);
    return page;
  };
  await findOnPages(collect, () => false, LIST_TAGS_FOR_RESOURCE);
  return tags;
}

export interface TagSave {
  arn: string;
  entered: readonly TagRow[];
  /** The keys the developer was told get a new value. */
  warned: readonly string[];
}

/** `held` when nothing was sent, with the tags as they are saved now. */
export type TagSaveResult = { kind: 'sent' } | { kind: 'held'; saved: readonly TagRow[] };

/**
 * Compare what was entered with every saved tag, then send what changes. Held back when nothing changes, when a key
 * would be overwritten without a warning, and when `isWanted` says that the page was left during the read.
 */
export async function saveTags(
  endpoint: string,
  { arn, entered, warned }: TagSave,
  isWanted: () => boolean,
  signal: AbortSignal,
): Promise<TagSaveResult> {
  const saved = await savedTags(endpoint, arn, signal);
  const { changed, replaced } = tagChanges(saved, entered);
  if (changed.length === 0 || replaced.some((key) => !warned.includes(key)) || !isWanted()) {
    return { kind: 'held', saved };
  }
  await tagResource(endpoint, { arn, tags: changed }, signal);
  return { kind: 'sent' };
}

export async function untagResource(
  endpoint: string,
  { arn, keys }: { arn: string; keys: readonly string[] },
  signal: AbortSignal,
): Promise<void> {
  const command = new UntagResourceCommand({ ResourceARN: arn, TagKeys: [...keys] });
  await sendAthenaOnce(endpoint, UNTAG_RESOURCE, (client, options) => client.send(command, options), signal);
}

/**
 * Whether a refused deletion says that the group is not empty. The emulator gives it the code of every other refusal,
 * so its message alone tells it. Show the refusal itself as well.
 */
export function isWorkGroupNotEmpty(failure: RequestFailure): boolean {
  return (
    failure.kind === 'other' &&
    failure.code === 'InvalidRequestException' &&
    /\bis not empty\b/i.test(failure.message ?? '')
  );
}

/** Without `recursive` the option is left out, and the emulator refuses a group that is not empty. */
export async function deleteWorkGroup(
  endpoint: string,
  { name, recursive }: { name: string; recursive: boolean },
  signal: AbortSignal,
): Promise<void> {
  const command = new DeleteWorkGroupCommand({
    WorkGroup: name,
    ...(recursive && { RecursiveDeleteOption: true }),
  });
  await sendAthenaOnce(endpoint, DELETE_WORK_GROUP, (client, options) => client.send(command, options), signal);
}
