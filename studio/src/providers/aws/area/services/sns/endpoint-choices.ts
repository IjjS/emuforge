import type { LambdaFunctionChoice } from '../../components/lambda-function-choices';
import type { QueueItem } from '../../components/queue-topic-choices';
import type { RoleChoice } from '../../components/role-choices';
import type { ChoiceSource } from '../../components/use-paged-choices';
import {
  describeDeliveryStream,
  isMissingStream,
  listDeliveryStreams,
  listPlatformApplications,
  listPlatformEndpoints,
  OPERATIONS,
  type AddressProtocol,
  type DeliveryStream,
  type DeliveryStreamPage,
  type PlatformItem,
  type PlatformPage,
  type SubscriptionProtocol,
} from './api';

// What "Create subscription" subscribes (issue 546, R2): the choices of the protocols whose endpoint the emulator holds
// (a platform application's endpoint, a delivery stream), and the endpoint of the form as each protocol gives it. The
// queues, the functions and the roles are the area's own sources. Every list is read again on each opening.

/** What the form holds as the endpoint of its protocol, possibly not complete yet. */
export type EndpointChoice =
  | ({ protocol: 'sqs' } & QueueItem)
  | ({ protocol: 'lambda' } & LambdaFunctionChoice)
  | { protocol: AddressProtocol; address: string }
  | { protocol: 'application'; application: PlatformItem | undefined; endpoint: PlatformItem | undefined }
  | StreamChoice;

/** A delivery stream that can be subscribed: its description gave its ARN. */
export type HeldStream = DeliveryStream & { arn: string };

/** The delivery stream and the role to deliver to it with. */
export interface StreamChoice {
  protocol: 'firehose';
  stream: HeldStream | undefined;
  role: RoleChoice | undefined;
  /** The stream was read again and that read failed without saying it is gone: it is kept, and not sent as it is. */
  unverified?: true;
}

/** A complete endpoint: what `Subscribe` is sent, and the name the result gives it. */
export interface SubscribedEndpoint {
  endpoint: string;
  name: string;
  subscriptionRoleArn?: string;
}

/** The checks' messages of the endpoint's fields, by field; none for a field that is filled. */
export interface EndpointErrors {
  /** The queue, the function, the typed address, the platform endpoint or the delivery stream. */
  endpoint?: string;
  application?: string;
  role?: string;
}

const MISSING: Record<SubscriptionProtocol, string> = {
  sqs: 'Choose a queue.',
  lambda: 'Choose a function.',
  email: 'Enter an email address.',
  'email-json': 'Enter an email address.',
  http: 'Enter an HTTP URL.',
  https: 'Enter an HTTPS URL.',
  sms: 'Enter a phone number.',
  application: 'Choose a platform endpoint.',
  firehose: 'Choose a delivery stream.',
};

const UNVERIFIED_STREAM =
  'This delivery stream could not be read again. Open the list to read it again, or choose another one.';

/** The endpoint of `protocol` before anything of it is chosen or typed; a queue or a function has no parts to hold. */
export function blankEndpoint(protocol: SubscriptionProtocol): EndpointChoice | undefined {
  switch (protocol) {
    case 'sqs':
    case 'lambda':
      return undefined;
    case 'application':
      return { protocol, application: undefined, endpoint: undefined };
    case 'firehose':
      return { protocol, stream: undefined, role: undefined };
    default:
      return { protocol, address: '' };
  }
}

/** The protocol's endpoint when every field of it is filled; else what each unfilled field says. */
export function checkEndpoint(
  protocol: SubscriptionProtocol,
  choice: EndpointChoice | undefined,
): { ok: true; subscribed: SubscribedEndpoint } | { ok: false; errors: EndpointErrors } {
  const missing = { ok: false, errors: { endpoint: MISSING[protocol] } } as const;
  // A choice of another protocol is never this one's.
  const own = choice?.protocol === protocol ? choice : blankEndpoint(protocol);
  if (own === undefined) {
    return missing;
  }
  switch (own.protocol) {
    case 'sqs':
    case 'lambda':
      return { ok: true, subscribed: { endpoint: own.arn, name: own.name } };
    case 'application':
      if (own.application === undefined) {
        return { ok: false, errors: { application: 'Choose a platform application.' } };
      }
      return own.endpoint === undefined
        ? missing
        : { ok: true, subscribed: { endpoint: own.endpoint.arn, name: own.endpoint.arn } };
    case 'firehose': {
      const { stream, role, unverified } = own;
      if (stream !== undefined && role !== undefined && unverified !== true) {
        return { ok: true, subscribed: { endpoint: stream.arn, name: stream.name, subscriptionRoleArn: role.arn } };
      }
      return {
        ok: false,
        errors: {
          ...(stream === undefined ? { endpoint: MISSING.firehose } : {}),
          ...(stream !== undefined && unverified === true ? { endpoint: UNVERIFIED_STREAM } : {}),
          ...(role === undefined ? { role: 'Choose a subscription role.' } : {}),
        },
      };
    }
    default:
      // The address goes as it was typed: the emulator judges it.
      return own.address.trim() === ''
        ? missing
        : { ok: true, subscribed: { endpoint: own.address, name: own.address } };
  }
}

/** The endpoint the form holds after a change to `protocol`: an email address is kept, which both email protocols take. */
export function carriedTo(
  protocol: SubscriptionProtocol,
  choice: EndpointChoice | undefined,
): EndpointChoice | undefined {
  if (
    (protocol === 'email' || protocol === 'email-json') &&
    (choice?.protocol === 'email' || choice?.protocol === 'email-json')
  ) {
    return { protocol, address: choice.address };
  }
  return blankEndpoint(protocol);
}

// ---------------------------------------------------------------------------------------------------------------
// Sources

/** The keys start outside SNS's reads, so an action that reads those again reads no closed list. */
const KEY = ['aws', 'sns-endpoint-choices'] as const;

/** The part of a platform ARN after its last `/`: an application's name, an endpoint's id. */
function lastPart(arn: string): string {
  return arn.slice(arn.lastIndexOf('/') + 1);
}

function platformSource(
  key: readonly unknown[],
  endpoint: string | undefined,
  operation: string,
  list: (endpoint: string, token: string | undefined, signal: AbortSignal) => Promise<PlatformPage>,
): ChoiceSource<PlatformItem> {
  return {
    key: [...KEY, ...key],
    endpoint,
    operation,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const { items, nextToken } = await list(at, token, signal);
      return nextToken === undefined ? { items } : { items, next: nextToken };
    },
    optionOf: ({ arn, enabled }) => ({
      value: arn,
      label: lastPart(arn),
      description: enabled === undefined ? arn : `Enabled: ${enabled} · ${arn}`,
    }),
  };
}

/** The platform applications, a page of `ListPlatformApplications` at a time. */
export function platformApplicationChoices(endpoint: string | undefined): ChoiceSource<PlatformItem> {
  return platformSource(['applications'], endpoint, OPERATIONS.listPlatformApplications, listPlatformApplications);
}

/** The endpoints of the platform application `applicationArn`, a page at a time; another application is another list. */
export function platformEndpointChoices(
  endpoint: string | undefined,
  applicationArn: string,
): ChoiceSource<PlatformItem> {
  return platformSource(
    ['endpoints', applicationArn],
    endpoint,
    OPERATIONS.listEndpointsByPlatformApplication,
    (at, token, signal) => listPlatformEndpoints(at, applicationArn, token, signal),
  );
}

/** What one read of the delivery streams says of a stream. */
export type StreamReading =
  | { kind: 'described'; stream: HeldStream }
  /** The emulator answered that it holds no stream of this name. */
  | { kind: 'missing'; name: string }
  /** The description gave no usable answer; without a name, the list itself failed, so no stream was read. */
  | { kind: 'failed'; name?: string };

/**
 * The form's choice after `reading`: a stream that is gone is dropped, one that could not be read is kept unverified,
 * and one described again can be sent. The role always stands. A reading of another stream returns `choice` itself.
 */
export function streamChoiceAfter(choice: StreamChoice, reading: StreamReading): StreamChoice {
  const { protocol, stream, role, unverified } = choice;
  const name = reading.kind === 'described' ? reading.stream.name : reading.name;
  if (stream === undefined || (name !== undefined && name !== stream.name)) {
    return choice;
  }
  switch (reading.kind) {
    case 'described':
      return unverified === true ? { protocol, stream: reading.stream, role } : choice;
    case 'missing':
      return { protocol, stream: undefined, role };
    case 'failed':
      return unverified === true ? choice : { protocol, stream, role, unverified: true };
  }
}

/**
 * The delivery streams, a page of `ListDeliveryStreams` at a time, each described for its ARN, its type and its status.
 * A stream that cannot be described fails its page: no stream is offered without the ARN `Subscribe` needs.
 * `onReading` is told what the read says of each stream before the page is shown or fails, so a form does not send a
 * choice the read did not confirm. A read that was ended (the list closed) says nothing of a stream, nor does a further
 * page of the list that failed.
 */
export function deliveryStreamChoices(
  endpoint: string | undefined,
  onReading?: (reading: StreamReading) => void,
): ChoiceSource<HeldStream> {
  return {
    key: [...KEY, 'streams'],
    endpoint,
    operation: OPERATIONS.listDeliveryStreams,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const tell = (reading: StreamReading) => {
        if (!signal.aborted) {
          onReading?.(reading);
        }
      };
      let page: DeliveryStreamPage;
      try {
        page = await listDeliveryStreams(at, token, signal);
      } catch (error) {
        if (token === undefined) {
          tell({ kind: 'failed' });
        }
        throw error;
      }
      const descriptions = page.names.map(async (name): Promise<HeldStream | undefined> => {
        try {
          const { arn, ...described } = await describeDeliveryStream(at, name, signal);
          const stream = arn === undefined ? undefined : { ...described, arn };
          tell(stream === undefined ? { kind: 'failed', name } : { kind: 'described', stream });
          return stream;
        } catch (error) {
          tell({ kind: isMissingStream(error) ? 'missing' : 'failed', name });
          throw error;
        }
      });
      // Every description has answered before the page fails, so no stream's failure comes after the list's.
      await Promise.allSettled(descriptions);
      const items = (await Promise.all(descriptions)).filter((stream) => stream !== undefined);
      return page.nextStart === undefined ? { items } : { items, next: page.nextStart };
    },
    optionOf: ({ arn, name, type, status }) => {
      const description = [type, status].filter((part) => part !== undefined).join(' · ');
      return { value: arn, label: name, ...(description === '' ? {} : { description }) };
    },
  };
}

/** What the role field shows beside a role's name: its ARN, and its description when it has one. */
export function describeRole(role: RoleChoice): { description: string } {
  return { description: role.description === undefined ? role.arn : `${role.arn} · ${role.description}` };
}
