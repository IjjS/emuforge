import { type Ctx, expect } from '../../support/check';
import { ownEmulatorStudio } from '../../support/request-check';
import { regional, B } from './regional';

// Only types refer to the checkout here. Runtime loads go through the guarded engine fixture.
export async function request(ctx: Ctx) {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const source = 'providers/aws/area/services/kms/';
  return {
    ...regional(ctx, emulatorPort),
    e: studio.endpoint,
    s: studio.signal,
    scope: [studio.signal, B] as const,
    api: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/api')>(source + 'api.ts'),
    labels: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/labels-api')>(
        source + 'labels-api.ts',
      ),
    access: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/access-api')>(
        source + 'access-api.ts',
      ),
    life: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/lifecycle-api')>(
        source + 'lifecycle-api.ts',
      ),
    rotation: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/rotation-api')>(
        source + 'rotation-api.ts',
      ),
    targets: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/alias-target-choices')>(
        source + 'alias-target-choices.ts',
      ),
    material: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/material-api')>(
        source + 'material-api.ts',
      ),
    imports: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/import-api')>(
        source + 'import-api.ts',
      ),
    replicas: () =>
      studio.load<typeof import('../../../../../studio/src/providers/aws/area/services/kms/replica-api')>(
        source + 'replica-api.ts',
      ),
  };
}
export async function refused(call: Promise<unknown>, operation: string) {
  await expect(call).rejects.toMatchObject({ failure: { operation, kind: 'other' } });
}
