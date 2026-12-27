import SpaceBetween from '@cloudscape-design/components/space-between';

import { partOf, type GroupProps } from '../common/contract';
import { FixedField, NumberField, TextField } from '../common/controls';
import { DeliveryFields } from './delivery-fields';
import { FieldGroup, SecretField } from './parts';
import {
  HEC_ENDPOINT_TYPES,
  HEC_TEXT_GUIDANCE,
  HEC_TIMEOUT_LIMITS,
  SPLUNK_BACKUP,
  SPLUNK_BUFFERING,
  type SplunkDraft,
} from './splunk';
import { setterOf } from './texts';

export function SplunkFields({ path, start, draft, onChange }: GroupProps<SplunkDraft>) {
  return (
    <SpaceBetween size="l">
      <FieldGroup title="HTTP Event Collector (HEC)">
        <TextField
          path={`${path}.HECEndpoint`}
          label="HEC endpoint"
          constraint={HEC_TEXT_GUIDANCE}
          value={draft.HECEndpoint}
          onChange={setterOf(onChange, 'HECEndpoint')}
        />
        <FixedField
          path={`${path}.HECEndpointType`}
          label="HEC endpoint type"
          options={HEC_ENDPOINT_TYPES}
          start={start.HECEndpointType}
          value={draft.HECEndpointType}
          required
          onChange={setterOf(onChange, 'HECEndpointType')}
        />
        <SecretField
          path={`${path}.HECToken`}
          label="HEC token - optional"
          description="Use a test value, or name a secret under Secrets Manager instead."
          constraint={HEC_TEXT_GUIDANCE}
          thing="token"
          value={draft.HECToken}
          onChange={setterOf(onChange, 'HECToken')}
        />
        <NumberField
          path={`${path}.HECAcknowledgmentTimeoutInSeconds`}
          label="HEC acknowledgment timeout in seconds"
          limits={HEC_TIMEOUT_LIMITS}
          value={draft.HECAcknowledgmentTimeoutInSeconds}
          onChange={setterOf(onChange, 'HECAcknowledgmentTimeoutInSeconds')}
        />
      </FieldGroup>
      <DeliveryFields
        path={path}
        destination="Splunk"
        start={start.delivery}
        draft={draft.delivery}
        onChange={partOf(onChange, 'delivery')}
        modes={SPLUNK_BACKUP}
        buffering={SPLUNK_BUFFERING}
      />
    </SpaceBetween>
  );
}
