import { expect, type StudioCode } from '../../support/request-check';

export async function api(studio: StudioCode) {
  // Bind the engine and abort signal just as the pages do.
  const load = (file: string) =>
    studio.load<Record<string, (...args: any[]) => any>>('providers/aws/area/services/cloudfront/' + file + '.ts');
  const modules = await Promise.all(
    ['api', 'detail/delete-api', 'editor/distribution/api', 'actions/api', 'invalidations/api'].map(load),
  );
  const calls: Record<string, (...args: any[]) => Promise<any>> = {};
  for (const module of modules)
    for (const [key, fn] of Object.entries(module))
      if (typeof fn === 'function') calls[key] = (...args) => fn(studio.endpoint, ...args, studio.signal);
  const errors = await studio.load<Record<string, (...args: any[]) => any>>('lib/aws/request.ts');
  return { calls, errors, deleteApi: modules[1] };
}
export async function refused(result: Promise<unknown>) {
  try {
    await result;
  } catch (error) {
    return error as Error & { failure: { operation: string; kind: string }; $metadata: { httpStatusCode: number } };
  }
  throw Error('Expected a refusal');
}
export async function sameFailure(
  studio: StudioCode,
  operation: string,
  direct: Promise<unknown>,
  request: Promise<unknown>,
) {
  const [reference, actual] = await Promise.all([refused(direct), refused(request)]);
  const { errors } = await api(studio);
  expect(reference.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  expect(actual.failure.operation).toBe(operation);
  expect(errors.reportedServiceCode(actual.failure)).toBe(reference.name);
  return actual.failure;
}
