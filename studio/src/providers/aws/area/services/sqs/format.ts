import { CREATE_QUEUE_PATH, QUEUES_PATH, SQS_PATH, queuePath } from '../../components/resource-paths';

export { CREATE_QUEUE_PATH, QUEUES_PATH, SQS_PATH, queuePath };

// How the SQS screens read a queue's values (issue 481, design tasks 1 to 5), and the routes their controls lead to.
// Every value is the emulator's, as it came: a name is cut from the URL or ARN the emulator returned, never built.

/** Shown for a value the answer lacks. */
export const NONE = '-';

/** A queue's name: the text after a queue URL's last `/`. */
export function queueNameFromUrl(url: string): string {
  return url.slice(url.lastIndexOf('/') + 1);
}

/** A resource's name: the text after an ARN's last `:`. */
export function nameFromArn(arn: string): string {
  return arn.slice(arn.lastIndexOf(':') + 1);
}

/** A queue's `RedrivePolicy`, as far as the screens show it. */
export interface RedrivePolicy {
  /** `deadLetterTargetArn`, as it came. */
  deadLetterTargetArn: string;
  /** The dead-letter queue's name, from that ARN. */
  deadLetterQueue: string;
  /** `maxReceiveCount`; absent when the policy gave none that is a number. */
  maxReceiveCount?: number;
}

/** What the screens read of `GetQueueAttributes`. A value the answer lacks is absent. */
export interface QueueSettings {
  fifo: boolean;
  /** `ApproximateNumberOfMessages`. */
  available?: number;
  /** `ApproximateNumberOfMessagesNotVisible`. */
  inFlight?: number;
  /** `ApproximateNumberOfMessagesDelayed`. */
  delayed?: number;
  /** `QueueArn`, as it came. */
  arn?: string;
  /** `MaximumMessageSize`, in bytes. */
  maximumMessageSize?: number;
  contentBasedDeduplication: boolean;
  /** `KmsMasterKeyId`, as it came; absent when the queue has none. */
  kmsMasterKeyId?: string;
  /** `SqsManagedSseEnabled`; absent when the answer gave none. */
  sqsManagedSse?: boolean;
  /** Absent without a policy, and when `RedrivePolicy` is not a JSON object naming a dead-letter queue. */
  redrivePolicy?: RedrivePolicy;
}

/** A whole number written as text, else `undefined`. */
export function wholeNumber(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d+$/.test(value)) {
    return undefined;
  }
  return Number(value);
}

function redrivePolicyOf(text: string | undefined): RedrivePolicy | undefined {
  if (text === undefined || text === '') {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return undefined;
  }
  const { deadLetterTargetArn, maxReceiveCount } = parsed as Record<string, unknown>;
  if (typeof deadLetterTargetArn !== 'string' || deadLetterTargetArn === '') {
    return undefined;
  }
  const policy: RedrivePolicy = { deadLetterTargetArn, deadLetterQueue: nameFromArn(deadLetterTargetArn) };
  const count =
    typeof maxReceiveCount === 'number' && Number.isInteger(maxReceiveCount)
      ? maxReceiveCount
      : wholeNumber(typeof maxReceiveCount === 'string' ? maxReceiveCount : undefined);
  if (count !== undefined) {
    policy.maxReceiveCount = count;
  }
  return policy;
}

/** The settings and counts of a queue, from the attributes `GetQueueAttributes` returned. */
export function queueSettings(attributes: Readonly<Record<string, string>>): QueueSettings {
  const settings: QueueSettings = {
    fifo: attributes['FifoQueue'] === 'true',
    contentBasedDeduplication: attributes['ContentBasedDeduplication'] === 'true',
  };
  const available = wholeNumber(attributes['ApproximateNumberOfMessages']);
  if (available !== undefined) {
    settings.available = available;
  }
  const inFlight = wholeNumber(attributes['ApproximateNumberOfMessagesNotVisible']);
  if (inFlight !== undefined) {
    settings.inFlight = inFlight;
  }
  const delayed = wholeNumber(attributes['ApproximateNumberOfMessagesDelayed']);
  if (delayed !== undefined) {
    settings.delayed = delayed;
  }
  const arn = attributes['QueueArn'];
  if (arn !== undefined && arn !== '') {
    settings.arn = arn;
  }
  const size = wholeNumber(attributes['MaximumMessageSize']);
  if (size !== undefined) {
    settings.maximumMessageSize = size;
  }
  const key = attributes['KmsMasterKeyId'];
  if (key !== undefined && key !== '') {
    settings.kmsMasterKeyId = key;
  }
  const managed = attributes['SqsManagedSseEnabled'];
  if (managed === 'true' || managed === 'false') {
    settings.sqsManagedSse = managed === 'true';
  }
  const policy = redrivePolicyOf(attributes['RedrivePolicy']);
  if (policy !== undefined) {
    settings.redrivePolicy = policy;
  }
  return settings;
}

/** A queue's encryption as the page reads it: the key as read, "SQS managed key", or "None". */
export function queueEncryption(settings: Pick<QueueSettings, 'kmsMasterKeyId' | 'sqsManagedSse'>): string {
  if (settings.kmsMasterKeyId !== undefined) {
    return settings.kmsMasterKeyId;
  }
  return settings.sqsManagedSse === false ? 'None' : 'SQS managed key';
}

/** "FIFO" or "Standard". */
export function queueType(settings: Pick<QueueSettings, 'fifo'>): string {
  return settings.fifo ? 'FIFO' : 'Standard';
}

/** A body's first line, and whether more lines follow it. */
export interface BodyPreview {
  first: string;
  more: boolean;
}

/** The first line of `body` (up to its first line break), and whether more follows. */
export function bodyPreview(body: string): BodyPreview {
  const end = body.search(/\r\n|\r|\n/);
  return end === -1 ? { first: body, more: false } : { first: body.slice(0, end), more: true };
}

/** `body` indented, when it parses as JSON; `undefined` when it does not. */
export function formattedJson(body: string): string | undefined {
  try {
    return JSON.stringify(JSON.parse(body) as unknown, null, 2);
  } catch {
    return undefined;
  }
}

/** Bytes as Base64 text. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * The bytes Base64 text `text` stands for; `undefined` for text that is not Base64 (padded, of the standard
 * alphabet), the empty text included, since a Binary attribute holds at least one byte.
 */
export function base64ToBytes(text: string): Uint8Array | undefined {
  if (text === '' || !BASE64.test(text)) {
    return undefined;
  }
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

// ---------------------------------------------------------------------------------------------------------------
// "Create queue" (issue 489): the rules the emulator enforces on a queue's name and its maximum receives, checked
// before anything is sent, in the requirement's words.

/** A queue's type as "Create queue" asks it. */
export type QueueKind = 'standard' | 'fifo';

/** The suffix of a FIFO queue's name, counted in its 80 characters. */
export const FIFO_SUFFIX = '.fifo';

/** The longest name the emulator takes, a FIFO queue's suffix included. */
export const MAX_NAME_LENGTH = 80;

/** A name of the type `kind`: a FIFO queue's ends with `.fifo`, a standard queue's does not. */
export function isNameOfKind(name: string, kind: QueueKind): boolean {
  return name.endsWith(FIFO_SUFFIX) === (kind === 'fifo');
}

const NAME_CHARACTERS = /^[A-Za-z0-9_-]+$/;

/**
 * The message of a name that breaks the emulator's rule for a queue of `kind`, `undefined` for one it takes: 1 to 80
 * characters of letters, digits, `-` and `_`, and for FIFO the suffix `.fifo` within the 80; a standard queue's name
 * does not end with `.fifo`.
 */
export function queueNameMessage(name: string, kind: QueueKind): string | undefined {
  if (name === '') {
    return 'Enter a name.';
  }
  const suffixed = name.endsWith(FIFO_SUFFIX);
  const stem = suffixed ? name.slice(0, -FIFO_SUFFIX.length) : name;
  if (!NAME_CHARACTERS.test(stem)) {
    return 'Use only letters, numbers, hyphens (-) and underscores (_).';
  }
  if (kind === 'standard' && suffixed) {
    return "Only a FIFO queue's name ends with .fifo. Choose FIFO or change the name.";
  }
  if (name.length > MAX_NAME_LENGTH) {
    return 'Use at most 80 characters.';
  }
  if (kind === 'fifo' && !suffixed) {
    return "A FIFO queue's name must end with .fifo.";
  }
  return undefined;
}

/** The smallest and largest maximum message size the emulator takes, in bytes. */
export const MIN_MESSAGE_SIZE = 1024;
export const MAX_MESSAGE_SIZE = 1048576;

/** The maximum message size as a number when `text` is a whole number from 1024 to 1048576; else `undefined`. */
export function maximumMessageSize(text: string): number | undefined {
  const value = wholeNumber(text.trim());
  return value !== undefined && value >= MIN_MESSAGE_SIZE && value <= MAX_MESSAGE_SIZE ? value : undefined;
}

/** The message of a maximum message size the emulator refuses; `undefined` for an empty text or one it takes. */
export function maximumMessageSizeMessage(text: string): string | undefined {
  return text.trim() === '' || maximumMessageSize(text) !== undefined
    ? undefined
    : 'Enter a whole number of bytes from 1024 to 1048576.';
}

/** The fewest and most receives a redrive policy takes. */
export const MIN_RECEIVES = 1;
export const MAX_RECEIVES = 1000;

/** The maximum receives as a number when `text` is a whole number from 1 to 1000; else `undefined`. */
export function maxReceives(text: string): number | undefined {
  const value = wholeNumber(text);
  return value !== undefined && value >= MIN_RECEIVES && value <= MAX_RECEIVES ? value : undefined;
}

/** The message of a maximum receives the emulator refuses; `undefined` for one it takes. */
export function maxReceivesMessage(text: string): string | undefined {
  return maxReceives(text) === undefined ? 'Enter a whole number from 1 to 1000.' : undefined;
}

/** The most tags a queue takes. */
export const MAX_TAGS = 50;

/** Why "Add tag" is unavailable at the most. */
export const MAX_TAGS_REASON = 'A queue can have up to 50 tags.';

/** What the tags field checks beyond a key being used twice: the emulator refuses an `aws:` key and over-long texts. */
export const TAG_RULES = { awsPrefix: true, lengths: true } as const;

/** How "Create queue" encrypts the queue. */
export type QueueEncryption = 'managed' | 'kms' | 'none';

/** The most messages per second a move task takes. */
export const MAX_MOVE_RATE = 500;

/** The message of a messages-per-second the emulator refuses; `undefined` for an empty text or one it takes. */
export function moveRateMessage(text: string): string | undefined {
  const rate = text.trim();
  if (rate === '') {
    return undefined;
  }
  const value = wholeNumber(rate);
  return value !== undefined && value >= 1 && value <= MAX_MOVE_RATE ? undefined : 'Enter a whole number from 1 to 500.';
}
