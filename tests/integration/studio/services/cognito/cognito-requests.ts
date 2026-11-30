// What Cognito's request checks share (issue 740, design "The request checks"): the loaders of Studio's own Cognito
// modules, typed by what the checks call of them, and what the `cognito-*.requests.spec.ts` files arrange their Given
// with and compare with that `cognito.ts` does not have. Nothing here takes a `page`: a request check has no browser.
//
// A value of the emulator's that a check compares is read through the direct calls in the run; this file holds none.
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';
import { CognitoSeeded } from './cognito';

const COGNITO = 'providers/aws/area/services/cognito';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface StudioTokenPage<T> {
  items: T[];
  next?: string;
}

export interface StudioPolicy {
  minimumLength?: number;
  requireUppercase?: boolean;
  requireLowercase?: boolean;
  requireNumbers?: boolean;
  requireSymbols?: boolean;
  temporaryPasswordValidityDays?: number;
  historySize?: number;
}

export interface StudioPool {
  id: string;
  arn?: string;
  name?: string;
  passwordPolicy: StudioPolicy;
  deletionProtection?: string;
  mfa?: string;
  tier?: string;
  usernameAttributes: string[];
  caseSensitive?: boolean;
  autoVerifiedAttributes: string[];
  tags: Record<string, string>;
  schema: { name: string }[];
}

export type StudioPoolRead = { kind: 'found'; pool: StudioPool } | { kind: 'not-found'; message?: string };

export interface StudioPoolForm {
  name: string;
  signIn: 'username' | 'email' | 'phone' | 'both';
  caseSensitive: boolean;
  minimumLength: string;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSymbols: boolean;
  temporaryPasswordDays: string;
  deletionProtection: boolean;
  tier: string;
  tags: { key: string; value: string }[];
}

/** A pool as the SDK gives it to `readPoolForSave`: the emulator's members under their own names. */
export type StudioPoolSource = Record<string, unknown>;

/** The modules of a user pool's screens. */
export interface Pools {
  POOLS_PAGE_SIZE: number;
  listUserPools(
    e: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<StudioTokenPage<{ id: string; name?: string; created?: Date }>>;
  deleteUserPool(e: string, poolId: string, s: AbortSignal): Promise<void>;
  describeUserPool(e: string, poolId: string, s: AbortSignal): Promise<StudioPoolRead>;
  poolOf(source: StudioPoolSource, fallbackId: string): StudioPool;
  isEditable(pool: { mfa?: string }): boolean;
  createUserPool(e: string, form: StudioPoolForm, s: AbortSignal): Promise<string>;
  initialPoolForm(): StudioPoolForm;
  poolFormOf(pool: StudioPool): StudioPoolForm;
  readPoolForSave(
    e: string,
    poolId: string,
    s: AbortSignal,
  ): Promise<{ kind: 'found'; source: StudioPoolSource } | { kind: 'not-found' }>;
  updateUserPool(e: string, poolId: string, input: object, s: AbortSignal): Promise<void>;
  poolSave(
    opening: StudioPool,
    saved: StudioPoolSource,
    entries: StudioPoolForm,
  ): { kind: 'input'; input: object } | { kind: 'conflict' } | { kind: 'not-editable' };
  isPoolId(text: string): boolean;
  isClientId(text: string): boolean;
  deletionProtectionText(value: string | undefined): string;
  mfaText(value: string | undefined): string;
  tierText(value: string | undefined): string;
  signInText(attributes: readonly string[] | undefined): string;
  caseSensitivityText(value: boolean | undefined): string;
  signInKind(usernameAttributes: readonly string[]): string;
  usernameField(usernameAttributes: readonly string[], caseSensitive: boolean | undefined): { label: string };
  passwordPolicyText(policy: StudioPolicy): string;
}

/** Several modules of Studio's loaded and read as one. */
async function loaded<T>(studio: StudioCode, names: string[]): Promise<T> {
  const modules = await Promise.all(names.map((name) => studio.load<object>(`${COGNITO}/${name}.ts`)));
  return Object.assign({}, ...modules) as T;
}

export const cognitoPools = (studio: StudioCode) =>
  loaded<Pools>(studio, [
    'pools-api',
    'pool-api',
    'create-pool-api',
    'pool-form',
    'update-pool-api',
    'pool-save',
    'paths',
    'format',
    'user-format',
  ]);

// ---------------------------------------------------------------------------------------------------------------
// What a check makes and asks directly.
// ---------------------------------------------------------------------------------------------------------------

/** The check's prefix and what it makes under it on the run's emulator. */
export function seeded(ctx: Ctx, tag: string): { port: number; prefix: string; seed: CognitoSeeded } {
  const prefix = checkPrefix(ctx, tag);
  return { port: ctx.emulatorPort, prefix, seed: new CognitoSeeded(ctx, ctx.emulatorPort, prefix) };
}

/** A date of the emulator's (seconds since the epoch) and one Studio read of it, as milliseconds; `null` for none. */
export function instant(date: Date | number | undefined): number | null {
  if (date === undefined) return null;
  return typeof date === 'number' ? Math.round(date * 1000) : date.getTime();
}

/** An ID of the form of `id` (a pool's, `<region>_<text>`) that the check then shows the emulator does not hold. */
export function poolIdNotHeld(id: string): string {
  return `${id.slice(0, id.indexOf('_'))}_0Zz0Zz0Zz`;
}

/** How long a check waits for what the emulator reports to stay the same over a read of Studio's. */
export const SETTLED_BOUND_MS = 60_000;

/**
 * A read of Studio's made between two direct reads that gave the same answer, so the two can be compared though
 * other checks of the run make and remove pools on the same emulator: repeated until the direct answer is the same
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
