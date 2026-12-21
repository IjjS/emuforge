import { AddPermissionCommand, GetFunctionCommand, GetPolicyCommand } from '@aws-sdk/client-lambda';
import { GetTopicAttributesCommand, SetTopicAttributesCommand } from '@aws-sdk/client-sns';
import { GetQueueAttributesCommand, GetQueueUrlCommand, SetQueueAttributesCommand } from '@aws-sdk/client-sqs';

import { refusalMessage, reportedServiceCode, RequestError } from '../../../../../lib/aws/request';
import { sendLambda } from '../../lib/lambda-client';
import { sendSns, sendSqs } from './clients';
import type { TargetAccessIdentity } from './target-access-identity';
import { readLogsPolicies, writeLogsPolicy } from './target-access-logs';
import type { TargetGrant } from './target-access-policy';

type LambdaGrant = Extract<TargetGrant, { kind: 'lambda' }>;
type Unavailable = { kind: 'destination-missing' } | { kind: 'unknown' };
type DocumentPolicy = {
  kind: 'document';
  policy: string | undefined;
  otherPolicies?: string[];
  write: (document: string) => Promise<unknown>;
};
type FunctionPolicy = {
  kind: 'lambda';
  policy: string | undefined;
  write: (grant: LambdaGrant) => Promise<unknown>;
};

export type DestinationPolicy = DocumentPolicy | FunctionPolicy | Unavailable;

export function serviceRefusedWith(error: unknown, ...codes: string[]): boolean {
  if (!(error instanceof RequestError) || error.failure.kind !== 'other') return false;
  const code = reportedServiceCode(error.failure);
  return code !== undefined && codes.includes(code);
}

async function readQueue(
  endpoint: string,
  { name, arn }: TargetAccessIdentity,
  signal: AbortSignal,
): Promise<DocumentPolicy | Unavailable> {
  try {
    const { QueueUrl } = await sendSqs(
      endpoint,
      'GetQueueUrl',
      (client, abortSignal) => client.send(new GetQueueUrlCommand({ QueueName: name }), { abortSignal }),
      signal,
    );
    if (!QueueUrl) return { kind: 'unknown' };
    const { Attributes } = await sendSqs(
      endpoint,
      'GetQueueAttributes',
      (client, abortSignal) =>
        client.send(new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ['QueueArn', 'Policy'] }), {
          abortSignal,
        }),
      signal,
    );
    if (Attributes?.QueueArn !== arn) return { kind: 'unknown' };
    return {
      kind: 'document',
      policy: Attributes.Policy,
      write: (Policy) =>
        sendSqs(
          endpoint,
          'SetQueueAttributes',
          (client, abortSignal) =>
            client.send(new SetQueueAttributesCommand({ QueueUrl, Attributes: { Policy } }), { abortSignal }),
          signal,
          true,
        ),
    };
  } catch (error) {
    if (serviceRefusedWith(error, 'QueueDoesNotExist', 'AWS.SimpleQueueService.NonExistentQueue')) {
      return { kind: 'destination-missing' };
    }
    throw error;
  }
}

async function readTopic(
  endpoint: string,
  { arn }: TargetAccessIdentity,
  signal: AbortSignal,
): Promise<DocumentPolicy | Unavailable> {
  try {
    const { Attributes } = await sendSns(
      endpoint,
      'GetTopicAttributes',
      (client, abortSignal) => client.send(new GetTopicAttributesCommand({ TopicArn: arn }), { abortSignal }),
      signal,
    );
    if (Attributes?.TopicArn !== arn) return { kind: 'unknown' };
    return {
      kind: 'document',
      policy: Attributes.Policy,
      write: (document) =>
        sendSns(
          endpoint,
          'SetTopicAttributes',
          (client, abortSignal) =>
            client.send(
              new SetTopicAttributesCommand({ TopicArn: arn, AttributeName: 'Policy', AttributeValue: document }),
              { abortSignal },
            ),
          signal,
          true,
        ),
    };
  } catch (error) {
    if (error instanceof RequestError && error.failure.kind === 'other') {
      const code = reportedServiceCode(error.failure);
      // The SNS SDK also synthesizes NotFoundException when an empty 404 has no Query error code.
      if (code === 'NotFound' || (code === 'NotFoundException' && refusalMessage(error.failure) !== undefined)) {
        return { kind: 'destination-missing' };
      }
    }
    throw error;
  }
}

async function checkFunction(
  endpoint: string,
  { name, arn }: TargetAccessIdentity,
  signal: AbortSignal,
): Promise<{ kind: 'found' } | Unavailable> {
  try {
    const { Configuration } = await sendLambda(
      endpoint,
      'GetFunction',
      (client, abortSignal) => client.send(new GetFunctionCommand({ FunctionName: name }), { abortSignal }),
      signal,
    );
    return { kind: Configuration?.FunctionArn === arn ? 'found' : 'unknown' };
  } catch (error) {
    if (serviceRefusedWith(error, 'ResourceNotFoundException')) return { kind: 'destination-missing' };
    throw error;
  }
}

async function readFunction(
  endpoint: string,
  identity: TargetAccessIdentity,
  signal: AbortSignal,
): Promise<FunctionPolicy | Unavailable> {
  const found = await checkFunction(endpoint, identity, signal);
  if (found.kind !== 'found') return found;
  let policy: string | undefined;
  try {
    const answer = await sendLambda(
      endpoint,
      'GetPolicy',
      (client, abortSignal) => client.send(new GetPolicyCommand({ FunctionName: identity.name }), { abortSignal }),
      signal,
    );
    if (answer.Policy === undefined) return { kind: 'unknown' };
    policy = answer.Policy;
  } catch (error) {
    if (!serviceRefusedWith(error, 'ResourceNotFoundException')) throw error;
    const confirmed = await checkFunction(endpoint, identity, signal);
    if (confirmed.kind !== 'found') return confirmed;
  }
  return {
    kind: 'lambda',
    policy,
    write: ({ statementId, action, principal, sourceArn }) =>
      sendLambda(
        endpoint,
        'AddPermission',
        (client, abortSignal) =>
          client.send(
            new AddPermissionCommand({
              FunctionName: identity.name,
              StatementId: statementId,
              Action: action,
              Principal: principal,
              SourceArn: sourceArn,
            }),
            { abortSignal },
          ),
        signal,
        true,
      ),
  };
}

export async function readDestinationPolicy(
  endpoint: string,
  identity: TargetAccessIdentity,
  signal: AbortSignal,
): Promise<DestinationPolicy> {
  switch (identity.kind) {
    case 'sqs':
      return readQueue(endpoint, identity, signal);
    case 'sns':
      return readTopic(endpoint, identity, signal);
    case 'lambda':
      return readFunction(endpoint, identity, signal);
    case 'logs': {
      const logs = await readLogsPolicies(endpoint, identity, signal);
      if (logs.kind !== 'logs') return logs;
      const { policy, otherPolicies, update } = logs;
      return {
        kind: 'document',
        policy,
        otherPolicies: update === null ? [...otherPolicies, ''] : otherPolicies,
        write: (document) => writeLogsPolicy(endpoint, identity.arn, document, update ?? undefined, signal),
      };
    }
  }
}
