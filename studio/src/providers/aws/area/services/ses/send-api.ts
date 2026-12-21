import { SendEmailCommand, type SendEmailRequest } from '@aws-sdk/client-sesv2';

import { sendRequest } from '../../../../../lib/aws/request';
import { sesClient } from './api';

export const SEND_EMAIL = 'SendEmail';

export function sendEmail(endpoint: string, input: SendEmailRequest, signal: AbortSignal) {
  const command = new SendEmailCommand(input);
  return sendRequest(SEND_EMAIL, (abortSignal) => sesClient(endpoint).send(command, { abortSignal }), signal);
}
