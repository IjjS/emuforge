import {
  CreateAcmeDomainValidationCommand,
  DeleteAcmeDomainValidationCommand,
  DescribeAcmeDomainValidationCommand,
  ListAcmeDomainValidationsCommand,
  UpdateAcmeDomainValidationCommand,
  type AcmeDomainValidation,
  type AcmeDomainValidationSummary,
  type DnsPrevalidationOptions,
} from '@aws-sdk/client-acm';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { TokenPage } from '../../../../components/use-token-listing';
import type { ChangedTag } from '../../shared/tags/changes';
import { isAcmeResourceMissing } from '../shared/missing';
import { tagInput } from '../shared/tags-api';

export const VALIDATION_OPERATIONS = {
  list: 'ListAcmeDomainValidations',
  describe: 'DescribeAcmeDomainValidation',
  create: 'CreateAcmeDomainValidation',
  update: 'UpdateAcmeDomainValidation',
  delete: 'DeleteAcmeDomainValidation',
} as const;

const PAGE_SIZE = 10;

/** What the list shows of a domain validation, each value as the emulator returned it. */
export interface ValidationRow {
  arn: string | undefined;
  endpointArn: string | undefined;
  domain: string | undefined;
  status: string | undefined;
  type: string | undefined;
}

export type ValidationRead = { found: false } | { found: true; validation: AcmeDomainValidation };

/** What a new domain validation is made with. An empty list of tags is left out. */
export interface NewValidation {
  domain: string;
  /** Sent even when it is empty, which the emulator accepts. */
  dns: DnsPrevalidationOptions;
  tags: readonly ChangedTag[];
}

function validationRow(summary: AcmeDomainValidationSummary): ValidationRow {
  return {
    arn: summary.AcmeDomainValidationArn,
    endpointArn: summary.AcmeEndpointArn,
    domain: summary.DomainName,
    status: summary.Status,
    type: summary.PrevalidationType,
  };
}

export async function listAcmeDomainValidations(
  endpoint: string,
  endpointArn: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = PAGE_SIZE,
): Promise<TokenPage<ValidationRow>> {
  const command = new ListAcmeDomainValidationsCommand({
    AcmeEndpointArn: endpointArn,
    MaxResults: pageSize,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    VALIDATION_OPERATIONS.list,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.AcmeDomainValidations ?? []).map(validationRow),
    ...(answer.NextToken ? { next: answer.NextToken } : {}),
  };
}

export async function describeAcmeDomainValidation(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<ValidationRead> {
  const operation = VALIDATION_OPERATIONS.describe;
  const command = new DescribeAcmeDomainValidationCommand({ AcmeDomainValidationArn: arn });
  try {
    const { AcmeDomainValidation: validation } = await sendRequest(
      operation,
      (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (validation === undefined) throw new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER });
    return { found: true, validation };
  } catch (error) {
    if (isAcmeResourceMissing(error)) return { found: false };
    throw error;
  }
}

/** Create a domain validation for an endpoint and return its ARN. */
export async function createAcmeDomainValidation(
  endpoint: string,
  endpointArn: string,
  { domain, dns, tags }: NewValidation,
  idempotencyToken: string,
  signal: AbortSignal,
): Promise<string> {
  const operation = VALIDATION_OPERATIONS.create;
  const command = new CreateAcmeDomainValidationCommand({
    AcmeEndpointArn: endpointArn,
    DomainName: domain,
    PrevalidationOptions: { DnsPrevalidation: dns },
    IdempotencyToken: idempotencyToken,
    ...(tags.length > 0 && { Tags: tagInput(tags) }),
  });
  const { AcmeDomainValidationArn: arn } = await sendRequest(
    operation,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (!arn) throw new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER });
  return arn;
}

/** Replace all DNS settings of a domain validation. The emulator clears whatever `dns` leaves out. */
export async function updateAcmeDomainValidation(
  endpoint: string,
  arn: string,
  dns: DnsPrevalidationOptions,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateAcmeDomainValidationCommand({
    AcmeDomainValidationArn: arn,
    PrevalidationOptions: { DnsPrevalidation: dns },
  });
  await sendRequest(
    VALIDATION_OPERATIONS.update,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function deleteAcmeDomainValidation(endpoint: string, arn: string, signal: AbortSignal): Promise<void> {
  const command = new DeleteAcmeDomainValidationCommand({ AcmeDomainValidationArn: arn });
  await sendRequest(
    VALIDATION_OPERATIONS.delete,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
