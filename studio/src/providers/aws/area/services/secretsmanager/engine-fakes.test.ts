import type SelectWrapper from '@cloudscape-design/components/test-utils/dom/select';
import { waitFor } from '@testing-library/react';
import { expect } from 'vitest';

// What the emulator holds for the choice fields of the Secrets Manager screens (issue 679), answered in the form of
// each service's wire: KMS's `ListKeys`, `ListAliases` and `DescribeKey`, Lambda's `ListFunctions` and EC2's
// `DescribeRegions`. A test file's fetch stub asks `answerChoice` first; it answers only these operations.

export interface HeldKey {
  id: string;
  spec: string;
  usage: string;
  state: string;
  aliases: string[];
  description?: string;
}

export interface HeldFunction {
  name: string;
  runtime?: string;
  description?: string;
}

export interface Held {
  keys: HeldKey[];
  functions: HeldFunction[];
  regions: string[];
  /** A status a case gives an operation, by its name, in place of the emulator's answer. */
  status: Partial<Record<string, number>>;
}

export const ACCOUNT = '000000000000';

export function keyArn(id: string): string {
  return `arn:aws:kms:us-east-1:${ACCOUNT}:key/${id}`;
}

export function functionArn(name: string): string {
  return `arn:aws:lambda:us-east-1:${ACCOUNT}:function:${name}`;
}

/** The emulator's holdings of a fresh test: keys of each spec and state, two functions, and some Regions. */
export function heldChoices(): Held {
  return {
    keys: [
      { id: 'alpha', spec: 'SYMMETRIC_DEFAULT', usage: 'ENCRYPT_DECRYPT', state: 'Enabled', aliases: ['alias/alpha'] },
      { id: 'beta', spec: 'SYMMETRIC_DEFAULT', usage: 'ENCRYPT_DECRYPT', state: 'Enabled', aliases: [] },
      { id: 'rsa', spec: 'RSA_2048', usage: 'ENCRYPT_DECRYPT', state: 'Enabled', aliases: ['alias/rsa'] },
      { id: 'hmac', spec: 'HMAC_256', usage: 'GENERATE_VERIFY_MAC', state: 'Enabled', aliases: [] },
      { id: 'off', spec: 'SYMMETRIC_DEFAULT', usage: 'ENCRYPT_DECRYPT', state: 'Disabled', aliases: ['alias/off'] },
    ],
    functions: [
      { name: 'local-rotation', runtime: 'python3.12', description: 'Rotates a secret' },
      { name: 'other', runtime: 'nodejs20.x' },
    ],
    regions: ['us-east-1', 'us-west-2', 'eu-west-1', 'xx-test-1'],
    status: {},
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
}

function kms(held: Held, operation: string, body: { KeyId?: string }): Response {
  switch (operation) {
    case 'ListKeys':
      return json({ Keys: held.keys.map(({ id }) => ({ KeyId: id, KeyArn: keyArn(id) })) });
    case 'ListAliases':
      return json({
        Aliases: held.keys.flatMap(({ id, aliases }) => aliases.map((AliasName) => ({ AliasName, TargetKeyId: id }))),
      });
    case 'DescribeKey': {
      const key = held.keys.find(({ id }) => id === body.KeyId);
      return key === undefined
        ? json({ __type: 'NotFoundException', message: 'no such key' }, 400)
        : json({
            KeyMetadata: {
              KeyId: key.id,
              Arn: keyArn(key.id),
              KeyState: key.state,
              KeySpec: key.spec,
              KeyUsage: key.usage,
              KeyManager: 'CUSTOMER',
              ...(key.description === undefined ? {} : { Description: key.description }),
            },
          });
    }
    default:
      return json({ __type: 'UnknownOperation', message: operation }, 400);
  }
}

/** The answer to a request of a choice field, with the operation it was; `undefined` for any other request. */
export async function answerChoice(
  held: Held,
  request: Request,
): Promise<{ operation: string; response: Response } | undefined> {
  const url = new URL(request.url);
  const target = request.headers.get('x-amz-target');
  let operation: string | undefined;
  if (target?.startsWith('TrentService.') === true) operation = target.split('.').at(-1);
  else if (url.pathname.startsWith('/2015-03-31/functions')) operation = 'ListFunctions';
  else if (request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded') === true) {
    const action = new URLSearchParams(await request.clone().text()).get('Action');
    if (action === 'DescribeRegions') operation = action;
  }
  if (operation === undefined) return undefined;
  const status = held.status[operation];
  if (status !== undefined) return { operation, response: new Response('', { status }) };
  switch (operation) {
    case 'ListFunctions':
      return {
        operation,
        response: json({
          Functions: held.functions.map(({ name, runtime, description }) => ({
            FunctionName: name,
            FunctionArn: functionArn(name),
            ...(runtime === undefined ? {} : { Runtime: runtime }),
            ...(description === undefined ? {} : { Description: description }),
          })),
        }),
      };
    case 'DescribeRegions':
      return {
        operation,
        response: new Response(
          `<DescribeRegionsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><regionInfo>${held.regions
            .map((region) => `<item><regionName>${region}</regionName></item>`)
            .join('')}</regionInfo></DescribeRegionsResponse>`,
          { status: 200, headers: { 'content-type': 'text/xml' } },
        ),
      };
    default:
      return {
        operation,
        response: kms(held, operation, JSON.parse((await request.clone().text()) || '{}') as { KeyId?: string }),
      };
  }
}

/** Opens a choice field, waits for the option of `value` and chooses it. */
export async function choose(select: SelectWrapper, value: string): Promise<void> {
  select.openDropdown();
  await waitFor(() => expect(select.findDropdown().findOptionByValue(value)).not.toBeNull());
  select.selectOptionByValue(value);
}
