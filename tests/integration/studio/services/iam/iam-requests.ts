// What IAM's request checks share (issue 740, design "The request checks"): the loaders of Studio's own IAM modules,
// typed by what the checks call of them, and the direct calls the `iam-*.requests.spec.ts` files arrange their Given
// with and compare with that `iam.ts` does not have. Nothing here takes a `page`: a request check has no browser.
//
// A value of the emulator's that a check compares (a date, a code, an order) is read through the direct calls in the
// run; this file holds none. It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';
import { at, iamAnswer, IamSeeded, members, textAt, type XmlNode } from './iam';

const IAM = 'providers/aws/area/services/iam';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface StudioTag {
  key: string;
  value: string;
}

export interface StudioRole {
  name: string;
  arn?: string;
  path?: string;
  createDate?: Date;
  trustPolicy?: string;
  description?: string;
  maxSessionDuration?: number;
  lastUsed?: Date;
  permissionsBoundary?: string;
  tags: StudioTag[];
}

export interface StudioCursor {
  marker?: string;
  skip: number;
}

export interface StudioPageRequest {
  pageSize: number;
  from?: StudioCursor;
  filter?: string;
}

export interface StudioPolicy {
  name: string;
  arn: string;
  type: string;
  attachmentCount?: number;
  updateDate?: Date;
}

export type StudioPolicyRef = { kind: 'managed'; name: string; arn: string } | { kind: 'inline'; name: string };

export type StudioFailure = {
  kind: string;
  operation: string;
  code?: string;
  message?: string;
};

export type StudioRolePolicies =
  { kind: 'read'; items: StudioPolicyRef[]; truncated: boolean } | { kind: 'failed'; failure: StudioFailure };

export type StudioRoleRead = { kind: 'found'; role: StudioRole; policies: StudioRolePolicies } | { kind: 'not-found' };

export interface StudioNamedPolicy {
  name: string;
  arn: string;
}

export interface StudioVersion {
  id: string;
  isDefault: boolean;
}

export interface StudioEntity {
  kind: 'role' | 'user' | 'group';
  name: string;
}

export type StudioPart<T> = { kind: 'read'; items: T[] } | { kind: 'failed'; failure: StudioFailure };

export type StudioPolicyRead =
  | {
      kind: 'found';
      policy: {
        name: string;
        arn: string;
        type: string;
        /** As the page's "Path" and "Tags" show them (issue 680, I2). */
        path?: string;
        tags?: StudioTag[];
        description?: string;
        defaultVersionId?: string;
      };
      versions: StudioPart<StudioVersion>;
      entities: StudioPart<StudioEntity>;
    }
  | { kind: 'not-found' };

export type StudioDocument =
  | { kind: 'found'; text: string; versionId: string; isDefault: boolean }
  | { kind: 'no-document'; versionId: string; isDefault: boolean }
  | { kind: 'not-found' };

export type StudioScope = 'Local' | 'AWS' | 'All';

/** `api.ts`: every request function of the role and policy screens. */
export interface Api {
  listRoles(e: string, page: StudioPageRequest, s: AbortSignal): Promise<{ roles: StudioRole[]; next?: StudioCursor }>;
  getRole(e: string, name: string, s: AbortSignal): Promise<StudioRoleRead>;
  getCallerAccount(e: string, s: AbortSignal): Promise<string | undefined>;
  listPolicies(
    e: string,
    page: StudioPageRequest,
    s: AbortSignal,
    scope?: StudioScope,
  ): Promise<{ policies: StudioPolicy[]; next?: StudioCursor }>;
  updateRole(
    e: string,
    update: { name: string; description: string; maxSessionDuration: number },
    readMaxSessionDuration: number | undefined,
    s: AbortSignal,
  ): Promise<void>;
  createRole(
    e: string,
    role: {
      name: string;
      trustPolicy: string;
      /** The wizard's "Path" (issue 680, I1); sent when not empty. */
      path?: string;
      description?: string;
      tags?: StudioTag[];
      policies?: StudioNamedPolicy[];
    },
    s: AbortSignal,
  ): Promise<{
    name: string;
    attachFailures: { policy: StudioNamedPolicy; failure: StudioFailure }[];
  }>;
  deleteRoles(
    e: string,
    roles: readonly { name: string; path?: string }[],
    s: AbortSignal,
  ): Promise<{
    deleted: string[];
    failed: { name: string; failure: StudioFailure }[];
  }>;
  getRolePolicyDocument(
    e: string,
    role: string,
    policy: string,
    s: AbortSignal,
  ): Promise<{ kind: 'found'; text: string } | { kind: 'not-found' }>;
  getPolicyDocument(e: string, arn: string, versionId: string | undefined, s: AbortSignal): Promise<StudioDocument>;
  attachRolePolicies(
    e: string,
    role: string,
    policies: readonly StudioNamedPolicy[],
    s: AbortSignal,
  ): Promise<{
    attached: StudioNamedPolicy[];
    failed?: { policy: StudioNamedPolicy; failure: StudioFailure };
  }>;
  detachRolePolicy(e: string, role: string, arn: string, s: AbortSignal): Promise<void>;
  putRolePolicy(e: string, role: string, policy: string, document: string, s: AbortSignal): Promise<void>;
  deleteRolePolicy(e: string, role: string, policy: string, s: AbortSignal): Promise<void>;
  updateTrustPolicy(e: string, role: string, document: string, s: AbortSignal): Promise<void>;
  getPolicy(e: string, arn: string, s: AbortSignal): Promise<StudioPolicyRead>;
  createPolicy(
    e: string,
    policy: { name: string; path?: string; tags?: StudioTag[]; description?: string; document: string },
    s: AbortSignal,
  ): Promise<string>;
  createPolicyVersion(e: string, arn: string, document: string, s: AbortSignal): Promise<string>;
  setDefaultPolicyVersion(e: string, arn: string, versionId: string, s: AbortSignal): Promise<void>;
  deletePolicyVersion(e: string, arn: string, versionId: string, s: AbortSignal): Promise<void>;
  deletePolicy(
    e: string,
    arn: string,
    s: AbortSignal,
  ): Promise<
    | { kind: 'deleted'; detachedRoles: string[] }
    | {
        kind: 'failed';
        step: { kind: string };
        failure: StudioFailure;
        detachedRoles: string[];
      }
  >;
}

/** `format.ts`: how the screens read a trust document, a path and a policy's ARN. */
export interface Format {
  trustedEntitiesText(document: string | undefined, path: string | undefined): string;
  isServiceLinked(path: string | undefined): boolean;
  managedPolicyType(arn: string): string;
  policyNameOfArn(arn: string): string;
}

export const iamApi = (studio: StudioCode) => studio.load<Api>(`${IAM}/api.ts`);
export const iamFormat = (studio: StudioCode) => studio.load<Format>(`${IAM}/format.ts`);

/** The failure a request function of Studio's rejected with; the check's line fails when it did not reject. */
export async function failureOf(what: string, call: Promise<unknown>): Promise<StudioFailure> {
  let caught: unknown;
  try {
    await call;
  } catch (error) {
    caught = error;
  }
  const failure = (caught as { failure?: StudioFailure } | undefined)?.failure;
  if (failure === undefined) throw new Error(`${what}: the call did not reject with a failure of Studio's`);
  return failure;
}

/** Every page of a list of Studio's, each asked with the cursor the one before gave; the items in order. */
export async function everyPage<T>(
  read: (from: StudioCursor | undefined) => Promise<{ items: T[]; next?: StudioCursor }>,
): Promise<T[]> {
  const all: T[] = [];
  let from: StudioCursor | undefined;
  for (let page = 0; page < 400; page++) {
    const answer = await read(from);
    all.push(...answer.items);
    if (answer.next === undefined) return all;
    from = answer.next;
  }
  throw new Error('the list gave a cursor for 400 pages');
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes and asks directly.
// ---------------------------------------------------------------------------------------------------------------

/** The check's prefix and what it makes under it on the run's emulator. */
export function seeded(ctx: Ctx, tag: string): { port: number; prefix: string; seed: IamSeeded } {
  return {
    port: ctx.emulatorPort,
    prefix: checkPrefix(ctx, tag),
    seed: new IamSeeded(ctx, ctx.emulatorPort),
  };
}

/** The `<Action>Result` of a direct action of a Given or of a read: an `EnvError` when the emulator refuses it. */
async function asked(ctx: Ctx, port: number, action: string, params: Record<string, string>): Promise<XmlNode | null> {
  const read = await iamAnswer(ctx, port, action, params);
  if (!read.ok) throw new EnvError(`direct ${action} answered ${String(read.status)} ${read.code} ${read.message}`);
  return at(read.xml, `${action}Response`, `${action}Result`);
}

/** The path and the tags a direct `GetPolicy` of `arn` reports (issue 680, I2). */
export async function policyPathAndTagsDirect(
  ctx: Ctx,
  port: number,
  arn: string,
): Promise<{ arn: string | null; path: string | null; tags: StudioTag[] }> {
  const policy = at(await asked(ctx, port, 'GetPolicy', { PolicyArn: arn }), 'Policy');
  return {
    arn: textAt(policy, 'Arn'),
    path: textAt(policy, 'Path'),
    tags: members(policy, 'Tags').map((tag) => ({ key: textAt(tag, 'Key') ?? '', value: textAt(tag, 'Value') ?? '' })),
  };
}

/** Every `<Action>Result` of a direct list, read to its end by `Marker`. */
async function askedToTheEnd(
  ctx: Ctx,
  port: number,
  action: string,
  params: Record<string, string>,
): Promise<(XmlNode | null)[]> {
  const results: (XmlNode | null)[] = [];
  let marker: string | null = null;
  for (let page = 0; page < 400; page++) {
    const result = await asked(ctx, port, action, marker === null ? params : { ...params, Marker: marker });
    results.push(result);
    if (textAt(result, 'IsTruncated') !== 'true') return results;
    marker = textAt(result, 'Marker');
    if (marker === null) throw new EnvError(`direct ${action}: truncated without a Marker`);
  }
  throw new EnvError(`direct ${action}: more than 400 pages`);
}

/** A managed policy as a direct `ListPolicies` gives it; each value as the emulator wrote it. */
export interface ListedPolicy {
  name: string;
  arn: string;
  updateDate: string | null;
  attachmentCount: number;
}

/** Every policy of a direct `ListPolicies` of the scope `scope`, in its order, read to its end. */
export async function policiesDirect(ctx: Ctx, port: number, scope: StudioScope): Promise<ListedPolicy[]> {
  const results = await askedToTheEnd(ctx, port, 'ListPolicies', {
    Scope: scope,
  });
  return results.flatMap((result) =>
    members(result, 'Policies').map((member) => ({
      name: textAt(member, 'PolicyName') ?? '',
      arn: textAt(member, 'Arn') ?? '',
      updateDate: textAt(member, 'UpdateDate'),
      attachmentCount: Number(textAt(member, 'AttachmentCount') ?? '0'),
    })),
  );
}

/** Whether the emulator holds the user `name` (a direct `ListUsers`, read to its end). */
export async function userIsHeld(ctx: Ctx, port: number, name: string): Promise<boolean> {
  const results = await askedToTheEnd(ctx, port, 'ListUsers', {});
  return results.some((result) => members(result, 'Users').some((member) => textAt(member, 'UserName') === name));
}

/** Whether the emulator holds the group `name` (a direct `ListGroups`, read to its end). */
export async function groupIsHeld(ctx: Ctx, port: number, name: string): Promise<boolean> {
  const results = await askedToTheEnd(ctx, port, 'ListGroups', {});
  return results.some((result) => members(result, 'Groups').some((member) => textAt(member, 'GroupName') === name));
}

/** The ARNs of the managed policies attached to the user `name` (a direct `ListAttachedUserPolicies`). */
export async function userPoliciesDirect(ctx: Ctx, port: number, name: string): Promise<string[]> {
  const results = await askedToTheEnd(ctx, port, 'ListAttachedUserPolicies', {
    UserName: name,
  });
  return results.flatMap((result) =>
    members(result, 'AttachedPolicies').map((each) => textAt(each, 'PolicyArn') ?? ''),
  );
}

/** The ARNs of the managed policies attached to the group `name` (a direct `ListAttachedGroupPolicies`). */
export async function groupPoliciesDirect(ctx: Ctx, port: number, name: string): Promise<string[]> {
  const results = await askedToTheEnd(ctx, port, 'ListAttachedGroupPolicies', {
    GroupName: name,
  });
  return results.flatMap((result) =>
    members(result, 'AttachedPolicies').map((each) => textAt(each, 'PolicyArn') ?? ''),
  );
}

/** A date of the emulator's and one Studio read of it, as the same instant in one form; `null` for none. */
export function instant(date: Date | string | null | undefined): string | null {
  if (date === null || date === undefined) return null;
  return new Date(date).toISOString();
}

/** How long a check waits for what the emulator reports to stay the same over a read of Studio's. */
export const SETTLED_BOUND_MS = 60_000;

/**
 * A read of Studio's made between two direct reads that gave the same answer, so the two can be compared though
 * other checks of the run make and remove roles on the same emulator: repeated until the direct answer is the same
 * before and after.
 */
export async function readBetween<D, S>(
  what: string,
  direct: () => Promise<D>,
  read: () => Promise<S>,
): Promise<{ direct: D; studio: S }> {
  const settled = await waitFor(SETTLED_BOUND_MS, async () => {
    const before = await direct();
    const studio = await read();
    const after = await direct();
    return JSON.stringify(before) === JSON.stringify(after) ? { direct: after, studio } : undefined;
  });
  if (settled === undefined) throw new EnvError(`${what}: the emulator's answer kept changing`);
  return settled;
}

/** How long a check waits for the emulator to stop listing a role whose deletion it answered. */
export const GONE_BOUND_MS = 30_000;
