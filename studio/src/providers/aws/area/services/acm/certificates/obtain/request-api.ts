import {
  RequestCertificateCommand,
  type CertificateExport,
  type CertificateManagedBy,
  type CertificateTransparencyLoggingPreference,
  type KeyAlgorithm,
  type RequestCertificateCommandInput,
  type ValidationMethod,
} from '@aws-sdk/client-acm';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { TagRow } from '../../../../lib/tag-rows';

export const REQUEST_CERTIFICATE = 'RequestCertificate';

/** What one request asks for. A member left undefined, and an empty list, is left out of the request. */
export interface CertificateRequest {
  domainName: string;
  alternativeNames: readonly string[];
  validationMethod: ValidationMethod | undefined;
  validationDomains: readonly { name: string; destination: string }[];
  keyAlgorithm: KeyAlgorithm | undefined;
  managedBy: CertificateManagedBy | undefined;
  /** Whom the certificate comes from: a private authority takes neither of the two options of a public request. */
  issuer:
    | {
        kind: 'public';
        transparency: CertificateTransparencyLoggingPreference | undefined;
        exportOption: CertificateExport | undefined;
      }
    | { kind: 'private'; authorityArn: string };
  tags: readonly TagRow[];
}

function issuerInput(issuer: CertificateRequest['issuer']): Partial<RequestCertificateCommandInput> {
  if (issuer.kind === 'private') return { CertificateAuthorityArn: issuer.authorityArn };
  const { transparency, exportOption } = issuer;
  if (transparency === undefined && exportOption === undefined) return {};
  return {
    Options: {
      ...(transparency && { CertificateTransparencyLoggingPreference: transparency }),
      ...(exportOption && { Export: exportOption }),
    },
  };
}

/** The validation method goes at the top level alone, where it decides over a nested one. */
export function requestInput(request: CertificateRequest, idempotencyToken: string): RequestCertificateCommandInput {
  const { alternativeNames, validationMethod, validationDomains, keyAlgorithm, managedBy, tags } = request;
  return {
    DomainName: request.domainName,
    IdempotencyToken: idempotencyToken,
    ...(alternativeNames.length > 0 && { SubjectAlternativeNames: [...alternativeNames] }),
    ...(validationMethod && { ValidationMethod: validationMethod }),
    ...(validationDomains.length > 0 && {
      DomainValidationOptions: validationDomains.map(({ name, destination }) => ({
        DomainName: name,
        ValidationDomain: destination,
      })),
    }),
    ...(keyAlgorithm && { KeyAlgorithm: keyAlgorithm }),
    ...issuerInput(request.issuer),
    ...(managedBy && { ManagedBy: managedBy }),
    ...(tags.length > 0 && { Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
  };
}

/** Request a certificate and return its ARN. The answer accepts the request; it says nothing of an issuance. */
export async function requestCertificate(
  endpoint: string,
  request: CertificateRequest,
  idempotencyToken: string,
  signal: AbortSignal,
): Promise<string> {
  const command = new RequestCertificateCommand(requestInput(request, idempotencyToken));
  const { CertificateArn: arn } = await sendRequest(
    REQUEST_CERTIFICATE,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (!arn) throw new RequestError({ kind: 'other', operation: REQUEST_CERTIFICATE, code: UNREADABLE_ANSWER });
  return arn;
}
