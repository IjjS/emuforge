// Resources for the shared choice checks. The browser's own page determines order and continuation.
import { randomUUID } from 'node:crypto';
import type { Request, Response } from '@playwright/test';
import { createdTopicArn, directIam, directSns, directSqs, type DirectAnswer } from './aws-clients-general';
import { expect, type Ctx } from './check';
import { startStack } from './stack';

export type Resource = { name: string; arn: string };
type QueuePage = { QueueUrls?: string[]; NextToken?: string };

async function body(answer: Promise<DirectAnswer>) {
  const result = await answer;
  if ('error' in result) throw new Error(result.error);
  expect(result.status).toBe(200);
  return result.body;
}

function tag(xml: string, key: string) {
  return new RegExp(`<${key}>([^<]*)</${key}>`).exec(xml)?.[1];
}

function role(xml: string): Resource {
  const arn = tag(xml, 'Arn');
  const name = tag(xml, 'RoleName');
  if (!arn || !name) throw new Error('Missing role identity');
  return { arn, name };
}

function rolePage(xml: string) {
  const members = tagMembers(xml);
  const token = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'Marker') : undefined;
  return { items: members.map(role), token };
}

function tagMembers(xml: string) {
  const roles = /<Roles>([\s\S]*?)<\/Roles>/.exec(xml)?.[1] ?? '';
  return [...roles.matchAll(/<member(?:\s[^>]*)?>([\s\S]*?)<\/member>/g)].map((m) => m[1]);
}

export function listing(request: Request, roles: boolean, token?: string) {
  if (request.method() !== 'POST') return false;
  if (roles) {
    const params = new URLSearchParams(request.postData() ?? '');
    return params.get('Action') === 'ListRoles' && params.get('Marker') === (token ?? null);
  }
  if (!request.headers()['x-amz-target']?.endsWith('.ListQueues')) return false;
  const params = request.postDataJSON();
  return !params.QueueNamePrefix && params.NextToken === token;
}

export async function resources(ctx: Ctx, withRoles = false) {
  const { emulatorPort: port } = await startStack(ctx);
  const prefix = 'q' + randomUUID().slice(0, 8);
  const sns = (action: string, params: Record<string, string>) => body(directSns(ctx, port, action, params));
  const iam = (action: string, params: Record<string, string>) => body(directIam(ctx, port, action, params));
  const sqs = async (action: string, params: object) =>
    JSON.parse((await body(directSqs(ctx, port, action, params))) || '{}');

  const TopicArn = createdTopicArn(await sns('CreateTopic', { Name: prefix }));
  expect(TopicArn).toBeTruthy();
  ctx.own({
    dispose: async () => {
      await sns('DeleteTopic', { TopicArn });
    },
  });
  const queues = new Map<string, Resource>();
  const roles: Resource[] = [];

  async function queue(QueueUrl: string): Promise<Resource> {
    const { Attributes } = await sqs('GetQueueAttributes', { QueueUrl, AttributeNames: ['QueueArn'] });
    const arn: string = Attributes.QueueArn;
    expect(arn).toBeTruthy();
    return { arn, name: arn.slice(arn.lastIndexOf(':') + 1) };
  }

  for (let i = 0; i < 51; i++) {
    const name = prefix + i;
    const { QueueUrl } = await sqs('CreateQueue', { QueueName: name });
    ctx.own({
      dispose: async () => {
        await sqs('DeleteQueue', { QueueUrl });
      },
    });
    const item = await queue(QueueUrl);
    expect(item.name).toBe(name);
    queues.set(QueueUrl, item);
    if (withRoles) {
      const xml = await iam('CreateRole', {
        RoleName: name,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: '2012-10-17',
          Statement: [{ Effect: 'Allow', Principal: { Service: 'sns.amazonaws.com' }, Action: 'sts:AssumeRole' }],
        }),
      });
      ctx.own({
        dispose: async () => {
          await iam('DeleteRole', { RoleName: name });
        },
      });
      roles.push(role(xml));
    }
  }
  expect(queues.size).toBe(51);

  async function urls(QueueNamePrefix: string) {
    const found: string[] = [];
    let NextToken: string | undefined;
    do {
      const result: QueuePage = await sqs('ListQueues', { QueueNamePrefix, MaxResults: 50, NextToken });
      found.push(...(result.QueueUrls ?? []));
      NextToken = result.NextToken;
    } while (NextToken);
    return found;
  }

  async function verify() {
    expect(await sns('GetTopicAttributes', { TopicArn })).toContain(TopicArn);
    expect((await urls(prefix)).sort()).toEqual([...queues.keys()].sort());
    for (const [url, item] of queues) expect(await queue(url)).toEqual(item);
    if (withRoles) {
      const found: Resource[] = [];
      let marker: string | undefined;
      do {
        const result = rolePage(await iam('ListRoles', { MaxItems: '50', ...(marker ? { Marker: marker } : {}) }));
        found.push(...result.items.filter((item) => item.name.startsWith(prefix)));
        marker = result.token;
      } while (marker);
      expect(found).toHaveLength(51);
      expect(found).toEqual(expect.arrayContaining(roles));
    }
  }

  async function read(response: Response, isRole: boolean) {
    expect(response.ok()).toBe(true);
    if (isRole) return rolePage(await response.text());
    const result: QueuePage = await response.json();
    const items: Resource[] = [];
    for (const url of result.QueueUrls ?? []) {
      if (!url.endsWith('.fifo')) items.push(queues.get(url) ?? (await queue(url)));
    }
    return { items, token: result.NextToken };
  }

  await verify();
  return { path: '/aws/sns/topics/topic/' + encodeURIComponent(TopicArn) + '/subscribe', port, verify, read, urls };
}

export type Resources = Awaited<ReturnType<typeof resources>>;
