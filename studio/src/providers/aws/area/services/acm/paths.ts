import { fillPattern } from '../../screen-paths';

export const ACM_PATH = '/aws/acm';
export const CERTIFICATES_PATH = `${ACM_PATH}/certificates`;
export const CERTIFICATES_TITLE = 'Certificates';
export const CERTIFICATE_PATH = `${CERTIFICATES_PATH}/{arn}`;
export const REQUEST_CERTIFICATE_PATH = `${CERTIFICATES_PATH}/request`;
export const REQUEST_CERTIFICATE_TITLE = 'Request certificate';
export const IMPORT_CERTIFICATE_PATH = `${CERTIFICATES_PATH}/import`;
export const IMPORT_CERTIFICATE_TITLE = 'Import certificate';
export const REIMPORT_CERTIFICATE_PATH = `${CERTIFICATE_PATH}/reimport`;
export const REIMPORT_CERTIFICATE_TITLE = 'Reimport certificate';

export function certificatePath(arn: string): string {
  return fillPattern(CERTIFICATE_PATH, { arn });
}

export function reimportCertificatePath(arn: string): string {
  return fillPattern(REIMPORT_CERTIFICATE_PATH, { arn });
}

/** The part of a certificate ARN after its resource type, or the whole value when it has none. */
export function certificateId(arn: string): string {
  return arn.slice(arn.indexOf('/') + 1) || arn;
}
