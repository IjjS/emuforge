// Direct destination reads and fixtures shared by the EventBridge access checks.
import { strToU8, zipSync } from 'fflate';
import {
  directIam,
  directLambda,
  directLogs,
  directSns,
  directSqs,
  type DirectAnswer,
} from '../../support/aws-clients-general';
import { expect, type Ctx } from '../../support/check';
import { checkPrefix } from '../../support/service-screens';
import { loadStudio } from '../../support/studio-source';
import { waitFor } from '../../support/wait';
import { EventsSeeded, ruleDirect, targetsDirect, type DirectTarget, type SeededQueue } from './events-requests';

export const source = 'providers/aws/area/services/events';
export const principal = 'events.amazonaws.com';
export const functions = '/2015-03-31/functions';
export const classify = (ctx: Ctx) =>
  loadStudio<{
    classifyTargetAccess(rule: string, target: string): { kind: string } | undefined;
  }>(ctx, source + '/target-access-identity.ts');

function body(answer: DirectAnswer, operation: string) {
  if ('error' in answer) throw Error(operation + ': ' + answer.error);
  if (answer.status < 200 || answer.status >= 300) throw Error(operation + ': ' + answer.status + ' ' + answer.body);
  return answer.body;
}
function json(answer: DirectAnswer, operation: string) {
  return JSON.parse(body(answer, operation) || '{}');
}
function xml(text: string, tag: string): string {
  const value = text.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
  if (!value) throw Error('Missing ' + tag);
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

export function statement(Sid: string, Resource: string, Action: string | string[], rule?: string) {
  return {
    Sid,
    Effect: 'Allow',
    Principal: { Service: principal },
    Action,
    Resource,
    ...(rule ? { Condition: { ArnEquals: { 'aws:SourceArn': rule } } } : {}),
  };
}
type Statement = Record<string, unknown>;
export type Policy = { Statement: Statement[] };
export function document(...Statement: Statement[]) {
  return { Version: '2012-10-17', Statement };
}
export type Saved = { bus: string; ruleName: string; ruleArn: string; targetId: string; targetArn: string };
type LogPolicy = { policyName: string; policyDocument: string; revisionId: string; resourceArn?: string };
export type Fn = { FunctionName: string; FunctionArn: string; Runtime?: string };

export class AccessSeed {
  readonly prefix: string;
  readonly seed: EventsSeeded;
  readonly bus: string;
  readonly ruleName: string;
  readonly pattern: string;
  ruleArn!: string;
  private role?: string;
  private cleanup: Array<() => Promise<unknown>> = [];

  constructor(
    readonly ctx: Ctx,
    tag: string,
    readonly port = ctx.emulatorPort,
    standard = false,
  ) {
    this.prefix = checkPrefix(ctx, 'ea-' + tag);
    this.seed = new EventsSeeded(ctx, port, this.prefix);
    this.bus = standard ? 'default' : this.prefix + '-bus';
    this.ruleName = this.prefix + '-rule';
    this.pattern = JSON.stringify({ source: [this.prefix] });
    ctx.own(this);
  }

  async dispose() {
    const errors: unknown[] = [];
    for (const remove of this.cleanup.splice(0).reverse()) {
      try {
        await remove();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Destination cleanup failed');
  }
  async finish() {
    try {
      await this.dispose();
    } finally {
      await this.seed.removeAll();
    }
  }

  async rule() {
    if (this.bus !== 'default') await this.seed.bus(this.bus);
    this.ruleArn = await this.makeRule(this.ruleName);
    return this;
  }
  async makeRule(name: string) {
    await this.seed.rule(this.bus, name, { pattern: this.pattern });
    const { Arn } = await ruleDirect(this.ctx, this.port, this.bus, name);
    if (!Arn) throw Error('Missing rule ARN');
    return Arn;
  }
  other() {
    return this.makeRule(this.prefix + '-other');
  }
  targets() {
    return targetsDirect(this.ctx, this.port, this.bus, this.ruleName);
  }
  async save(...targets: DirectTarget[]) {
    await this.seed.targets(this.bus, this.ruleName, targets);
    return (await this.targets()).map(({ Id, Arn }) => ({
      bus: this.bus,
      ruleName: this.ruleName,
      ruleArn: this.ruleArn,
      targetId: Id,
      targetArn: Arn,
    }));
  }
  async target(Arn: string, extra: Partial<DirectTarget> = {}) {
    return (await this.save({ Id: 'destination', Arn, ...extra }))[0]!;
  }

  async sqs(action: string, input: object) {
    return json(await directSqs(this.ctx, this.port, action, input), action);
  }
  async attributes(q: SeededQueue) {
    return (await this.sqs('GetQueueAttributes', { QueueUrl: q.url, AttributeNames: ['All'] })).Attributes as Record<
      string,
      string
    >;
  }
  async queuePolicy(q: SeededQueue): Promise<Policy | undefined> {
    const policy = (await this.attributes(q)).Policy;
    return policy ? JSON.parse(policy) : undefined;
  }
  setQueue(q: SeededQueue, policy: Policy) {
    return this.sqs('SetQueueAttributes', { QueueUrl: q.url, Attributes: { Policy: JSON.stringify(policy) } });
  }
  async sns(action: string, input: Record<string, string>) {
    return body(await directSns(this.ctx, this.port, action, input), action);
  }
  async topicPolicy(TopicArn: string): Promise<Policy> {
    const response = await this.sns('GetTopicAttributes', { TopicArn });
    const entry = response.split('<entry>').find((part) => part.includes('<key>Policy</key>'));
    return JSON.parse(xml(entry ?? '', 'value'));
  }
  setTopic(TopicArn: string, policy: Policy) {
    return this.sns('SetTopicAttributes', {
      TopicArn,
      AttributeName: 'Policy',
      AttributeValue: JSON.stringify(policy),
    });
  }
  async subscribe(TopicArn: string, q: SeededQueue) {
    await this.setQueue(
      q,
      document({
        ...statement('Subscriber', q.arn, 'sqs:SendMessage', TopicArn),
        Principal: { Service: 'sns.amazonaws.com' },
      }),
    );
    const SubscriptionArn = xml(
      await this.sns('Subscribe', { TopicArn, Protocol: 'sqs', Endpoint: q.arn }),
      'SubscriptionArn',
    );
    this.cleanup.push(() => this.sns('Unsubscribe', { SubscriptionArn }));
  }

  async logs(action: string, input: object) {
    return json(await directLogs(this.ctx, this.port, action, input), action);
  }
  async policies(resourceArn?: string) {
    const rows: LogPolicy[] = [];
    let nextToken: string | undefined;
    do {
      const page = await this.logs('DescribeResourcePolicies', {
        policyScope: resourceArn ? 'RESOURCE' : 'ACCOUNT',
        resourceArn,
        nextToken,
      });
      rows.push(...page.resourcePolicies);
      nextToken = page.nextToken;
    } while (nextToken);
    return rows.sort((a, b) => a.policyName.localeCompare(b.policyName));
  }
  async group(name = this.prefix) {
    const resourceArn = await this.seed.logGroup(name);
    this.cleanup.push(async () => {
      for (const policy of await this.policies(resourceArn)) {
        await this.logs('DeleteResourcePolicy', {
          resourceArn,
          policyName: policy.policyName,
          expectedRevisionId: policy.revisionId,
        });
      }
    });
    return resourceArn;
  }
  async putLogs(suffix: string, policy: Policy, resourceArn?: string) {
    const policyName = this.prefix + '-' + suffix;
    await this.logs('PutResourcePolicy', { policyName, policyDocument: JSON.stringify(policy), resourceArn });
    if (!resourceArn) this.cleanup.push(() => this.logs('DeleteResourcePolicy', { policyName }));
  }

  async lambda(method: string, path: string, input: object | null = null, query: Record<string, string> = {}) {
    return json(await directLambda(this.ctx, this.port, method, path, query, input), method + ' ' + path);
  }
  async createFunction(suffix = 'fn', logInput = false): Promise<Fn> {
    if (!this.role) {
      const RoleName = this.prefix + '-role';
      const trust = document({
        Effect: 'Allow',
        Principal: { Service: 'lambda.amazonaws.com' },
        Action: 'sts:AssumeRole',
      });
      const created = body(
        await directIam(this.ctx, this.port, 'CreateRole', {
          RoleName,
          AssumeRolePolicyDocument: JSON.stringify(trust),
        }),
        'CreateRole',
      );
      this.cleanup.push(async () =>
        body(await directIam(this.ctx, this.port, 'DeleteRole', { RoleName }), 'DeleteRole'),
      );
      if (logInput) {
        const PolicyArn = 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole';
        const attachment = { RoleName, PolicyArn };
        body(await directIam(this.ctx, this.port, 'AttachRolePolicy', attachment), 'AttachRolePolicy');
        this.cleanup.push(async () =>
          body(await directIam(this.ctx, this.port, 'DetachRolePolicy', attachment), 'DetachRolePolicy'),
        );
      }
      this.role = xml(created, 'Arn');
    }
    const FunctionName = this.prefix + '-' + suffix;
    const zip = zipSync({
      'index.js': strToU8('exports.handler=async event=>console.log("DELIVERED "+JSON.stringify(event));'),
    });
    const fn = await this.lambda('POST', functions, {
      FunctionName,
      Role: this.role,
      Runtime: 'nodejs22.x',
      Handler: 'index.handler',
      Code: { ZipFile: Buffer.from(zip).toString('base64') },
    });
    this.cleanup.push(async () => {
      const logGroupName = '/aws/lambda/' + FunctionName;
      const answer = await directLogs(this.ctx, this.port, 'DeleteLogGroup', { logGroupName });
      if ('error' in answer || !answer.body.includes('ResourceNotFoundException')) body(answer, 'DeleteLogGroup');
    });
    this.cleanup.push(() => this.lambda('DELETE', functions + '/' + FunctionName));
    return fn;
  }
  async active(fn: Fn) {
    const active = await waitFor(30000, async () => {
      const { Configuration } = await this.lambda('GET', functions + '/' + fn.FunctionName);
      return Configuration.State === 'Active' ? Configuration.FunctionArn : undefined;
    });
    expect(active).toBe(fn.FunctionArn);
    return fn;
  }
  async fn() {
    return this.active(await this.createFunction());
  }
  async permission(fn: Fn, StatementId: string, SourceArn: string, Principal = principal) {
    await this.lambda('POST', functions + '/' + fn.FunctionName + '/policy', {
      StatementId,
      Action: 'lambda:InvokeFunction',
      Principal,
      SourceArn,
    });
  }
  async functionPolicy(fn: Fn): Promise<Policy | undefined> {
    const path = functions + '/' + fn.FunctionName;
    const answer = await directLambda(this.ctx, this.port, 'GET', path + '/policy');
    if (!('error' in answer) && answer.status === 404) {
      expect((await this.lambda('GET', path)).Configuration.FunctionArn).toBe(fn.FunctionArn);
      return undefined;
    }
    return JSON.parse(json(answer, 'GetPolicy').Policy);
  }

  // Verify only the newly added statement, independent of every prior grant.
  async verifyGrant(
    target: Saved,
    before: Policy | undefined,
    after: Policy | undefined,
    action: string | string[],
    otherRule?: string,
  ) {
    expect(after).toBeDefined();
    const old = before?.Statement ?? [];
    const added = after!.Statement.filter((s) => !old.some((prev) => prev.Sid === s.Sid));
    expect(added).toHaveLength(1);
    const grant = added[0]!;
    expect(grant.Sid).toEqual(expect.stringMatching(/\S/));
    expect(after!.Statement).toHaveLength(old.length + 1);
    expect(after!.Statement.filter((s) => s !== grant)).toEqual(old);
    if (before) expect({ ...after, Statement: old }).toEqual(before);
    const resource = Array.isArray(action) ? target.targetArn.replace(/:\*$/, '') + ':*' : target.targetArn;
    const expected = statement(String(grant.Sid), resource, action, target.ruleArn);
    if (action !== 'lambda:InvokeFunction') {
      expect(grant).toEqual(expected);
      return;
    }
    const { Condition, ...rest } = grant;
    expect(rest).toEqual({ ...statement(String(grant.Sid), resource, action) });
    expect(Condition).toBeDefined();
    const { classifyTargetAccess } = await classify(this.ctx);
    const { readTargetPolicy } = await loadStudio<{ readTargetPolicy(identity: unknown, documents: string[]): string }>(
      this.ctx,
      source + '/target-access-policy.ts',
    );
    const verdict = (arn: string) =>
      readTargetPolicy(classifyTargetAccess(arn, resource), [JSON.stringify(document(grant))]);
    expect(verdict(target.ruleArn)).toBe('allowed');
    expect(verdict(otherRule ?? (await this.other()))).toBe('missing');
    const terms = Object.entries(Condition as Record<string, Record<string, string>>);
    expect(terms).toHaveLength(1);
    const [operator, values] = terms[0]!;
    expect(operator.toLowerCase()).toMatch(/^arn(equals|like)$/);
    expect(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value])).toEqual([
      ['aws:sourcearn', target.ruleArn],
    ]);
  }
}
