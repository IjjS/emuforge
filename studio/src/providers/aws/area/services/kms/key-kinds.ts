import { GrantOperation, KeySpec, KeyUsageType, OriginType } from '@aws-sdk/client-kms';

// The kinds of key a form of KMS chooses from (issue 679, K1 and K3). The emulator accepts a key spec only with some
// key usages, and a grant only for the operations a key's usage allows; every other pair or operation it refuses
// ("KeyUsage X is not compatible with KeySpec Y", "Operation X is not permitted in a grant on …"). The sets are known,
// so the tables are static; the algorithms come from the `DescribeKey` reads of requirement §5, since no key exists yet
// when the create form opens.

/** The key usages the emulator takes for each key spec, in the order a field lists them. */
const USAGES: Readonly<Record<KeySpec, readonly KeyUsageType[]>> = {
  [KeySpec.SYMMETRIC_DEFAULT]: [KeyUsageType.ENCRYPT_DECRYPT],
  [KeySpec.RSA_2048]: [KeyUsageType.ENCRYPT_DECRYPT, KeyUsageType.SIGN_VERIFY],
  [KeySpec.RSA_3072]: [KeyUsageType.ENCRYPT_DECRYPT, KeyUsageType.SIGN_VERIFY],
  [KeySpec.RSA_4096]: [KeyUsageType.ENCRYPT_DECRYPT, KeyUsageType.SIGN_VERIFY],
  [KeySpec.ECC_NIST_P256]: [KeyUsageType.SIGN_VERIFY, KeyUsageType.KEY_AGREEMENT],
  [KeySpec.ECC_NIST_P384]: [KeyUsageType.SIGN_VERIFY, KeyUsageType.KEY_AGREEMENT],
  [KeySpec.ECC_NIST_P521]: [KeyUsageType.SIGN_VERIFY, KeyUsageType.KEY_AGREEMENT],
  [KeySpec.ECC_SECG_P256K1]: [KeyUsageType.SIGN_VERIFY],
  [KeySpec.ECC_NIST_EDWARDS25519]: [KeyUsageType.SIGN_VERIFY],
  [KeySpec.HMAC_224]: [KeyUsageType.GENERATE_VERIFY_MAC],
  [KeySpec.HMAC_256]: [KeyUsageType.GENERATE_VERIFY_MAC],
  [KeySpec.HMAC_384]: [KeyUsageType.GENERATE_VERIFY_MAC],
  [KeySpec.HMAC_512]: [KeyUsageType.GENERATE_VERIFY_MAC],
  [KeySpec.SM2]: [KeyUsageType.ENCRYPT_DECRYPT, KeyUsageType.SIGN_VERIFY, KeyUsageType.KEY_AGREEMENT],
  [KeySpec.ML_DSA_44]: [KeyUsageType.SIGN_VERIFY],
  [KeySpec.ML_DSA_65]: [KeyUsageType.SIGN_VERIFY],
  [KeySpec.ML_DSA_87]: [KeyUsageType.SIGN_VERIFY],
  [KeySpec.ML_KEM_512]: [KeyUsageType.ENCAPSULATE_DECAPSULATE],
  [KeySpec.ML_KEM_768]: [KeyUsageType.ENCAPSULATE_DECAPSULATE],
  [KeySpec.ML_KEM_1024]: [KeyUsageType.ENCAPSULATE_DECAPSULATE],
};

/** The key specs, `SYMMETRIC_DEFAULT` first and then in the order of `USAGES`. */
export const KEY_SPECS: readonly KeySpec[] = Object.keys(USAGES) as KeySpec[];

/** The spec a create form starts on, and the usage it then takes. */
export const DEFAULT_KEY_SPEC = KeySpec.SYMMETRIC_DEFAULT;

/** The algorithms the emulator reports for a spec with a usage, where a usage has them (requirement §5, K1). */
function algorithmsOf(spec: KeySpec, usage: KeyUsageType): readonly string[] {
  if (usage === KeyUsageType.GENERATE_VERIFY_MAC) return [spec.replace('HMAC_', 'HMAC_SHA_')];
  if (usage === KeyUsageType.ENCRYPT_DECRYPT) {
    if (spec === KeySpec.SYMMETRIC_DEFAULT) return ['SYMMETRIC_DEFAULT'];
    if (spec === KeySpec.SM2) return ['SM2PKE'];
    return ['RSAES_OAEP_SHA_1', 'RSAES_OAEP_SHA_256'];
  }
  if (usage === KeyUsageType.SIGN_VERIFY) {
    if (spec === KeySpec.SM2) return ['SM2DSA'];
    if (spec.startsWith('RSA_')) {
      return [
        'RSASSA_PKCS1_V1_5_SHA_256',
        'RSASSA_PKCS1_V1_5_SHA_384',
        'RSASSA_PKCS1_V1_5_SHA_512',
        'RSASSA_PSS_SHA_256',
        'RSASSA_PSS_SHA_384',
        'RSASSA_PSS_SHA_512',
      ];
    }
    if (spec === KeySpec.ECC_NIST_EDWARDS25519) return ['ED25519_PH_SHA_512', 'ED25519_SHA_512'];
    if (spec.startsWith('ML_DSA_')) return ['ML_DSA_SHAKE_256'];
    if (spec === KeySpec.ECC_NIST_P384) return ['ECDSA_SHA_384'];
    if (spec === KeySpec.ECC_NIST_P521) return ['ECDSA_SHA_512'];
    return ['ECDSA_SHA_256'];
  }
  return [];
}

/** The usages the emulator takes for `spec`, in the order a field lists them. */
export function usagesOf(spec: KeySpec): readonly KeyUsageType[] {
  return USAGES[spec];
}

/** The usage a spec of one usage is created with; `undefined` when the spec takes more than one. */
export function onlyUsageOf(spec: KeySpec): KeyUsageType | undefined {
  const usages = USAGES[spec];
  return usages.length === 1 ? usages[0] : undefined;
}

const USAGE_PHRASES: Readonly<Record<KeyUsageType, string>> = {
  [KeyUsageType.ENCRYPT_DECRYPT]: 'Encrypt and decrypt',
  [KeyUsageType.SIGN_VERIFY]: 'Sign and verify',
  [KeyUsageType.GENERATE_VERIFY_MAC]: 'Generate and verify MACs',
  [KeyUsageType.KEY_AGREEMENT]: 'Derive shared secrets',
  [KeyUsageType.ENCAPSULATE_DECAPSULATE]: 'Encapsulate and decapsulate shared secrets',
};

/** The sentence of a spec option: what its usages are, "Encrypt and decrypt, or sign and verify.". */
export function specDescription(spec: KeySpec): string {
  const phrases = USAGES[spec].map((usage, index) => {
    const phrase = USAGE_PHRASES[usage];
    return index === 0 ? phrase : `${phrase.charAt(0).toLowerCase()}${phrase.slice(1)}`;
  });
  if (phrases.length === 1) return `${phrases[0] ?? ''}.`;
  return `${phrases.slice(0, -1).join(', ')}, or ${phrases.at(-1) ?? ''}.`;
}

/** The sentence of a usage option for `spec`, with the algorithms the emulator reports for the pair. */
export function usageDescription(spec: KeySpec, usage: KeyUsageType): string {
  const phrase = USAGE_PHRASES[usage];
  if (usage === KeyUsageType.KEY_AGREEMENT) return `${phrase}. Algorithm: ECDH.`;
  if (usage === KeyUsageType.ENCAPSULATE_DECAPSULATE) return `${phrase}.`;
  const algorithms = algorithmsOf(spec, usage);
  return `${phrase}. Algorithms: ${algorithms.join(', ')}.`;
}

/** The text a field shows while a spec's usage is not chosen. */
export function usageNeeded(spec: string): string {
  return `Choose a key usage for ${spec}.`;
}

/** The usage to keep when the spec changes: the one the new spec also takes, else none; a lone usage is set. */
export function usageAfterSpecChange(spec: KeySpec, usage: KeyUsageType | undefined): KeyUsageType | undefined {
  const lone = onlyUsageOf(spec);
  if (lone !== undefined) return lone;
  return usage !== undefined && USAGES[spec].includes(usage) ? usage : undefined;
}

/** Where the key material of a key made here comes from. The other origins need a custom key store. */
export const KEY_ORIGINS = [
  { value: OriginType.AWS_KMS, label: 'Generated by KMS', description: 'KMS creates the key material.' },
  {
    value: OriginType.EXTERNAL,
    label: 'External',
    description: 'The key starts in PendingImport until you import material.',
  },
] as const;

export type KeyOrigin = (typeof KEY_ORIGINS)[number]['value'];

export const DEFAULT_KEY_ORIGIN: KeyOrigin = OriginType.AWS_KMS;

/** What a new key is without and with "Multi-Region key", in the Region it is created in. */
export function regionModes(region: string): { label: string; description: string }[] {
  return [
    { label: 'Single-Region', description: `Create a key in ${region}.` },
    { label: 'Multi-Region', description: `Create a primary key in ${region} that can have replicas.` },
  ];
}

/** The operations of a grant on every key, whatever its spec and usage. */
const EVERY_KEY: readonly GrantOperation[] = [
  GrantOperation.CreateGrant,
  GrantOperation.DescribeKey,
  GrantOperation.RetireGrant,
];

/** The operations of a grant the emulator permits for a key's usage, besides `EVERY_KEY` (probe-1 §6, probe-7, probe-8). */
function operationsOfUsage(spec: string | undefined, usage: string | undefined): readonly GrantOperation[] {
  switch (usage) {
    case KeyUsageType.ENCRYPT_DECRYPT:
      return spec === undefined || spec === KeySpec.SYMMETRIC_DEFAULT
        ? [
            GrantOperation.Decrypt,
            GrantOperation.Encrypt,
            GrantOperation.GenerateDataKey,
            GrantOperation.GenerateDataKeyPair,
            GrantOperation.GenerateDataKeyPairWithoutPlaintext,
            GrantOperation.GenerateDataKeyWithoutPlaintext,
            GrantOperation.ReEncryptFrom,
            GrantOperation.ReEncryptTo,
          ]
        : [
            GrantOperation.Decrypt,
            GrantOperation.Encrypt,
            GrantOperation.GetPublicKey,
            GrantOperation.ReEncryptFrom,
            GrantOperation.ReEncryptTo,
          ];
    case KeyUsageType.SIGN_VERIFY:
      return [GrantOperation.GetPublicKey, GrantOperation.Sign, GrantOperation.Verify];
    case KeyUsageType.GENERATE_VERIFY_MAC:
      return [GrantOperation.GenerateMac, GrantOperation.VerifyMac];
    case KeyUsageType.KEY_AGREEMENT:
      return [GrantOperation.DeriveSharedSecret, GrantOperation.GetPublicKey];
    case KeyUsageType.ENCAPSULATE_DECAPSULATE:
      return [GrantOperation.Decapsulate, GrantOperation.Encapsulate, GrantOperation.GetPublicKey];
    default:
      return [];
  }
}

/** The operations a grant on a key of this spec and usage can name, sorted by name. */
export function grantOperationsOf(spec: string | undefined, usage: string | undefined): GrantOperation[] {
  return [...operationsOfUsage(spec, usage), ...EVERY_KEY].sort((left, right) => left.localeCompare(right));
}

/** The sentence of an operation option. */
export function grantOperationDescription(operation: GrantOperation): string {
  return `The grant lets the grantee call ${operation} with this key.`;
}

/** The sentence of the allowed-operations field: which operations the key's spec and usage narrow it to. */
export function grantOperationsNarrowing(spec: string | undefined, usage: string | undefined): string | undefined {
  if (spec === undefined || usage === undefined) return undefined;
  const common = EVERY_KEY.join(', ');
  return `Only the operations a ${spec} key with the usage ${usage} allows in a grant are offered, besides ${common}, which every key allows.`;
}
