import {
  DeleteEmailIdentityCommand,
  PutEmailIdentityConfigurationSetAttributesCommand,
  PutEmailIdentityDkimAttributesCommand,
  PutEmailIdentityFeedbackAttributesCommand,
} from '@aws-sdk/client-sesv2';

import { sendRequest } from '../../../../../lib/aws/request';
import { sesClient } from './api';

export const SETTINGS_OPERATIONS = {
  feedback: 'PutEmailIdentityFeedbackAttributes',
  dkim: 'PutEmailIdentityDkimAttributes',
  configurationSet: 'PutEmailIdentityConfigurationSetAttributes',
  delete: 'DeleteEmailIdentity',
} as const;

export function putEmailIdentityFeedbackAttributes(
  endpoint: string,
  name: string,
  enabled: boolean,
  signal: AbortSignal,
) {
  const command = new PutEmailIdentityFeedbackAttributesCommand({
    EmailIdentity: name,
    EmailForwardingEnabled: enabled,
  });
  return sendRequest(
    SETTINGS_OPERATIONS.feedback,
    (abortSignal) => sesClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export function putEmailIdentityDkimAttributes(endpoint: string, name: string, enabled: boolean, signal: AbortSignal) {
  const command = new PutEmailIdentityDkimAttributesCommand({ EmailIdentity: name, SigningEnabled: enabled });
  return sendRequest(
    SETTINGS_OPERATIONS.dkim,
    (abortSignal) => sesClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export function putEmailIdentityConfigurationSetAttributes(
  endpoint: string,
  name: string,
  configurationSet: string | undefined,
  signal: AbortSignal,
) {
  const command = new PutEmailIdentityConfigurationSetAttributesCommand({
    EmailIdentity: name,
    ...(configurationSet === undefined ? {} : { ConfigurationSetName: configurationSet }),
  });
  return sendRequest(
    SETTINGS_OPERATIONS.configurationSet,
    (abortSignal) => sesClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export function deleteEmailIdentity(endpoint: string, name: string, signal: AbortSignal) {
  const command = new DeleteEmailIdentityCommand({ EmailIdentity: name });
  return sendRequest(
    SETTINGS_OPERATIONS.delete,
    (abortSignal) => sesClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
