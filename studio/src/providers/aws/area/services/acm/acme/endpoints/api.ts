import {
  CreateAcmeEndpointCommand,
  DeleteAcmeEndpointCommand,
  DescribeAcmeEndpointCommand,
  ListAcmeEndpointsCommand,
  UpdateAcmeEndpointCommand,
  type AcmeContact,
  type AcmeEndpoint,
  type AcmeEndpointSummary,
  type CertificateAuthority,
  type CreateAcmeEndpointCommandInput,
  type PublicKeyAlgorithm,
  type UpdateAcmeEndpointCommandInput,
} from '@aws-sdk/client-acm';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { TokenPage } from '../../../../components/use-token-listing';
import type { ChangedTag } from '../../shared/tags/changes';
import { isAcmeResourceMissing } from '../shared/missing';
import { tagInput } from '../shared/tags-api';

export const ENDPOINT_OPERATIONS = {
  list: 'ListAcmeEndpoints',
  describe: 'DescribeAcmeEndpoint',
  create: 'CreateAcmeEndpoint',
  update: 'UpdateAcmeEndpoint',
  delete: 'DeleteAcmeEndpoint',
} as const;

const PAGE_SIZE = 10;

/** What the list and the endpoint choice show of an endpoint, each value as the emulator returned it. */
export interface EndpointRow {
  arn: string | undefined;
  status: string | undefined;
  /** An identifier to read and copy, never an address to open. */
  url: string | undefined;
  created: Date | undefined;
}

export type EndpointRead = { found: false } | { found: true; endpoint: AcmeEndpoint };

/** What a new endpoint is made with. A contact left undefined, and an empty list of tags, is left out. */
export interface NewEndpoint {
  contact: AcmeContact | undefined;
  algorithms: readonly PublicKeyAlgorithm[];
  /** Tags of the endpoint itself. */
  endpointTags: readonly ChangedTag[];
  certificateTags: readonly ChangedTag[];
}

/** The members to change. One left undefined keeps what the endpoint has; an empty list of algorithms clears it. */
export interface EndpointChanges {
  contact?: AcmeContact | undefined;
  algorithms?: readonly PublicKeyAlgorithm[] | undefined;
}

function endpointRow(summary: AcmeEndpointSummary): EndpointRow {
  return {
    arn: summary.AcmeEndpointArn,
    status: summary.Status,
    url: summary.EndpointUrl,
    created: summary.CreatedAt,
  };
}

export async function listAcmeEndpoints(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = PAGE_SIZE,
): Promise<TokenPage<EndpointRow>> {
  const command = new ListAcmeEndpointsCommand({
    MaxResults: pageSize,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    ENDPOINT_OPERATIONS.list,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.AcmeEndpoints ?? []).map(endpointRow),
    ...(answer.NextToken ? { next: answer.NextToken } : {}),
  };
}

export async function describeAcmeEndpoint(endpoint: string, arn: string, signal: AbortSignal): Promise<EndpointRead> {
  const command = new DescribeAcmeEndpointCommand({ AcmeEndpointArn: arn });
  try {
    const { AcmeEndpoint: held } = await sendRequest(
      ENDPOINT_OPERATIONS.describe,
      (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (held === undefined) {
      throw new RequestError({ kind: 'other', operation: ENDPOINT_OPERATIONS.describe, code: UNREADABLE_ANSWER });
    }
    return { found: true, endpoint: held };
  } catch (error) {
    if (isAcmeResourceMissing(error)) return { found: false };
    throw error;
  }
}

/** The one kind of authority the API has. Without algorithms the authority is sent empty. */
function publicAuthority(algorithms: readonly PublicKeyAlgorithm[]): CertificateAuthority {
  return { PublicCertificateAuthority: algorithms.length > 0 ? { AllowedKeyAlgorithms: [...algorithms] } : {} };
}

function createEndpointInput(
  { contact, algorithms, endpointTags, certificateTags }: NewEndpoint,
  idempotencyToken: string,
): CreateAcmeEndpointCommandInput {
  return {
    AuthorizationBehavior: 'PRE_APPROVED',
    CertificateAuthority: publicAuthority(algorithms),
    IdempotencyToken: idempotencyToken,
    ...(contact && { Contact: contact }),
    ...(endpointTags.length > 0 && { Tags: tagInput(endpointTags) }),
    ...(certificateTags.length > 0 && { CertificateTags: tagInput(certificateTags) }),
  };
}

/** Create an endpoint and return its ARN. */
export async function createAcmeEndpoint(
  endpoint: string,
  created: NewEndpoint,
  idempotencyToken: string,
  signal: AbortSignal,
): Promise<string> {
  const command = new CreateAcmeEndpointCommand(createEndpointInput(created, idempotencyToken));
  const { AcmeEndpointArn: arn } = await sendRequest(
    ENDPOINT_OPERATIONS.create,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (!arn) throw new RequestError({ kind: 'other', operation: ENDPOINT_OPERATIONS.create, code: UNREADABLE_ANSWER });
  return arn;
}

function updateEndpointInput(arn: string, { contact, algorithms }: EndpointChanges): UpdateAcmeEndpointCommandInput {
  return {
    AcmeEndpointArn: arn,
    ...(contact && { Contact: contact }),
    ...(algorithms && { CertificateAuthority: publicAuthority(algorithms) }),
  };
}

export async function updateAcmeEndpoint(
  endpoint: string,
  arn: string,
  changes: EndpointChanges,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateAcmeEndpointCommand(updateEndpointInput(arn, changes));
  await sendRequest(
    ENDPOINT_OPERATIONS.update,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

/** Delete an endpoint, and with it its domain validations and external account bindings. */
export async function deleteAcmeEndpoint(endpoint: string, arn: string, signal: AbortSignal): Promise<void> {
  const command = new DeleteAcmeEndpointCommand({ AcmeEndpointArn: arn });
  await sendRequest(
    ENDPOINT_OPERATIONS.delete,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
