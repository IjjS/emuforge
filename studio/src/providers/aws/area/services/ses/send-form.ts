import type { SendEmailRequest } from '@aws-sdk/client-sesv2';

import type { SenderKind } from './api';

export interface SendForm {
  localPart: string;
  to: string;
  subject: string;
  message: string;
}

export const INITIAL_SEND_FORM: SendForm = { localPart: '', to: '', subject: '', message: '' };

export function sendFormInput(
  name: string,
  kind: Exclude<SenderKind, 'unavailable'>,
  { localPart, to, subject, message }: SendForm,
): SendEmailRequest {
  return {
    FromEmailAddress: kind === 'fixed-address' ? name : `${localPart}@${name}`,
    Destination: { ToAddresses: [to] },
    Content: { Simple: { Subject: { Data: subject }, Body: { Text: { Data: message } } } },
  };
}
