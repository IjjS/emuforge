import { ImportCertificateCommand, type CertificateDetail } from '@aws-sdk/client-acm';

import {
  refusalMessage,
  RequestError,
  sendRequest,
  UNREADABLE_ANSWER,
  type RequestFailure,
} from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { TagRow } from '../../../../lib/tag-rows';
import { echoesSecret } from './secret-echo';

export const IMPORT_CERTIFICATE = 'ImportCertificate';

export const ECHO_WITHHELD = 'Studio left out the returned reason because it repeated the private key.';

export interface CertificateBundle {
  certificate: string;
  privateKey: string;
  /** Left out of the request when blank. */
  chain: string;
}

/** A new certificate with its tags, or fresh material for the one of `arn`, which keeps the tags it has. */
export type ImportTarget = { kind: 'new'; tags: readonly TagRow[] } | { kind: 'replacement'; arn: string };

export function isImportedCertificate({ Type }: Pick<CertificateDetail, 'Type'>): boolean {
  return Type === 'IMPORTED';
}

/** The UTF-8 bytes as this realm's `Uint8Array`, the only one the SDK sends as a blob. */
function bytesOf(value: string): Uint8Array {
  return Uint8Array.from(new TextEncoder().encode(value));
}

/** The failure, with its code and its message each replaced when it gives the private key back. */
function withoutSecret(failure: RequestFailure, privateKey: string): RequestFailure {
  if (failure.kind === 'other' && echoesSecret(failure.code, privateKey)) {
    const message = refusalMessage(failure);
    const kept = message !== undefined && !echoesSecret(message, privateKey);
    return { ...failure, code: 'Refused', message: kept ? message : ECHO_WITHHELD };
  }
  if (!('message' in failure) || !echoesSecret(failure.message ?? '', privateKey)) return failure;
  return { ...failure, message: ECHO_WITHHELD };
}

/** Import a bundle and return the certificate's ARN. No failure it throws holds the private key. */
export async function importCertificate(
  endpoint: string,
  { certificate, privateKey, chain }: CertificateBundle,
  target: ImportTarget,
  signal: AbortSignal,
): Promise<string> {
  const command = new ImportCertificateCommand({
    ...(target.kind === 'replacement' && { CertificateArn: target.arn }),
    Certificate: bytesOf(certificate),
    PrivateKey: bytesOf(privateKey),
    ...(chain.trim() !== '' && { CertificateChain: bytesOf(chain) }),
    ...(target.kind === 'new' &&
      target.tags.length > 0 && { Tags: target.tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
  });
  let arn: string | undefined;
  try {
    const answer = await sendRequest(
      IMPORT_CERTIFICATE,
      (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    arn = answer.CertificateArn;
  } catch (error) {
    throw error instanceof RequestError ? new RequestError(withoutSecret(error.failure, privateKey)) : error;
  }
  if (!arn) throw new RequestError({ kind: 'other', operation: IMPORT_CERTIFICATE, code: UNREADABLE_ANSWER });
  return arn;
}
