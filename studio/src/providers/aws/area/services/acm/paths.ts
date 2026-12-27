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

export const ACME_ENDPOINTS_PATH = `${ACM_PATH}/acme-endpoints`;
export const ACME_ENDPOINTS_TITLE = 'ACME endpoints';
export const CREATE_ACME_ENDPOINT_PATH = `${ACME_ENDPOINTS_PATH}/create`;
export const CREATE_ACME_ENDPOINT_TITLE = 'Create ACME endpoint';
export const ACME_ENDPOINT_PATH = `${ACME_ENDPOINTS_PATH}/{arn}`;

export function acmeEndpointPath(arn: string): string {
  return fillPattern(ACME_ENDPOINT_PATH, { arn });
}

export const ACME_VALIDATIONS_PATH = `${ACM_PATH}/acme-domain-validations`;
export const ACME_VALIDATIONS_TITLE = 'ACME domain validations';
export const CREATE_ACME_VALIDATION_PATH = `${ACME_VALIDATIONS_PATH}/create`;
export const CREATE_ACME_VALIDATION_TITLE = 'Create domain validation';
export const ACME_VALIDATION_PATH = `${ACME_VALIDATIONS_PATH}/{arn}`;

export function acmeValidationPath(arn: string): string {
  return fillPattern(ACME_VALIDATION_PATH, { arn });
}

export const ACME_BINDINGS_PATH = `${ACM_PATH}/acme-external-account-bindings`;
export const ACME_BINDINGS_TITLE = 'ACME external account bindings';
export const CREATE_ACME_BINDING_PATH = `${ACME_BINDINGS_PATH}/create`;
export const CREATE_ACME_BINDING_TITLE = 'Create external account binding';
export const ACME_BINDING_PATH = `${ACME_BINDINGS_PATH}/{arn}`;

export function acmeBindingPath(arn: string): string {
  return fillPattern(ACME_BINDING_PATH, { arn });
}

/** The part of an ARN after its resource type, or the whole value when it has none. */
function afterType(arn: string): string {
  return arn.slice(arn.indexOf('/') + 1) || arn;
}

export const certificateId = afterType;
export const acmeEndpointId = afterType;

/** The ID of a child of an endpoint, whose ARN names the endpoint first and then the child's own type and ID. */
function afterChildType(arn: string, type: string): string {
  const marker = `/${type}/`;
  const at = arn.indexOf(marker);
  return at < 0 ? afterType(arn) : arn.slice(at + marker.length) || arn;
}

export const acmeValidationId = (arn: string) => afterChildType(arn, 'acme-domain-validation');
export const acmeBindingId = (arn: string) => afterChildType(arn, 'acme-external-account-binding');
