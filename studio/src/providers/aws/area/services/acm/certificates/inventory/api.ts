import {
  SearchCertificatesCommand,
  type CertificateSearchResult,
  type CertificateSummary,
  type ListCertificatesCommandInput,
  type SearchCertificatesCommandInput,
  type X509AttributeFilter,
} from '@aws-sdk/client-acm';

import { sendRequest } from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';

export const SEARCH_CERTIFICATES = 'SearchCertificates';

const PAGE_SIZE = 10;

export type SearchMode = 'common-name' | 'alternative-name';

export interface CertificateSearch {
  mode: SearchMode;
  text: string;
}

/** What the inventory shows of a certificate, each value as the emulator returned it. */
export interface CertificateRow {
  arn: string | undefined;
  domainName: string | undefined;
  status: string | undefined;
  type: string | undefined;
  keyAlgorithm: string | undefined;
  inUse: boolean | undefined;
  exportOption: string | undefined;
  exported: boolean | undefined;
  expires: Date | undefined;
}

/** `Includes` stays empty: without it the emulator returns only some key types. */
export function inventoryInput(token: string | undefined): ListCertificatesCommandInput {
  return { Includes: {}, MaxItems: PAGE_SIZE, ...(token === undefined ? {} : { NextToken: token }) };
}

function attributeFilter({ mode, text }: CertificateSearch): X509AttributeFilter {
  return mode === 'common-name'
    ? { Subject: { CommonName: { Value: text, ComparisonOperator: 'CONTAINS' } } }
    : { SubjectAlternativeName: { DnsName: { Value: text, ComparisonOperator: 'EQUALS' } } };
}

export function searchInput(search: CertificateSearch, token: string | undefined): SearchCertificatesCommandInput {
  return {
    FilterStatement: { Filter: { X509AttributeFilter: attributeFilter(search) } },
    MaxResults: PAGE_SIZE,
    ...(token === undefined ? {} : { NextToken: token }),
  };
}

export function searchCertificates(endpoint: string, input: SearchCertificatesCommandInput, signal: AbortSignal) {
  const command = new SearchCertificatesCommand(input);
  return sendRequest(SEARCH_CERTIFICATES, (abortSignal) => acmClient(endpoint).send(command, { abortSignal }), signal);
}

export function inventoryRow(summary: CertificateSummary): CertificateRow {
  return {
    arn: summary.CertificateArn,
    domainName: summary.DomainName,
    status: summary.Status,
    type: summary.Type,
    keyAlgorithm: summary.KeyAlgorithm,
    inUse: summary.InUse,
    exportOption: summary.ExportOption,
    exported: summary.Exported,
    expires: summary.NotAfter,
  };
}

export function searchRow({
  CertificateArn,
  X509Attributes,
  CertificateMetadata,
}: CertificateSearchResult): CertificateRow {
  const metadata = CertificateMetadata?.AcmCertificateMetadata;
  return {
    arn: CertificateArn,
    domainName: X509Attributes?.Subject?.CommonName,
    status: metadata?.Status,
    type: metadata?.Type,
    keyAlgorithm: X509Attributes?.KeyAlgorithm,
    inUse: metadata?.InUse,
    exportOption: metadata?.ExportOption,
    exported: metadata?.Exported,
    expires: X509Attributes?.NotAfter,
  };
}
