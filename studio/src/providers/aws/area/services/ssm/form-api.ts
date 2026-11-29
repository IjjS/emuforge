import { GetParameterCommand, PutParameterCommand, type PutParameterCommandInput } from '@aws-sdk/client-ssm';

import { sendRequest } from '../../../../../lib/aws/request';
import { ssmClient } from './api';

export const PUT_PARAMETER = 'PutParameter';
export const GET_PARAMETER = 'GetParameter';

export function putParameter(endpoint: string, input: PutParameterCommandInput, signal: AbortSignal) {
  return sendRequest(
    PUT_PARAMETER,
    (abortSignal) => ssmClient(endpoint).send(new PutParameterCommand(input), { abortSignal }),
    signal,
  );
}

/**
 * The value the emulator holds for a parameter now, decrypted, for a save whose "New value" was left empty. It is
 * sent back as it is read and never shown or kept in the page.
 */
export async function getParameterValue(endpoint: string, name: string, signal: AbortSignal) {
  const { Parameter } = await sendRequest(
    GET_PARAMETER,
    (abortSignal) =>
      ssmClient(endpoint).send(new GetParameterCommand({ Name: name, WithDecryption: true }), { abortSignal }),
    signal,
  );
  return Parameter?.Value;
}
