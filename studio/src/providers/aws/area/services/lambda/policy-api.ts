import {
  AddPermissionCommand,
  GetFunctionCommand,
  GetPolicyCommand,
  RemovePermissionCommand,
  type AddPermissionCommandInput,
} from '@aws-sdk/client-lambda';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import { GET_FUNCTION, lambdaClient } from './api';

export const GET_POLICY = 'GetPolicy';
export const ADD_PERMISSION = 'AddPermission';
export const REMOVE_PERMISSION = 'RemovePermission';
export const UNREADABLE_POLICY = 'Studio could not read the policy document.';

type PolicyValues<T> = T | T[];
type Principal = string | Record<string, PolicyValues<string>>;
type ConditionValue = string | number | boolean | null;
type Conditions = Record<string, Record<string, PolicyValues<ConditionValue>>>;

export interface PolicyStatement {
  Sid: string;
  Effect: string;
  Principal: Principal;
  Action: PolicyValues<string>;
  Resource: PolicyValues<string>;
  Condition?: Conditions;
}

export type FunctionPolicy =
  { kind: 'absent' } | { kind: 'present'; revisionId: string | undefined; statements: PolicyStatement[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isConditionValue(value: unknown): value is ConditionValue {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

function hasValues<T>(value: unknown, isValue: (item: unknown) => item is T): value is PolicyValues<T> {
  return Array.isArray(value) ? value.every(isValue) : isValue(value);
}

function isStatement(value: unknown): value is PolicyStatement {
  if (!isRecord(value)) return false;
  const { Sid, Effect, Principal, Action, Resource, Condition } = value;
  return (
    isString(Sid) &&
    Sid.trim() !== '' &&
    isString(Effect) &&
    (isString(Principal) ||
      (isRecord(Principal) && Object.values(Principal).every((entry) => hasValues(entry, isString)))) &&
    hasValues(Action, isString) &&
    hasValues(Resource, isString) &&
    (Condition === undefined ||
      (isRecord(Condition) &&
        Object.values(Condition).every(
          (operator) =>
            isRecord(operator) && Object.values(operator).every((entry) => hasValues(entry, isConditionValue)),
        )))
  );
}

function parseStatements(policy: string | undefined): PolicyStatement[] {
  let document: unknown;
  if (policy !== undefined) {
    try {
      document = JSON.parse(policy) as unknown;
    } catch {
      // An invalid document is handled the same as an unusable statement collection.
    }
  }
  if (isRecord(document) && Array.isArray(document.Statement) && document.Statement.every(isStatement)) {
    return document.Statement;
  }
  throw new RequestError({ kind: 'other', operation: GET_POLICY, code: UNREADABLE_ANSWER, message: UNREADABLE_POLICY });
}

export async function readFunctionPolicy(endpoint: string, name: string, signal: AbortSignal): Promise<FunctionPolicy> {
  const client = lambdaClient(endpoint);
  const command = new GetPolicyCommand({ FunctionName: name });
  // Keep the HTTP status for the absence decision. The shared failure keeps the operation, code and message.
  let notFound = false;
  try {
    const { Policy, RevisionId } = await sendRequest(
      GET_POLICY,
      (abortSignal) =>
        client.send(command, { abortSignal }).catch((error: unknown) => {
          const answer = error as {
            $metadata?: { httpStatusCode?: number };
            $response?: { statusCode?: number };
          } | null;
          notFound = (answer?.$metadata?.httpStatusCode ?? answer?.$response?.statusCode) === 404;
          throw error;
        }),
      signal,
    );
    return { kind: 'present', revisionId: RevisionId, statements: parseStatements(Policy) };
  } catch (error) {
    if (
      !notFound ||
      !(error instanceof RequestError) ||
      error.failure.kind !== 'other' ||
      error.failure.code !== 'ResourceNotFoundException'
    ) {
      throw error;
    }
  }
  await sendRequest(
    GET_FUNCTION,
    (abortSignal) => client.send(new GetFunctionCommand({ FunctionName: name }), { abortSignal }),
    signal,
  );
  return { kind: 'absent' };
}

export type AddPermissionFields = Omit<AddPermissionCommandInput, 'FunctionName' | 'Qualifier' | 'RevisionId'>;

export async function addFunctionPermission(
  endpoint: string,
  name: string,
  fields: AddPermissionFields,
  revisionId: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  const client = lambdaClient(endpoint);
  const command = new AddPermissionCommand({ ...fields, FunctionName: name, RevisionId: revisionId });
  await sendRequest(ADD_PERMISSION, (abortSignal) => client.send(command, { abortSignal }), signal);
}

export async function removeFunctionPermission(
  endpoint: string,
  name: string,
  statementId: string,
  revisionId: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  const client = lambdaClient(endpoint);
  const command = new RemovePermissionCommand({ FunctionName: name, StatementId: statementId, RevisionId: revisionId });
  await sendRequest(REMOVE_PERMISSION, (abortSignal) => client.send(command, { abortSignal }), signal);
}
