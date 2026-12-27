import {
  CreateAcmeExternalAccountBindingCommand,
  DeleteAcmeExternalAccountBindingCommand,
  DescribeAcmeExternalAccountBindingCommand,
  GetAcmeExternalAccountBindingCredentialsCommand,
  ListAcmeExternalAccountBindingsCommand,
  RevokeAcmeExternalAccountBindingCommand,
  type AcmeExternalAccountBinding,
  type AcmeExternalAccountBindingSummary,
  type Expiration,
} from '@aws-sdk/client-acm';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { TokenPage } from '../../../../components/use-token-listing';
import type { ChangedTag } from '../../shared/tags/changes';
import { isAcmeResourceMissing } from '../shared/missing';
import { tagInput } from '../shared/tags-api';

export const BINDING_OPERATIONS = {
  list: 'ListAcmeExternalAccountBindings',
  describe: 'DescribeAcmeExternalAccountBinding',
  create: 'CreateAcmeExternalAccountBinding',
  credentials: 'GetAcmeExternalAccountBindingCredentials',
  revoke: 'RevokeAcmeExternalAccountBinding',
  delete: 'DeleteAcmeExternalAccountBinding',
} as const;

const PAGE_SIZE = 10;

/** What the list shows of a binding, each value as the emulator returned it. */
export interface BindingRow {
  arn: string | undefined;
  roleArn: string | undefined;
  expires: Date | undefined;
  revoked: Date | undefined;
}

export type BindingRead = { found: false } | { found: true; binding: AcmeExternalAccountBinding };

/** What a new binding is made with. An expiration left undefined, and an empty list of tags, is left out. */
export interface NewBinding {
  roleArn: string;
  expiration: Expiration | undefined;
  tags: readonly ChangedTag[];
}

/** Secret: for the view that asked for it alone, never for a cache, a log or a message. */
export interface BindingCredentials {
  keyId: string | undefined;
  macKey: string | undefined;
}

function bindingRow(summary: AcmeExternalAccountBindingSummary): BindingRow {
  return {
    arn: summary.AcmeExternalAccountBindingArn,
    roleArn: summary.RoleArn,
    expires: summary.ExpiresAt,
    revoked: summary.RevokedAt,
  };
}

export async function listAcmeExternalAccountBindings(
  endpoint: string,
  endpointArn: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = PAGE_SIZE,
): Promise<TokenPage<BindingRow>> {
  const command = new ListAcmeExternalAccountBindingsCommand({
    AcmeEndpointArn: endpointArn,
    MaxResults: pageSize,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    BINDING_OPERATIONS.list,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.ExternalAccountBindings ?? []).map(bindingRow),
    ...(answer.NextToken ? { next: answer.NextToken } : {}),
  };
}

export async function describeAcmeExternalAccountBinding(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<BindingRead> {
  const operation = BINDING_OPERATIONS.describe;
  const command = new DescribeAcmeExternalAccountBindingCommand({ AcmeExternalAccountBindingArn: arn });
  try {
    const { ExternalAccountBinding: binding } = await sendRequest(
      operation,
      (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (binding === undefined) throw new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER });
    return { found: true, binding };
  } catch (error) {
    if (isAcmeResourceMissing(error)) return { found: false };
    throw error;
  }
}

/** Create a binding for an endpoint and return its ARN. */
export async function createAcmeExternalAccountBinding(
  endpoint: string,
  endpointArn: string,
  { roleArn, expiration, tags }: NewBinding,
  idempotencyToken: string,
  signal: AbortSignal,
): Promise<string> {
  const operation = BINDING_OPERATIONS.create;
  const command = new CreateAcmeExternalAccountBindingCommand({
    AcmeEndpointArn: endpointArn,
    RoleArn: roleArn,
    IdempotencyToken: idempotencyToken,
    ...(expiration && { Expiration: expiration }),
    ...(tags.length > 0 && { Tags: tagInput(tags) }),
  });
  const { ExternalAccountBinding: binding } = await sendRequest(
    operation,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  const arn = binding?.AcmeExternalAccountBindingArn;
  if (!arn) throw new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER });
  return arn;
}

/** Read the secret of a binding. Only a press that asks for it may call this. */
export async function getAcmeExternalAccountBindingCredentials(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<BindingCredentials> {
  const command = new GetAcmeExternalAccountBindingCredentialsCommand({ AcmeExternalAccountBindingArn: arn });
  const { KeyId: keyId, MacKey: macKey } = await sendRequest(
    BINDING_OPERATIONS.credentials,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return { keyId, macKey };
}

export async function revokeAcmeExternalAccountBinding(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<void> {
  const command = new RevokeAcmeExternalAccountBindingCommand({ AcmeExternalAccountBindingArn: arn });
  await sendRequest(
    BINDING_OPERATIONS.revoke,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function deleteAcmeExternalAccountBinding(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<void> {
  const command = new DeleteAcmeExternalAccountBindingCommand({ AcmeExternalAccountBindingArn: arn });
  await sendRequest(
    BINDING_OPERATIONS.delete,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
