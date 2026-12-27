import {
  ContentEncoding,
  type HttpEndpointCommonAttribute,
  type HttpEndpointConfiguration,
  type HttpEndpointDestinationConfiguration,
  type HttpEndpointDestinationDescription,
  type HttpEndpointDestinationUpdate,
  type HttpEndpointRequestConfiguration,
  type HttpEndpointS3BackupMode,
} from '@aws-sdk/client-firehose';

import { errorsOf, groupInput, under, type FieldErrors } from '../common/contract';
import { BUFFERING_LIMITS } from '../common/groups';
import { fixedOptions } from '../common/options';
import {
  backupModes,
  deliveryConfiguration,
  deliveryDraft,
  deliveryErrors,
  deliveryUpdate,
  membersChanged,
  membersSet,
  updateOf,
  type DeliveryDraft,
} from './delivery';
import { replacedText, spacesAlone, textError } from './texts';

// The HTTP endpoint destination. An edit that changes the URL or the name replaces the endpoint with its key, which no
// read returns, so the draft then asks for a decision about the key (`KeyDecision`) that no default answers. A form
// that saves an edit asks `losesKey(draft, start)` once `httpErrors` is empty; while it is true, the save waits for the
// answer of `KeyLossDialog` (http-fields.tsx). Its Cancel changes nothing.

export const HTTP_BUFFERING = BUFFERING_LIMITS.httpEndpoint;
export const HTTP_BACKUP = backupModes('FailedDataOnly', 'AllData', { permanent: false });

export const CONTENT_ENCODINGS = fixedOptions<ContentEncoding>({
  [ContentEncoding.NONE]: 'Asks for request bodies without compression.',
  [ContentEncoding.GZIP]: 'Asks for request bodies compressed with GZIP.',
});

/** `enter` sends the key typed for this replacement, `omit` sends none. */
export type KeyDecision = 'enter' | 'omit';

export interface EndpointDraft {
  Url: string;
  Name: string;
  /** Only ever what the developer typed here, never something read. */
  AccessKey: string;
  decision: KeyDecision | undefined;
}

/** A row's identity on the page, whatever its place in the list. */
export interface AttributeDraft {
  id: string;
  AttributeName: string;
  AttributeValue: string;
  /** The row as the stream returned it; absent for an added one. */
  start?: HttpEndpointCommonAttribute;
}

export interface RequestDraft {
  ContentEncoding: ContentEncoding | undefined;
  CommonAttributes: readonly AttributeDraft[];
}

export interface HttpDraft {
  /** The stream exists already: its endpoint is replaced, not made. */
  stored: boolean;
  EndpointConfiguration: EndpointDraft;
  RequestConfiguration: RequestDraft;
  RoleARN: string | undefined;
  delivery: DeliveryDraft<HttpEndpointS3BackupMode>;
}

export function httpDraft(held?: HttpEndpointDestinationDescription): HttpDraft {
  return {
    stored: held !== undefined,
    EndpointConfiguration: {
      Url: held?.EndpointConfiguration?.Url ?? '',
      Name: held?.EndpointConfiguration?.Name ?? '',
      AccessKey: '',
      decision: undefined,
    },
    RequestConfiguration: {
      ContentEncoding: held?.RequestConfiguration?.ContentEncoding,
      CommonAttributes: (held?.RequestConfiguration?.CommonAttributes ?? []).map((attribute, index) => ({
        id: `held-${String(index)}`,
        AttributeName: attribute.AttributeName ?? '',
        AttributeValue: attribute.AttributeValue ?? '',
        start: attribute,
      })),
    },
    RoleARN: held?.RoleARN,
    delivery: deliveryDraft(held),
  };
}

let added = 0;

export function newAttribute(): AttributeDraft {
  return { id: `added-${String((added += 1))}`, AttributeName: '', AttributeValue: '' };
}

type Endpoint = Pick<EndpointDraft, 'Url' | 'Name'>;

function sameEndpoint(one: Endpoint, other: Endpoint): boolean {
  return one.Url === other.Url && one.Name === other.Name;
}

/** Whether an edit replaces the endpoint, and so asks for a decision about its key. */
export function replacesEndpoint({ stored, EndpointConfiguration }: HttpDraft, start: HttpDraft): boolean {
  return stored && !sameEndpoint(EndpointConfiguration, start.EndpointConfiguration);
}

/** Whether saving leaves the stream without its endpoint key, which the developer has to confirm. */
export function losesKey(draft: HttpDraft, start: HttpDraft): boolean {
  return replacesEndpoint(draft, start) && draft.EndpointConfiguration.decision === 'omit';
}

/** The draft with another URL or name. An edit back at its start replaces nothing: key and decision are dropped. */
export function withEndpoint(draft: HttpDraft, start: HttpDraft, change: Partial<Endpoint>): HttpDraft {
  const next = { ...draft.EndpointConfiguration, ...change };
  const restored = draft.stored && sameEndpoint(next, start.EndpointConfiguration);
  return { ...draft, EndpointConfiguration: restored ? start.EndpointConfiguration : next };
}

/** The draft with a decision about the key. A key typed before does not outlive the choice to send none. */
export function withDecision(draft: HttpDraft, decision: KeyDecision): HttpDraft {
  const { EndpointConfiguration } = draft;
  const AccessKey = decision === 'omit' ? '' : EndpointConfiguration.AccessKey;
  return { ...draft, EndpointConfiguration: { ...EndpointConfiguration, AccessKey, decision } };
}

const MAX_URL = 1000;
const MAX_NAME = 256;
const MAX_KEY = 4096;
const MAX_VALUE = 1024;
export const MAX_ATTRIBUTES = 50;

export const URL_GUIDANCE = `Use an HTTPS URL. Up to ${String(MAX_URL)} characters.`;
export const NAME_GUIDANCE = `1–${String(MAX_NAME)} characters, not spaces alone.`;
export const KEY_GUIDANCE = `Up to ${String(MAX_KEY)} characters.`;
export const ATTRIBUTES_GUIDANCE = `Up to ${String(MAX_ATTRIBUTES)} attributes. A name takes 1–${String(MAX_NAME)} characters, not spaces alone, a value up to ${String(MAX_VALUE)}.`;

function endpointErrors(draft: HttpDraft, start: HttpDraft): FieldErrors {
  const { Url, Name, AccessKey, decision } = draft.EndpointConfiguration;
  const replaces = replacesEndpoint(draft, start);
  return errorsOf({
    Url: textError(Url, start.EndpointConfiguration.Url, draft.stored, {
      missing: 'Enter a URL.',
      max: MAX_URL,
      invalid: (text) => (/^https:\/\/\S/.test(text) ? undefined : 'Use an HTTPS URL.'),
    }),
    Name: textError(Name, start.EndpointConfiguration.Name, draft.stored, { max: MAX_NAME, invalid: spacesAlone }),
    decision: replaces && decision === undefined ? 'Choose whether to enter a key.' : undefined,
    AccessKey: textError(AccessKey, '', false, {
      missing: replaces && decision === 'enter' ? 'Enter a key.' : undefined,
      max: MAX_KEY,
    }),
  });
}

function attributesErrors(rows: readonly AttributeDraft[]): FieldErrors {
  return Object.assign(
    {},
    ...rows.map(({ AttributeName, AttributeValue, start }, index) => {
      const stored = start !== undefined;
      return errorsOf({
        [`CommonAttributes.${String(index)}.AttributeName`]: textError(
          AttributeName,
          start?.AttributeName ?? '',
          stored,
          { missing: 'Enter a name.', max: MAX_NAME, invalid: spacesAlone },
        ),
        [`CommonAttributes.${String(index)}.AttributeValue`]: textError(
          AttributeValue,
          start?.AttributeValue ?? '',
          stored,
          { max: MAX_VALUE },
        ),
      });
    }),
  ) as FieldErrors;
}

export function httpErrors(draft: HttpDraft, start: HttpDraft): FieldErrors {
  return {
    ...under('EndpointConfiguration', endpointErrors(draft, start)),
    ...under('RequestConfiguration', attributesErrors(draft.RequestConfiguration.CommonAttributes)),
    ...deliveryErrors(draft.delivery, start.delivery, HTTP_BUFFERING),
  };
}

/** The endpoint whole, as the emulator takes it: what is left out here is gone from the stream. */
function endpointInput(
  { Url, Name, AccessKey }: EndpointDraft,
  held: HttpEndpointDestinationDescription | undefined,
): HttpEndpointConfiguration {
  const name = replacedText(Name, held?.EndpointConfiguration?.Name);
  return { Url, ...(name !== undefined && { Name: name }), ...(AccessKey !== '' && { AccessKey }) };
}

function requestInput(
  { ContentEncoding: encoding, CommonAttributes }: RequestDraft,
  held: HttpEndpointRequestConfiguration | undefined,
): HttpEndpointRequestConfiguration | undefined {
  const none = CommonAttributes.length === 0 && held?.CommonAttributes === undefined;
  return groupInput(held, {
    ContentEncoding: encoding,
    CommonAttributes: none
      ? undefined
      : CommonAttributes.map(({ AttributeName, AttributeValue }) => ({ AttributeName, AttributeValue })),
  });
}

export function httpConfiguration(draft: HttpDraft): HttpEndpointDestinationConfiguration {
  return {
    EndpointConfiguration: endpointInput(draft.EndpointConfiguration, undefined),
    ...membersSet({
      RequestConfiguration: requestInput(draft.RequestConfiguration, undefined),
      RoleARN: draft.RoleARN,
    }),
    ...deliveryConfiguration(draft.delivery),
  };
}

/** What differs, or `undefined`. The endpoint goes only when it is replaced: without its key it would lose it. */
export function httpUpdate(
  draft: HttpDraft,
  held: HttpEndpointDestinationDescription,
): HttpEndpointDestinationUpdate | undefined {
  return updateOf<HttpEndpointDestinationUpdate>({
    ...(replacesEndpoint(draft, httpDraft(held)) && {
      EndpointConfiguration: endpointInput(draft.EndpointConfiguration, held),
    }),
    ...membersChanged(
      {
        RequestConfiguration: requestInput(draft.RequestConfiguration, held.RequestConfiguration),
        RoleARN: draft.RoleARN,
      },
      held,
    ),
    ...deliveryUpdate(draft.delivery, held),
  });
}
