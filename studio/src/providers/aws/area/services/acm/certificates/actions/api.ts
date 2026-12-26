import {
  AddTagsToCertificateCommand,
  DeleteCertificateCommand,
  ExportCertificateCommand,
  GetAccountConfigurationCommand,
  PutAccountConfigurationCommand,
  RemoveTagsFromCertificateCommand,
  RenewCertificateCommand,
  ResendValidationEmailCommand,
  RevokeCertificateCommand,
  UpdateCertificateOptionsCommand,
  type CertificateOptions,
  type RevocationReason,
} from '@aws-sdk/client-acm';

import {
  refusalMessage,
  RequestError,
  sendRequest,
  UNREADABLE_ANSWER,
  type RequestFailure,
} from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { ChangedTag } from '../../shared/tags/changes';
import { echoesSecret } from '../obtain/secret-echo';

export const ACTION_OPERATIONS = {
  options: 'UpdateCertificateOptions',
  addTags: 'AddTagsToCertificate',
  removeTags: 'RemoveTagsFromCertificate',
  resend: 'ResendValidationEmail',
  export: 'ExportCertificate',
  renew: 'RenewCertificate',
  revoke: 'RevokeCertificate',
  delete: 'DeleteCertificate',
  readAccount: 'GetAccountConfiguration',
  saveAccount: 'PutAccountConfiguration',
} as const;

export const PASSPHRASE_WITHHELD = 'Studio left out the returned reason because it repeated the passphrase.';

/** The options that can change after a request. A member left out keeps what the certificate has. */
export type OptionChanges = Pick<CertificateOptions, 'CertificateTransparencyLoggingPreference' | 'ValidationMethod'>;

export interface ExportedCertificate {
  certificate: string | undefined;
  chain: string | undefined;
  /** Encrypted with the passphrase of the export. */
  privateKey: string | undefined;
}

export async function updateCertificateOptions(
  endpoint: string,
  arn: string,
  changes: OptionChanges,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateCertificateOptionsCommand({ CertificateArn: arn, Options: { ...changes } });
  await sendRequest(
    ACTION_OPERATIONS.options,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function addTagsToCertificate(
  endpoint: string,
  arn: string,
  tags: readonly ChangedTag[],
  signal: AbortSignal,
): Promise<void> {
  const command = new AddTagsToCertificateCommand({
    CertificateArn: arn,
    Tags: tags.map(({ key, value }) => ({ Key: key, ...(value !== undefined && { Value: value }) })),
  });
  await sendRequest(
    ACTION_OPERATIONS.addTags,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

/** Remove one tag by its key alone: a value that does not match makes the emulator skip the removal silently. */
export async function removeTagsFromCertificate(
  endpoint: string,
  arn: string,
  key: string,
  signal: AbortSignal,
): Promise<void> {
  const command = new RemoveTagsFromCertificateCommand({ CertificateArn: arn, Tags: [{ Key: key }] });
  await sendRequest(
    ACTION_OPERATIONS.removeTags,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function resendValidationEmail(
  endpoint: string,
  arn: string,
  domain: string,
  validationDomain: string,
  signal: AbortSignal,
): Promise<void> {
  const command = new ResendValidationEmailCommand({
    CertificateArn: arn,
    Domain: domain,
    ValidationDomain: validationDomain,
  });
  await sendRequest(
    ACTION_OPERATIONS.resend,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

/** The UTF-8 bytes as this realm's `Uint8Array`, the only one the SDK sends as a blob. */
export function passphraseBytes(passphrase: string): Uint8Array {
  return Uint8Array.from(new TextEncoder().encode(passphrase));
}

/**
 * Whether `text` gives the passphrase back. `echoesSecret` leaves white space out, so a passphrase of white space
 * alone is found by the comparisons here.
 */
function echoesPassphrase(text: string, passphrase: string): boolean {
  if (passphrase === '') return false;
  const bytes = passphraseBytes(passphrase);
  const base64 = btoa(String.fromCharCode(...bytes)).replace(/=+$/, '');
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return (
    text.includes(passphrase) ||
    text.includes(base64) ||
    text.toLowerCase().includes(hex) ||
    echoesSecret(text, passphrase)
  );
}

/** The failure, with its code and its message each replaced when it gives the passphrase back. */
function withoutPassphrase(failure: RequestFailure, passphrase: string): RequestFailure {
  if (failure.kind === 'other' && echoesPassphrase(failure.code, passphrase)) {
    const message = refusalMessage(failure);
    const kept = message !== undefined && !echoesPassphrase(message, passphrase);
    return { ...failure, code: 'Refused', message: kept ? message : PASSPHRASE_WITHHELD };
  }
  if (!('message' in failure) || !echoesPassphrase(failure.message ?? '', passphrase)) return failure;
  return { ...failure, message: PASSPHRASE_WITHHELD };
}

/** Export the certificate with its encrypted private key. No failure it throws holds the passphrase. */
export async function exportCertificate(
  endpoint: string,
  arn: string,
  passphrase: string,
  signal: AbortSignal,
): Promise<ExportedCertificate> {
  const command = new ExportCertificateCommand({ CertificateArn: arn, Passphrase: passphraseBytes(passphrase) });
  try {
    const answer = await sendRequest(
      ACTION_OPERATIONS.export,
      (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    return { certificate: answer.Certificate, chain: answer.CertificateChain, privateKey: answer.PrivateKey };
  } catch (error) {
    throw error instanceof RequestError ? new RequestError(withoutPassphrase(error.failure, passphrase)) : error;
  }
}

/** Ask for a renewal. The answer accepts the request; it says nothing of a renewed certificate. */
export async function renewCertificate(endpoint: string, arn: string, signal: AbortSignal): Promise<void> {
  const command = new RenewCertificateCommand({ CertificateArn: arn });
  await sendRequest(
    ACTION_OPERATIONS.renew,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

/** Revoke the certificate and return the ARN the emulator gave back. */
export async function revokeCertificate(
  endpoint: string,
  arn: string,
  reason: RevocationReason,
  signal: AbortSignal,
): Promise<string> {
  const command = new RevokeCertificateCommand({ CertificateArn: arn, RevocationReason: reason });
  const { CertificateArn: revoked } = await sendRequest(
    ACTION_OPERATIONS.revoke,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (!revoked) throw new RequestError({ kind: 'other', operation: ACTION_OPERATIONS.revoke, code: UNREADABLE_ANSWER });
  return revoked;
}

export async function deleteCertificate(endpoint: string, arn: string, signal: AbortSignal): Promise<void> {
  const command = new DeleteCertificateCommand({ CertificateArn: arn });
  await sendRequest(
    ACTION_OPERATIONS.delete,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export interface AccountConfiguration {
  daysBeforeExpiry: number | undefined;
}

export async function getAccountConfiguration(endpoint: string, signal: AbortSignal): Promise<AccountConfiguration> {
  const command = new GetAccountConfigurationCommand({});
  const { ExpiryEvents: events } = await sendRequest(
    ACTION_OPERATIONS.readAccount,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return { daysBeforeExpiry: events?.DaysBeforeExpiry };
}

export async function putAccountConfiguration(
  endpoint: string,
  daysBeforeExpiry: number,
  idempotencyToken: string,
  signal: AbortSignal,
): Promise<void> {
  const command = new PutAccountConfigurationCommand({
    ExpiryEvents: { DaysBeforeExpiry: daysBeforeExpiry },
    IdempotencyToken: idempotencyToken,
  });
  await sendRequest(
    ACTION_OPERATIONS.saveAccount,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
