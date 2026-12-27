import { AWS_PATH } from '../../../identity';

// How the SNS screens address a topic and read its values (issue 536, design "The service's files"). A topic is
// named by its ARN alone, as the API names it; Studio builds no ARN from a name, since the Region and the account are
// the emulator's to say. Every name is cut from an ARN the emulator returned.

/** Shown for a value the answer lacks. */
export const NONE = '-';

/** SNS's route in the area, `/aws/sns`. */
export const SNS_PATH = `${AWS_PATH}/sns`;

/** S1, the topics list. */
export const TOPICS_PATH = `${SNS_PATH}/topics`;

/** S2, "Create topic". */
export const CREATE_TOPIC_PATH = `${TOPICS_PATH}/create`;

/** The query parameter that names a topic page's tab. */
export const TAB_PARAMETER = 'tab';

/** The topic tabs, with Subscriptions at the page’s own address. */
export type TopicTab = 'subscriptions' | 'publish' | 'settings';

/** S3, a topic's page: its ARN percent-encoded once as one segment below `topic/`. */
export function topicHref(arn: string): string {
  return `${TOPICS_PATH}/topic/${encodeURIComponent(arn)}`;
}

/** S4, "Create subscription" for the topic `arn`. */
export function subscribeHref(arn: string): string {
  return `${topicHref(arn)}/subscribe`;
}

/** S3's "Publish" tab of the topic `arn`. */
export function publishTabHref(arn: string): string {
  return `${topicHref(arn)}?${TAB_PARAMETER}=publish`;
}

/** The Settings tab of the topic `arn`. */
export function settingsTabHref(arn: string): string {
  return `${topicHref(arn)}?${TAB_PARAMETER}=settings`;
}

/** Read the selected tab, defaulting to Subscriptions. */
export function tabOf(value: string | null | undefined): TopicTab {
  return value === 'publish' || value === 'settings' ? value : 'subscriptions';
}

/** The suffix of a FIFO topic's name. */
export const FIFO_SUFFIX = '.fifo';

/** A topic's name: the text after its ARN's last `:`. */
export function topicName(arn: string): string {
  return arn.slice(arn.lastIndexOf(':') + 1);
}

/** "FIFO" for a name that ends with `.fifo`, "Standard" for any other. */
export function topicType(name: string): 'FIFO' | 'Standard' {
  return name.endsWith(FIFO_SUFFIX) ? 'FIFO' : 'Standard';
}

const FUNCTION_ARN = /^arn:[^:]+:lambda:[^:]*:[^:]*:function:([^:]+)(?::[^:]*)?$/;

/**
 * What names an endpoint. For an ARN, the name it ends with: a queue's (`arn:aws:sqs:{region}:{account}:{name}`), a
 * function's (`…:function:{name}`, a qualifier after it left out), or what follows its last `:`. Any other endpoint,
 * a URL, an email address or a phone number, is whole: a part of it names nothing.
 */
export function endpointName(endpoint: string): string {
  const fn = FUNCTION_ARN.exec(endpoint);
  if (fn?.[1] !== undefined) {
    return fn[1];
  }
  return endpoint.startsWith('arn:') ? endpoint.slice(endpoint.lastIndexOf(':') + 1) : endpoint;
}

// ---------------------------------------------------------------------------------------------------------------
// Subscriptions (issue 681, T3 and T4): the dead-letter queue and the sentences of the options

/** The label of the dead-letter field of "Create subscription" and of a subscription's settings. */
export const DEAD_LETTER_LABEL = 'Dead-letter queue';

/** The fixed first choice of the dead-letter field, and what it says on each form. */
export const NO_DEAD_LETTER = 'None';
export const NO_DEAD_LETTER_ON_CREATE = 'Nothing is sent. The subscription records no dead-letter queue.';
export const NO_DEAD_LETTER_ON_SETTINGS = "The subscription's dead-letter queue is removed.";

/**
 * The dead-letter field's description, for the kind of queue it offers. The emulator takes a queue of the SQS
 * endpoint's type; before such an endpoint is selected, and for the other protocols, the topic's type decides.
 */
export function deadLetterDescription(fifo: boolean, sqsEndpoint = false): string {
  return `The subscription records this queue for messages it cannot deliver. Its policy must let the topic send to it. Only ${fifo ? 'FIFO' : 'standard'} queues: a dead-letter queue is of the ${sqsEndpoint ? "endpoint queue's" : "topic's"} type.`;
}

/** What the endpoint's queue field says of its kind; a FIFO topic delivers to both kinds, so it says nothing. */
export function queueFieldDescription(fifo: boolean): string | undefined {
  return fifo ? undefined : 'Only standard queues: a standard topic does not deliver to a FIFO queue.';
}

/** Why the Lambda protocol cannot be chosen on a FIFO topic. */
export const LAMBDA_ON_FIFO_REASON = 'A FIFO topic does not deliver to a Lambda function.';

/** What "Protocol" says on a FIFO topic, whose other protocols cannot be chosen. */
export const SQS_ONLY_ON_FIFO = 'FIFO topics support Amazon SQS subscriptions only.';

/** The sentences of the options of a subscription's settings. */
export const SCOPE_SENTENCES = {
  MessageAttributes: "The filter policy is matched against the message's attributes.",
  MessageBody: "The filter policy is matched against the message's body.",
} as const;
export const RAW_SENTENCES = {
  true: 'The subscription reads raw message delivery true.',
  false: 'The subscription reads raw message delivery false.',
} as const;

/** Why "Raw message delivery" cannot be changed for a Lambda subscription. */
export const RAW_ON_LAMBDA_REASON = 'A Lambda subscription does not take raw message delivery.';

/** The `deadLetterTargetArn` of a subscription's `RedrivePolicy`; `undefined` when it has none or cannot be read. */
export function deadLetterArnOf(redrivePolicy: string | undefined): string | undefined {
  if (redrivePolicy === undefined) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(redrivePolicy);
    if (typeof parsed === 'object' && parsed !== null && 'deadLetterTargetArn' in parsed) {
      const arn = (parsed as { deadLetterTargetArn: unknown }).deadLetterTargetArn;
      return typeof arn === 'string' && arn !== '' ? arn : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** The `RedrivePolicy` a subscription is saved with for `arn`. */
export function redrivePolicyOf(arn: string): string {
  return JSON.stringify({ deadLetterTargetArn: arn });
}

// ---------------------------------------------------------------------------------------------------------------
// Publish (issue 546, R3)

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** The bytes the padded base64 `text` stands for; `undefined` for any other text, the empty one included. */
export function base64ToBytes(text: string): Uint8Array | undefined {
  return text === '' || !BASE64.test(text)
    ? undefined
    : Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}

/** Why a control is unavailable whose operation the emulator answered 501 to. */
export function notImplementedReason(operation: string): string {
  return `Not implemented by the emulator: ${operation}.`;
}
