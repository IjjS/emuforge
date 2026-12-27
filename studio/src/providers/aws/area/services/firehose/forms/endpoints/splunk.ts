import {
  HECEndpointType,
  type SplunkDestinationConfiguration,
  type SplunkDestinationDescription,
  type SplunkDestinationUpdate,
  type SplunkS3BackupMode,
} from '@aws-sdk/client-firehose';

import {
  errorsOf,
  numberError,
  numberInput,
  numberText,
  textInput,
  type FieldErrors,
  type NumberLimits,
} from '../common/contract';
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
import { textError } from './texts';

export const SPLUNK_BUFFERING = BUFFERING_LIMITS.splunk;
export const SPLUNK_BACKUP = backupModes('FailedEventsOnly', 'AllEvents', { permanent: true });

export const HEC_ENDPOINT_TYPES = fixedOptions<HECEndpointType>({
  [HECEndpointType.Raw]: 'Asks for the records to go to the collector as they are.',
  [HECEndpointType.Event]: 'Asks for the records to go to the collector as events in its own format.',
});

export const HEC_TIMEOUT_LIMITS: NumberLimits = { min: 180, max: 600, unit: 'seconds' };

export interface SplunkDraft {
  stored: boolean;
  HECEndpoint: string;
  HECEndpointType: HECEndpointType | undefined;
  /** Unlike the other secrets of a destination, one that a read returns. */
  HECToken: string;
  HECAcknowledgmentTimeoutInSeconds: string;
  delivery: DeliveryDraft<SplunkS3BackupMode>;
}

export function splunkDraft(held?: SplunkDestinationDescription): SplunkDraft {
  return {
    stored: held !== undefined,
    HECEndpoint: held?.HECEndpoint ?? '',
    HECEndpointType: held?.HECEndpointType,
    HECToken: held?.HECToken ?? '',
    HECAcknowledgmentTimeoutInSeconds: numberText(held?.HECAcknowledgmentTimeoutInSeconds),
    delivery: deliveryDraft(held),
  };
}

const MAX_TEXT = 2048;
export const HEC_TEXT_GUIDANCE = `Up to ${String(MAX_TEXT)} characters.`;

export function splunkErrors(draft: SplunkDraft, start: SplunkDraft): FieldErrors {
  return {
    ...errorsOf({
      HECEndpoint: textError(draft.HECEndpoint, start.HECEndpoint, draft.stored, {
        missing: 'Enter an endpoint.',
        max: MAX_TEXT,
      }),
      HECEndpointType: draft.HECEndpointType === undefined ? 'Choose an endpoint type.' : undefined,
      HECToken: textError(draft.HECToken, start.HECToken, draft.stored, { max: MAX_TEXT }),
      HECAcknowledgmentTimeoutInSeconds: numberError(
        draft.HECAcknowledgmentTimeoutInSeconds,
        start.HECAcknowledgmentTimeoutInSeconds,
        HEC_TIMEOUT_LIMITS,
      ),
    }),
    ...deliveryErrors(draft.delivery, start.delivery, SPLUNK_BUFFERING),
  };
}

function splunkMembers(draft: SplunkDraft, held: SplunkDestinationDescription | undefined) {
  return {
    HECEndpoint: textInput(draft.HECEndpoint, held?.HECEndpoint),
    HECEndpointType: draft.HECEndpointType,
    HECToken: textInput(draft.HECToken, held?.HECToken),
    HECAcknowledgmentTimeoutInSeconds: numberInput(draft.HECAcknowledgmentTimeoutInSeconds),
  };
}

export function splunkConfiguration(draft: SplunkDraft): SplunkDestinationConfiguration {
  const { HECEndpoint, HECEndpointType: kind, ...others } = splunkMembers(draft, undefined);
  return { HECEndpoint, HECEndpointType: kind, ...membersSet(others), ...deliveryConfiguration(draft.delivery) };
}

export function splunkUpdate(
  draft: SplunkDraft,
  held: SplunkDestinationDescription,
): SplunkDestinationUpdate | undefined {
  return updateOf<SplunkDestinationUpdate>({
    ...membersChanged(splunkMembers(draft, held), held),
    ...deliveryUpdate(draft.delivery, held),
  });
}
