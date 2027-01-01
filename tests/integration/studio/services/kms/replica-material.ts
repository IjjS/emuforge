import type { KMS } from '@aws-sdk/client-kms';
import { B, create, external, replicate, rotate, inventory } from './regional';
import { fresh, install } from './packages';

export async function replicaFixture(a: KMS, b: KMS, activate = true) {
  const original = fresh(),
    next = fresh();
  const id = await create(a, { ...external, MultiRegion: true });
  await install(a, id, original);
  await replicate(a, b, id, B);
  if (activate) await install(b, id, original);
  async function read() {
    return { primary: await inventory(a, id), replica: await inventory(b, id) };
  }
  async function advance(stageLocally: boolean, another: boolean) {
    const target = await install(a, id, next, true);
    await rotate(a, id);
    if (stageLocally) await install(b, id, next, true);
    const pending = another ? await install(a, id, fresh(), true) : undefined;
    return { target, pending };
  }
  return { id, original, next, read, advance };
}
