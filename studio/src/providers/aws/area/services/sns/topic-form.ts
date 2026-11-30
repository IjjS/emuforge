import type { KmsKeyChoice } from '../../components/kms-key-choices';
import { checkTagRows, type TagRowOptions } from '../../lib/tag-rows';
import type { TopicTag } from './api';
import { FIFO_SUFFIX } from './format';

// What S2, "Create topic", checks before it sends `CreateTopic` (issue 536, design task 4 step 3): the requirement's
// rules and messages, the first that fails per field. A name is 1 to 256 characters of letters, digits, hyphens and
// underscores; a FIFO topic's name ends with `.fifo`, those five characters counted, and a standard topic's does not.

/** A topic's type as the form holds it. */
export type TopicKind = 'standard' | 'fifo';

/** The longest name the emulator accepts, `.fifo` counted. */
export const NAME_MAX = 256;

/** The longest display name the form keeps. */
export const DISPLAY_NAME_MAX = 100;

export const NAME_EMPTY = 'Enter a name.';
export const NAME_TOO_LONG = 'A name can have up to 256 characters.';
export const NAME_CHARACTERS = 'A name can hold letters, digits, hyphens and underscores only.';
export const FIFO_NAME_ENDING = "A FIFO topic's name ends with .fifo.";
export const STANDARD_NAME_ENDING = "A standard topic's name does not end with .fifo.";
export const DISPLAY_NAME_TOO_LONG = 'The display name can have up to 100 characters.';

const ALPHABET = /^[A-Za-z0-9_-]+$/;

/** What is wrong with `name` for a topic of `kind`, or `undefined` when nothing is. */
export function topicNameMessage(name: string, kind: TopicKind): string | undefined {
  if (name === '') {
    return NAME_EMPTY;
  }
  if (kind === 'fifo') {
    if (!name.endsWith(FIFO_SUFFIX)) {
      return FIFO_NAME_ENDING;
    }
    if (!ALPHABET.test(name.slice(0, -FIFO_SUFFIX.length))) {
      return NAME_CHARACTERS;
    }
  } else {
    if (name.endsWith(FIFO_SUFFIX)) {
      return STANDARD_NAME_ENDING;
    }
    if (!ALPHABET.test(name)) {
      return NAME_CHARACTERS;
    }
  }
  if (name.length > NAME_MAX) {
    return NAME_TOO_LONG;
  }
  return undefined;
}

/** What is wrong with a display name, or `undefined` when nothing is (an empty one is not sent). */
export function displayNameMessage(displayName: string): string | undefined {
  return displayName.length > DISPLAY_NAME_MAX ? DISPLAY_NAME_TOO_LONG : undefined;
}

// Issue 681 (T1, T2): the topic's encryption key and its tags. The key is chosen from the emulator's enabled symmetric
// keys (`kmsKeyChoices`, narrowed by spec) and sent as its ARN; the tags are the area's rows, checked by `tag-rows`.

/** The key field's label, on "Create topic" and on a topic's settings. */
export const KEY_LABEL = 'Encryption key';

/** The key field's description: what the emulator refuses a publish under (requirement, section 8). */
export const KEY_DESCRIPTION =
  'Only enabled symmetric keys: the emulator refuses a publish under a disabled key, a key pending deletion and a key that is not symmetric.';

/** The fixed first choice of the key field, and what it says on each form. */
export const NO_KEY = 'No key';
export const NO_KEY_ON_CREATE = 'No key is sent. The topic reports no key.';
export const NO_KEY_ON_SETTINGS = "The topic's key is removed.";

/** A topic can have up to this many tags; with that many "Add tag" is unavailable (the emulator refuses a 51st). */
export const MAX_TAGS = 50;
export const MAX_TAGS_REASON = 'A topic can have up to 50 tags.';

/**
 * The rules the tag rows are checked by: an `aws:` key, a key over 128 characters and a value over 256 are refused, and
 * a blank row is refused rather than dropped. A key used twice is refused as well, though the emulator takes it.
 */
export const TOPIC_TAG_RULES: TagRowOptions = { awsPrefix: true, blankRows: true, lengths: true };

/** The messages of the tag that "Add tag" or "Edit" on a topic's settings is about to save, by field. */
export interface TagDraftMessages {
  key?: string;
  value?: string;
}

/**
 * What is wrong with a tag saved from a topic's settings, which saves one tag at a time. A key the topic already holds
 * replaces its value (saving it again is how a value is changed), so only a new key counts toward the limit; the other
 * rules are the rows' (`TOPIC_TAG_RULES`).
 */
export function tagDraftMessages(existing: readonly TopicTag[], draft: TopicTag): TagDraftMessages {
  if (draft.key === '' && draft.value === '') {
    return {};
  }
  const checked = checkTagRows([draft], undefined, TOPIC_TAG_RULES);
  const messages: TagDraftMessages = {};
  const key = checked.errors[0] ?? (isNewKeyAtLimit(existing, draft.key) ? MAX_TAGS_REASON : undefined);
  if (key !== undefined) {
    messages.key = key;
  }
  const value = checked.valueErrors[0];
  if (value !== undefined) {
    messages.value = value;
  }
  return messages;
}

function isNewKeyAtLimit(existing: readonly TopicTag[], key: string): boolean {
  return existing.length >= MAX_TAGS && !existing.some((tag) => tag.key === key);
}

/**
 * Whether `listed` is the key a topic reports as `value`: the key's ARN or its id, or one of its aliases by name or by
 * the alias's ARN (the emulator reads back whichever form it was given).
 */
export function keyMatches(listed: KmsKeyChoice, value: string): boolean {
  return (
    listed.arn === value ||
    listed.id === value ||
    listed.aliases.some((alias) => alias === value || value.endsWith(`:${alias}`))
  );
}

/** A topic's key as the field starts on it, before the list says which key it is: its text as the topic reports it. */
export function startedKey(value: string): KmsKeyChoice {
  return { id: value, arn: value, aliases: [] };
}
