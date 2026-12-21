import { ListConfigurationSetsCommand } from '@aws-sdk/client-sesv2';

import { sendRequest } from '../../../../../lib/aws/request';
import type { ChoiceSource } from '../../components/use-paged-choices';
import type { TokenPage } from '../../components/use-token-listing';
import { sesClient } from './api';

export const LIST_CONFIGURATION_SETS = 'ListConfigurationSets';

export async function listConfigurationSets(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<string>> {
  const command = new ListConfigurationSetsCommand({
    PageSize: 25,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    LIST_CONFIGURATION_SETS,
    (abortSignal) => sesClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: answer.ConfigurationSets ?? [],
    ...(answer.NextToken === undefined ? {} : { next: answer.NextToken }),
  };
}

export function configurationSetChoices(endpoint: string | undefined): ChoiceSource<string> {
  return {
    key: ['aws', 'ses', 'configuration-sets'],
    endpoint,
    operation: LIST_CONFIGURATION_SETS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listConfigurationSets(at, token, signal),
    optionOf: (name) => ({ value: name, label: name }),
  };
}
