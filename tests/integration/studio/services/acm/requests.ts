import { isDeepStrictEqual } from 'node:util';
import { expect, ownEmulatorStudio, type StudioCode } from '../../support/request-check';
import type { Ctx } from '../../support/check';
import { sentBodies } from '../../support/sent-bodies';
import { given } from './direct';

export async function refused(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as any;
  }
  throw Error('Expected refusal');
}
export async function absent(p: Promise<unknown>) {
  expect((await refused(p)).$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
}
export async function setup(ctx: Ctx, shared?: StudioCode) {
  const { studio, emulatorPort } = shared
    ? { studio: shared, emulatorPort: ctx.emulatorPort }
    : await ownEmulatorStudio(ctx);
  const g = given(ctx, emulatorPort);
  const sent = sentBodies(ctx);
  const load = (file: string) => studio.load<Record<string, (...args: any[]) => any>>(file + '.ts');
  const area = 'providers/aws/area/';
  const modules = await Promise.all(
    [
      'certificates/actions/api',
      'certificates/actions/eligibility',
      'certificates/inventory/api',
      'certificates/detail/api',
      'certificates/obtain/import-api',
      'certificates/obtain/request-api',
      'certificates/obtain/authorities',
      'acme/endpoints/api',
      'acme/validations/api',
      'acme/bindings/api',
      'acme/accounts/api',
      'acme/shared/tags-api',
    ]
      .map((file) => load(area + 'services/acm/' + file))
      .concat(
        ['certificate-list', 'role-choices', 'hosted-zone-list'].map((file) => load(area + 'components/' + file)),
      ),
  );
  const api = Object.assign({}, ...modules);
  const call = (fn: string, ...args: any[]) => api[fn](studio.endpoint, ...args, studio.signal);
  function wire(operation: string, input: unknown) {
    const matches = sent.splice(0).filter((r) => r.target?.endsWith('.' + operation));
    expect(matches.length, operation).toBe(1);
    // Neither the diff nor a matcher failure should include key material.
    expect(isDeepStrictEqual(JSON.parse(matches[0]!.text), input), operation + ' input').toBe(true);
  }
  async function denial(operation: string, direct: Promise<unknown>, request: Promise<unknown>) {
    const [reference, actual] = await Promise.all([refused(direct), refused(request)]);
    const errors = await load('lib/aws/request');
    expect(reference.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
    expect(actual.failure.operation).toBe(operation);
    expect(errors.reportedServiceCode(actual.failure)).toBe(reference.name);
    expect(errors.refusalMessage(actual.failure) === reference.message, 'same refusal reason').toBe(true);
    return actual.failure;
  }
  return { ...g, api, studio, call, wire, denial };
}
export type Fixture = Awaited<ReturnType<typeof setup>>;
type Page = { items: any[]; next?: string };
export async function pages(
  more: boolean,
  read: (token?: string) => Promise<Page>,
  direct: (token?: string) => Promise<Page>,
) {
  let next, marker;
  const items = [];
  const seen = new Set<string>();
  do {
    const actual = await read(next),
      expected = await direct(marker);
    expect(actual.items).toEqual(expected.items);
    expect(!!actual.next).toBe(!!expected.next);
    if (more && !next) expect(!!actual.next).toBe(true);
    items.push(...actual.items);
    next = actual.next;
    if (next) {
      expect(seen.has(next)).toBe(false);
      seen.add(next);
    }
    marker = expected.next;
  } while (more && next);
  return items;
}
