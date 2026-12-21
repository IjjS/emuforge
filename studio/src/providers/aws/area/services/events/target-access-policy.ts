import type { TargetAccessIdentity } from './target-access-identity';

export type TargetPolicyVerdict = 'allowed' | 'missing' | 'denied' | 'unknown';

const eventBridgePrincipal = 'events.amazonaws.com';
const actionsByKind = {
  sqs: ['sqs:SendMessage'],
  sns: ['sns:Publish'],
  logs: ['logs:CreateLogStream', 'logs:PutLogEvents'],
  lambda: ['lambda:InvokeFunction'],
} as const;

export function targetGrantScope(identity: TargetAccessIdentity) {
  return {
    principal: eventBridgePrincipal,
    actions: actionsByKind[identity.kind],
    resource: identity.kind === 'logs' ? `${identity.arn}:*` : identity.arn,
    sourceArn: identity.ruleArn,
  };
}

type JsonObject = Record<string, unknown>;
type Match = 'yes' | 'no' | 'unknown';
type Matcher = (value: string) => Match;

interface PolicyDocument {
  statements: JsonObject[];
  append: (statement: string) => string;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function matchValues(value: unknown, match: Matcher): Match {
  const values = list(value);
  if (values.length === 0 || !values.every((item) => typeof item === 'string') || values.includes('')) return 'unknown';
  let unknown = false;
  for (const item of values) {
    const result = match(item);
    if (result === 'yes') return 'yes';
    unknown ||= result === 'unknown';
  }
  return unknown ? 'unknown' : 'no';
}

/** Match the whole string, with each star consuming as many characters as needed. */
function matchesWildcard(pattern: string, text: string): boolean {
  let patternIndex = 0;
  let textIndex = 0;
  let star = -1;
  let starEnd = 0;
  while (textIndex < text.length) {
    const character = pattern[patternIndex];
    if (character === '*') {
      star = patternIndex++;
      starEnd = textIndex;
    } else if (character === '?' || character === text[textIndex]) {
      patternIndex += 1;
      textIndex += 1;
    } else if (star !== -1) {
      patternIndex = star + 1;
      textIndex = ++starEnd;
    } else {
      return false;
    }
  }
  return /^\**$/.test(pattern.slice(patternIndex));
}

function matchPattern(pattern: string, text: string, wildcard = true): Match {
  if (pattern.includes('${')) return 'unknown';
  const matches = wildcard ? matchesWildcard(pattern, text) : pattern === text;
  return matches ? 'yes' : 'no';
}

function matchesAll(results: readonly Match[]): Match {
  if (results.includes('no')) return 'no';
  return results.includes('unknown') ? 'unknown' : 'yes';
}

function sourceCondition(value: unknown, ruleArn: string): Match {
  if (value === undefined) return 'yes';
  if (!isObject(value) || Object.keys(value).length === 0) return 'unknown';
  return matchesAll(
    Object.entries(value).map(([operator, keys]) => {
      const like = operator === 'ArnLike' || operator === 'StringLike';
      if ((!like && operator !== 'ArnEquals' && operator !== 'StringEquals') || !isObject(keys)) return 'unknown';
      const conditions = Object.entries(keys);
      if (conditions.length === 0) return 'unknown';
      return matchesAll(
        conditions.map(([key, values]) =>
          key.toLowerCase() === 'aws:sourcearn'
            ? matchValues(values, (pattern) => matchPattern(pattern, ruleArn, like))
            : 'unknown',
        ),
      );
    }),
  );
}

function onlyMember(value: unknown, key: string): unknown {
  return isObject(value) && Object.keys(value).length === 1 ? value[key] : undefined;
}

function topicOwnerStatement(statement: JsonObject, identity: TargetAccessIdentity): boolean {
  if (identity.kind !== 'sns' || statement.Effect !== 'Allow') return false;
  const principal = list(onlyMember(statement.Principal, 'AWS'));
  const equals = onlyMember(statement.Condition, 'StringEquals');
  if (principal.length !== 1 || principal[0] !== '*' || !isObject(equals)) return false;
  const contexts = Object.entries(equals);
  const [context] = contexts;
  if (contexts.length !== 1 || context?.[0].toLowerCase() !== 'aws:sourceowner') return false;
  const owners = list(context[1]);
  return owners.length === 1 && owners[0] === identity.account;
}

function principalMatch(statement: JsonObject, identity: TargetAccessIdentity): Match {
  if ('NotPrincipal' in statement) return 'unknown';
  if (topicOwnerStatement(statement, identity)) return 'no';
  const principal = statement.Principal;
  if (!isObject(principal) || Object.keys(principal).length === 0) return 'unknown';

  let unknown = false;
  for (const [type, values] of Object.entries(principal)) {
    if (type === 'Service') {
      const service = matchValues(values, (name) => {
        if (/[?*]|\$\{/.test(name)) return 'unknown';
        return name === eventBridgePrincipal ? 'yes' : 'no';
      });
      if (service === 'yes') return 'yes';
      unknown ||= service === 'unknown';
    } else if (type === 'AWS') {
      const aws = matchValues(values, (name) =>
        /^(?:[0-9]{12}|arn:[a-z0-9-]+:(?:iam|sts)::[0-9]{12}:[^\s*?]+)$/.test(name) && !name.includes('${')
          ? 'no'
          : 'unknown',
      );
      unknown ||= aws === 'unknown';
    } else {
      unknown = true;
    }
  }
  return unknown ? 'unknown' : 'no';
}

function statementEffect(statement: JsonObject): 'Allow' | 'Deny' | undefined {
  const { Effect, Sid } = statement;
  if (Effect !== 'Allow' && Effect !== 'Deny') return undefined;
  if (Sid !== undefined && typeof Sid !== 'string') return undefined;
  if (
    !('Principal' in statement || 'NotPrincipal' in statement) ||
    !('Action' in statement || 'NotAction' in statement) ||
    !('Resource' in statement || 'NotResource' in statement)
  ) {
    return undefined;
  }
  return Effect;
}

function statementMatch(statement: JsonObject, identity: TargetAccessIdentity, action: string, resource: string) {
  return matchesAll([
    'NotAction' in statement
      ? 'unknown'
      : matchValues(statement.Action, (pattern) => matchPattern(pattern.toLowerCase(), action.toLowerCase())),
    'NotResource' in statement
      ? 'unknown'
      : matchValues(statement.Resource, (pattern) => matchPattern(pattern, resource)),
    principalMatch(statement, identity),
    sourceCondition(statement.Condition, identity.ruleArn),
  ]);
}

/** Find the original Statement value after parsing, and reject duplicate members that JSON.parse would discard. */
function statementRange(text: string, memberCount: number): { start: number; end: number } | undefined {
  let depth = 0;
  let members = 0;
  let previous = '';
  let statementKey = false;
  let start: number | undefined;
  let end: number | undefined;
  for (const { 0: token, index } of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]:]/g)) {
    if (token === ':') {
      members += 1;
      statementKey = depth === 1 && JSON.parse(previous) === 'Statement';
    } else if (token === '{' || token === '[') {
      if (statementKey) start = index;
      statementKey = false;
      depth += 1;
    } else if (token === '}' || token === ']') {
      depth -= 1;
      if (depth === 1 && start !== undefined && end === undefined) end = index + 1;
    } else {
      statementKey = false;
    }
    previous = token;
  }
  if (members !== memberCount || start === undefined || end === undefined) return undefined;
  return { start, end };
}

/** Undefined means the service reported no policy. Null means a returned policy was unreadable. */
function readDocument(text: string | undefined): PolicyDocument | null | undefined {
  if (text === undefined) return undefined;
  try {
    let memberCount = 0;
    const document: unknown = JSON.parse(text, (_key, value: unknown) => {
      if (isObject(value)) memberCount += Object.keys(value).length;
      return value;
    });
    if (!isObject(document)) return null;
    const statements = list(document.Statement);
    if (!statements.every(isObject)) return null;
    const range = statementRange(text, memberCount);
    if (range === undefined) return null;
    const { start, end } = range;
    return {
      statements,
      append(statement) {
        // Reuse the original text so extra fields, including numeric literals, keep their exact values.
        if (!Array.isArray(document.Statement)) {
          return `${text.slice(0, start)}[${text.slice(start, end)},${statement}]${text.slice(end)}`;
        }
        const separator = statements.length === 0 ? '' : ',';
        return `${text.slice(0, end - 1)}${separator}${statement}${text.slice(end - 1)}`;
      },
    };
  } catch {
    return null;
  }
}

function policyVerdict(
  identity: TargetAccessIdentity,
  policies: readonly (PolicyDocument | null | undefined)[],
): TargetPolicyVerdict {
  const resource = identity.kind === 'logs' ? `${identity.arn}:log-stream:${identity.ruleName}` : identity.arn;
  const statements = policies.flatMap((policy) => policy?.statements ?? []);
  const effects = statements.map(statementEffect);
  let possibleDeny = policies.includes(null) || effects.includes(undefined);
  let missing = false;
  let possibleMissing = false;

  for (const action of actionsByKind[identity.kind]) {
    let allowed = false;
    let possibleAllow = false;
    for (const [index, statement] of statements.entries()) {
      const effect = effects[index];
      if (effect === undefined) continue;
      const match = statementMatch(statement, identity, action, resource);
      if (effect === 'Deny' && match === 'yes') return 'denied';
      if (effect === 'Deny') possibleDeny ||= match === 'unknown';
      else {
        allowed ||= match === 'yes';
        possibleAllow ||= match === 'unknown';
      }
    }
    if (!allowed) {
      missing ||= !possibleAllow;
      possibleMissing ||= possibleAllow;
    }
  }
  if (possibleDeny) return 'unknown';
  if (missing) return 'missing';
  return possibleMissing ? 'unknown' : 'allowed';
}

/** For Logs, supply policies from both the account and the group. */
export function readTargetPolicy(
  identity: TargetAccessIdentity,
  documents: readonly (string | undefined)[],
): TargetPolicyVerdict {
  return policyVerdict(identity, documents.map(readDocument));
}

export type TargetGrant =
  | { kind: 'policy'; document: string }
  | { kind: 'lambda'; statementId: string; principal: string; action: string; sourceArn: string };

function unusedStatementId(ruleName: string, statements: readonly JsonObject[]): string {
  const taken = new Set(statements.map((statement) => statement.Sid));
  const base = `EmuForgeEventBridge${ruleName.replace(/[^A-Za-z0-9]/g, '')}`;
  let sid = base;
  for (let number = 2; taken.has(sid); number += 1) sid = `${base}${number}`;
  return sid;
}

/** Use the writable policy as the append base, with any read-only policies included in the decision. */
export function prepareTargetGrant(
  identity: TargetAccessIdentity,
  writablePolicy: string | undefined,
  otherPolicies: readonly (string | undefined)[] = [],
): TargetGrant | undefined {
  const document = readDocument(writablePolicy);
  if (policyVerdict(identity, [document, ...otherPolicies.map(readDocument)]) !== 'missing') return undefined;
  const sid = unusedStatementId(identity.ruleName, document?.statements ?? []);
  const { principal, actions, resource, sourceArn } = targetGrantScope(identity);
  if (identity.kind === 'lambda') {
    return { kind: 'lambda', statementId: sid, principal, action: actionsByKind.lambda[0], sourceArn };
  }
  const statement = {
    Sid: sid,
    Effect: 'Allow',
    Principal: { Service: principal },
    Action: actions.length === 1 ? actions[0] : actions,
    Resource: resource,
    Condition: { ArnEquals: { 'aws:SourceArn': sourceArn } },
  };
  return {
    kind: 'policy',
    document:
      document?.append(JSON.stringify(statement)) ?? JSON.stringify({ Version: '2012-10-17', Statement: [statement] }),
  };
}
