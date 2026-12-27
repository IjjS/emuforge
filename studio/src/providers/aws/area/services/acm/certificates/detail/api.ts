import {
  DescribeCertificateCommand,
  GetCertificateCommand,
  ListCertificateDomainValidationsCommand,
  ListTagsForCertificateCommand,
  type CertificateDetail,
  type DomainValidation,
  type DomainValidationSummary,
  type Tag,
  type ValidationConfiguration,
} from '@aws-sdk/client-acm';

import {
  RequestError,
  reportedServiceCode,
  sendRequest,
  UNREADABLE_ANSWER,
} from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { TokenPage } from '../../../../components/use-token-listing';

export const DETAIL_OPERATIONS = {
  describe: 'DescribeCertificate',
  validations: 'ListCertificateDomainValidations',
  body: 'GetCertificate',
  tags: 'ListTagsForCertificate',
} as const;

const VALIDATION_PAGE_SIZE = 10;

export type CertificateRead = { found: false } | { found: true; certificate: CertificateDetail };

export interface CertificateBody {
  certificate: string | undefined;
  chain: string | undefined;
}

/** One validation of one domain, whichever operation returned it. */
export interface ValidationRow {
  domainName: string | undefined;
  /** Which of the domain's configurations this is, where the answer tells them apart. */
  configuration?: 'Active' | 'Requested' | 'Active and requested';
  status: string | undefined;
  method: string | undefined;
  validationDomain: string | undefined;
  emails: readonly string[] | undefined;
  record: { name: string | undefined; type: string | undefined; value: string | undefined } | undefined;
}

export function isCertificateMissing(error: unknown): boolean {
  return error instanceof RequestError && reportedServiceCode(error.failure) === 'ResourceNotFoundException';
}

export async function describeCertificate(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<CertificateRead> {
  const command = new DescribeCertificateCommand({ CertificateArn: arn });
  try {
    const { Certificate: certificate } = await sendRequest(
      DETAIL_OPERATIONS.describe,
      (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (certificate === undefined) {
      throw new RequestError({ kind: 'other', operation: DETAIL_OPERATIONS.describe, code: UNREADABLE_ANSWER });
    }
    return { found: true, certificate };
  } catch (error) {
    if (isCertificateMissing(error)) return { found: false };
    throw error;
  }
}

function recordOf(record: DomainValidation['ResourceRecord']): ValidationRow['record'] {
  return record && { name: record.Name, type: record.Type, value: record.Value };
}

function configurationRow(
  domainName: string | undefined,
  configuration: NonNullable<ValidationRow['configuration']>,
  { ValidationStatus, ValidationMethod, ValidationChallenge: challenge }: ValidationConfiguration,
): ValidationRow {
  const email = challenge?.EmailValidationChallenge;
  return {
    domainName,
    configuration,
    status: ValidationStatus,
    method: ValidationMethod,
    validationDomain: email?.ValidationDomain,
    emails: email?.ValidationEmails,
    record: recordOf(challenge?.DnsValidationChallenge?.ResourceRecord),
  };
}

/** One row for a domain, or two while its active and requested configurations differ. */
export function validationRows({
  DomainName: domainName,
  ActiveValidationConfiguration: active,
  RequestedValidationConfiguration: requested,
}: DomainValidationSummary): ValidationRow[] {
  if (active && requested) {
    return JSON.stringify(active) === JSON.stringify(requested)
      ? [configurationRow(domainName, 'Active and requested', active)]
      : [configurationRow(domainName, 'Active', active), configurationRow(domainName, 'Requested', requested)];
  }
  if (active) return [configurationRow(domainName, 'Active', active)];
  if (requested) return [configurationRow(domainName, 'Requested', requested)];
  return [
    {
      domainName,
      status: undefined,
      method: undefined,
      validationDomain: undefined,
      emails: undefined,
      record: undefined,
    },
  ];
}

/** A validation as `DescribeCertificate` gives it, here for a renewal. */
export function describedValidationRow(validation: DomainValidation): ValidationRow {
  return {
    domainName: validation.DomainName,
    status: validation.ValidationStatus,
    method: validation.ValidationMethod,
    validationDomain: validation.ValidationDomain,
    emails: validation.ValidationEmails,
    record: recordOf(validation.ResourceRecord),
  };
}

/** The validations that carry an HTTP redirect. */
export function httpRedirects(validations: readonly DomainValidation[] | undefined): DomainValidation[] {
  return (validations ?? []).filter(({ HttpRedirect }) => HttpRedirect !== undefined);
}

export async function listCertificateDomainValidations(
  endpoint: string,
  arn: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ValidationRow>> {
  const command = new ListCertificateDomainValidationsCommand({
    CertificateArn: arn,
    MaxItems: VALIDATION_PAGE_SIZE,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    DETAIL_OPERATIONS.validations,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.DomainValidationSummaryList ?? []).flatMap(validationRows),
    ...(answer.NextToken ? { next: answer.NextToken } : {}),
  };
}

export async function getCertificate(endpoint: string, arn: string, signal: AbortSignal): Promise<CertificateBody> {
  const command = new GetCertificateCommand({ CertificateArn: arn });
  const { Certificate: certificate, CertificateChain: chain } = await sendRequest(
    DETAIL_OPERATIONS.body,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return { certificate, chain };
}

export async function listTagsForCertificate(endpoint: string, arn: string, signal: AbortSignal): Promise<Tag[]> {
  const command = new ListTagsForCertificateCommand({ CertificateArn: arn });
  const { Tags: tags } = await sendRequest(
    DETAIL_OPERATIONS.tags,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return tags ?? [];
}
