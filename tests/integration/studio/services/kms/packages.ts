import type { KMS } from '@aws-sdk/client-kms';
import { constants, publicEncrypt, randomBytes } from 'node:crypto';
import { EnvError } from '../../support/check';
import { create, external, rotate } from './regional';

export const fresh = () => randomBytes(32);
export const future = () => new Date(Math.floor(Date.now() / 60000) * 60000 + 86400000);

// Nothing in the thrown errors or in a Playwright step may include a package or its inputs.
export async function prepare(k: KMS, KeyId: string, bytes = fresh(), unsupported = false) {
  try {
    const p = await k.getParametersForImport({
      KeyId,
      WrappingAlgorithm: unsupported ? 'RSAES_PKCS1_V1_5' : 'RSAES_OAEP_SHA_256',
      WrappingKeySpec: 'RSA_2048',
    });
    if (!p.PublicKey || !p.ImportToken) throw new Error();
    const wrappedMaterial = publicEncrypt(
      {
        key: Buffer.from(p.PublicKey),
        format: 'der',
        type: 'spki',
        ...(unsupported
          ? { padding: constants.RSA_PKCS1_PADDING }
          : { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }),
      },
      bytes,
    );
    return { wrappedMaterial, importToken: Buffer.from(p.ImportToken) };
  } catch {
    throw new EnvError('Local package preparation failed');
  }
}
export async function install(k: KMS, KeyId: string, bytes = fresh(), stage = false, ValidTo?: Date) {
  const p = await prepare(k, KeyId, bytes);
  try {
    const r = await k.importKeyMaterial({
      KeyId,
      ImportToken: p.importToken,
      EncryptedKeyMaterial: p.wrappedMaterial,
      ...(stage ? { ImportType: 'NEW_KEY_MATERIAL' as const } : {}),
      ExpirationModel: ValidTo ? 'KEY_MATERIAL_EXPIRES' : 'KEY_MATERIAL_DOES_NOT_EXPIRE',
      ValidTo,
    });
    return r.KeyMaterialId;
  } catch {
    throw new EnvError('Local fixture import failed');
  }
}
export async function versions(k: KMS, n: number) {
  const id = await create(k, external);
  await install(k, id);
  for (let i = 1; i < n; i++) {
    await install(k, id, fresh(), true);
    await rotate(k, id);
  }
  return id;
}
