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

export interface StudioUserRow {
  username: string;
  email?: string;
  status?: string;
  enabled?: boolean;
}

export interface StudioUserAttribute {
  name: string;
  value: string;
}

export interface StudioUser {
  username: string;
  sub?: string;
  status?: string;
  enabled?: boolean;
  attributes: StudioUserAttribute[];
}

/** A failure as Studio's request layer gives it, on the error a request function rejects with. */
export type StudioFailure = Record<string, unknown>;

/** The modules of the screens of a pool's users. */
export interface Users {
  USERS_PAGE_SIZE: number;
  listUsers(
    e: string,
    poolId: string,
    filter: { attribute: string; value: string } | undefined,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<StudioTokenPage<StudioUserRow>>;
  createUser(
    e: string,
    poolId: string,
    user: { username: string; temporaryPassword?: string; attributes: StudioUserAttribute[] },
    s: AbortSignal,
  ): Promise<string>;
  deleteUser(e: string, poolId: string, username: string, s: AbortSignal): Promise<void>;
  createUserRefusal(failure: StudioFailure): { kind: string; message?: string } | undefined;
  getUser(
    e: string,
    poolId: string,
    username: string,
    s: AbortSignal,
  ): Promise<{ kind: 'found'; user: StudioUser } | { kind: 'not-found'; message?: string }>;
  setUserPassword(
    e: string,
    poolId: string,
    username: string,
    password: string,
    permanent: boolean,
    s: AbortSignal,
  ): Promise<void>;
  confirmUser(e: string, poolId: string, username: string, s: AbortSignal): Promise<void>;
  disableUser(e: string, poolId: string, username: string, s: AbortSignal): Promise<void>;
  enableUser(e: string, poolId: string, username: string, s: AbortSignal): Promise<void>;
  updateUserAttributes(
    e: string,
    poolId: string,
    username: string,
    attributes: StudioUserAttribute[],
    s: AbortSignal,
  ): Promise<void>;
  deleteUserAttributes(e: string, poolId: string, username: string, names: string[], s: AbortSignal): Promise<void>;
  isEditableAttribute(name: string, schema: readonly { name: string }[]): boolean;
  saveAttributes(
    e: string,
    poolId: string,
    username: string,
    plan: { remove: string[]; update: StudioUserAttribute[] },
    s: AbortSignal,
  ): Promise<{ kind: string }>;
  statusText(status: string | undefined): string;
  statusIndicatorType(status: string | undefined): string | undefined;
  describeUserPool(e: string, poolId: string, s: AbortSignal): Promise<StudioPoolRead>;
}

export const cognitoUsers = (studio: StudioCode) =>
  loaded<Users>(studio, ['users-api', 'user-api', 'user-attributes', 'user-format', 'pool-api']);

export interface StudioValidity {
  amount: string;
  unit: string;
}

export interface StudioClientForm {
  name: string;
  generateSecret: boolean;
  flows: string[];
  accessToken: StudioValidity;
  idToken: StudioValidity;
  refreshToken: StudioValidity;
}

export interface StudioClient {
  id: string;
  name?: string;
  secret?: string;
  flows: string[];
  accessTokenValidity?: number;
  idTokenValidity?: number;
  refreshTokenValidity?: number;
  units: { accessToken?: string; idToken?: string; refreshToken?: string };
  oauthEnabled?: boolean;
  rotation?: string;
}

/** A client as the SDK gives it to `readClientForSave`: the emulator's members under their own names. */
export type StudioClientSource = Record<string, unknown>;

/** The modules of the screens of a pool's clients. */
export interface Clients {
  CLIENTS_PAGE_SIZE: number;
  REFRESH_FLOW: string;
  listUserPoolClients(
    e: string,
    poolId: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<StudioTokenPage<{ id: string; name?: string }>>;
  describeUserPoolClient(
    e: string,
    poolId: string,
    clientId: string,
    s: AbortSignal,
  ): Promise<{ kind: 'found'; client: StudioClient } | { kind: 'not-found'; message?: string }>;
  clientOf(source: StudioClientSource, fallbackId: string): StudioClient;
  createUserPoolClient(e: string, poolId: string, form: StudioClientForm, s: AbortSignal): Promise<string>;
  deleteUserPoolClient(e: string, poolId: string, clientId: string, s: AbortSignal): Promise<void>;
  readClientForSave(
    e: string,
    poolId: string,
    clientId: string,
    s: AbortSignal,
  ): Promise<{ kind: 'found'; source: StudioClientSource } | { kind: 'not-found' }>;
  updateUserPoolClient(e: string, poolId: string, clientId: string, input: object, s: AbortSignal): Promise<void>;
  clientSave(
    opening: StudioClient,
    saved: StudioClientSource,
    entries: StudioClientForm,
  ): { kind: 'input'; input: object } | { kind: 'conflict' } | { kind: 'rotation' };
  rotationRefuses(rotation: string | undefined, flows: readonly string[]): boolean;
  initialClientForm(): StudioClientForm;
  clientFormOf(client: StudioClient): StudioClientForm;
  flowWord(value: string): string;
  isValidityUnit(value: string | undefined): boolean;
  rotationText(feature: string | undefined): string;
  isClientId(text: string): boolean;
}

export const cognitoClients = (studio: StudioCode) =>
  loaded<Clients>(studio, ['clients-api', 'update-client-api', 'client-save', 'client-form', 'client-format', 'paths']);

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

/** An ID of the form of a client's (`id` with its characters turned round) that the check then shows the pool does not hold. */
export function clientIdNotHeld(id: string): string {
  const turned = [...id].reverse().join('');
  return turned === id ? `${id.slice(1)}0` : turned;
}

/** The failure of a request function of Studio's that rejected; fails the check when it resolved. */
export async function failureOf(what: string, call: () => Promise<unknown>): Promise<StudioFailure> {
  let failure: unknown;
  try {
    await call();
  } catch (error) {
    failure = (error as { failure?: unknown }).failure;
    if (failure === undefined || failure === null) throw error;
    return failure as StudioFailure;
  }
  throw new Error(`${what}: the request was not refused`);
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
