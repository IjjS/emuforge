import { fillPattern } from '../../screen-paths';

export const ACM_PATH = '/aws/acm';
export const CERTIFICATES_PATH = `${ACM_PATH}/certificates`;
export const CERTIFICATES_TITLE = 'Certificates';
export const CERTIFICATE_PATH = `${CERTIFICATES_PATH}/{arn}`;

export function certificatePath(arn: string): string {
  return fillPattern(CERTIFICATE_PATH, { arn });
}

/** The part of a certificate ARN after its resource type, or the whole value when it has none. */
export function certificateId(arn: string): string {
  return arn.slice(arn.indexOf('/') + 1) || arn;
}
