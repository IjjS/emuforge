import type { CertificateDetail, DomainValidation } from '@aws-sdk/client-acm';

import { isImportedCertificate } from '../obtain/import-api';
import { validationDestinations } from '../obtain/request-draft';

export type CertificateAction = 'options' | 'resend' | 'export' | 'renew' | 'revoke' | 'delete';

/** The validations of a certificate that go by email, whose email can be asked for again. */
export function emailValidations({ DomainValidationOptions }: CertificateDetail): DomainValidation[] {
  return (DomainValidationOptions ?? []).filter(({ ValidationMethod }) => ValidationMethod === 'EMAIL');
}

/** Where the email of a validation can go: the requested name, its parents, and the domain it has now. */
export function emailDestinations({ DomainName, ValidationDomain }: DomainValidation): string[] {
  return [...new Set([...validationDestinations(DomainName ?? ''), ...(ValidationDomain ? [ValidationDomain] : [])])];
}

/** What the export option of a private certificate leaves unsaid, `undefined` for any other type. */
export function exportOptionNote({ Type }: Pick<CertificateDetail, 'Type'>): string | undefined {
  return Type === 'PRIVATE' ? 'A private certificate can be exported regardless of this setting.' : undefined;
}

/**
 * Why an action cannot apply to the certificate as it was last read, or `undefined` when it can or when that is not
 * known: the emulator then decides, and its refusal is shown. A private certificate can be exported although its
 * export option reads DISABLED, but never revoked.
 */
export function whyUnavailable(action: CertificateAction, certificate: CertificateDetail): string | undefined {
  const { Status: status, Type: type, Options: options } = certificate;
  if (action === 'delete') return undefined;

  if (action === 'resend') {
    if (status !== undefined && status !== 'PENDING_VALIDATION') return 'Only for a certificate pending validation.';
    return emailValidations(certificate).length === 0
      ? 'No domain of this certificate is validated by email.'
      : undefined;
  }

  if (isImportedCertificate(certificate)) return 'Not for an imported certificate.';
  if (status !== undefined && status !== 'ISSUED') return 'Only for an issued certificate.';
  if (action === 'renew' && type === 'AMAZON_ISSUED') return 'Only for a private certificate.';
  if (action === 'revoke' && type === 'PRIVATE') return 'Only public certificates can be revoked.';
  if ((action === 'export' || action === 'revoke') && type === 'AMAZON_ISSUED' && options?.Export === 'DISABLED') {
    return 'Export was not enabled when this certificate was requested, and cannot be changed later.';
  }
  return undefined;
}
