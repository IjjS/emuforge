import {
  CreateKeyPairCommand,
  DeleteKeyPairCommand,
  DescribeKeyPairsCommand,
  ImportKeyPairCommand,
  type CreateKeyPairCommandInput,
  type ImportKeyPairCommandInput,
  type KeyPairInfo,
  type TagSpecification,
} from '@aws-sdk/client-ec2';

import { sendEc2, tagsOf, text, withValues, type Tag } from '../../lib/ec2-client';
import type { TagRow } from '../../lib/tag-rows';

// The calls of EC2's key pair screens, S8 and S9 (issue 553, design task 5), through the engine as every API file of
// the folder sends them (`api.ts`, `sendEc2`), mapped to plain typed results. `DescribeKeyPairs` has no pages: one
// answer holds every key pair. The private key of a create is in that one answer only; it is handed to the caller and
// kept nowhere here.

/** The operations of the key pair screens, as a failure names them. */
export const KEY_PAIR_OPERATIONS = {
  describeKeyPairs: 'DescribeKeyPairs',
  createKeyPair: 'CreateKeyPair',
  importKeyPair: 'ImportKeyPair',
  deleteKeyPair: 'DeleteKeyPair',
} as const;

/** A key pair's type, as the API names it. */
export type KeyType = 'rsa' | 'ed25519';

/** A private key's format, as the API names it. */
export type KeyFormat = 'pem' | 'ppk';

/** A key pair as S8 shows it. A value the answer lacks is absent. */
export interface KeyPair {
  name: string;
  id?: string;
  type?: string;
  fingerprint?: string;
  createdAt?: Date;
  /** Absent for a key pair without a tag. */
  tags?: Tag[];
}

function keyPairOf(raw: KeyPairInfo): KeyPair | undefined {
  const name = text(raw.KeyName);
  if (name === undefined) {
    return undefined;
  }
  const keyPair: KeyPair = { name };
  const id = text(raw.KeyPairId);
  if (id !== undefined) {
    keyPair.id = id;
  }
  const type = text(raw.KeyType);
  if (type !== undefined) {
    keyPair.type = type;
  }
  const fingerprint = text(raw.KeyFingerprint);
  if (fingerprint !== undefined) {
    keyPair.fingerprint = fingerprint;
  }
  if (raw.CreateTime instanceof Date && !Number.isNaN(raw.CreateTime.getTime())) {
    keyPair.createdAt = raw.CreateTime;
  }
  const tags = tagsOf(raw.Tags);
  if (tags.length > 0) {
    keyPair.tags = tags;
  }
  return keyPair;
}

/** S8's read: one `DescribeKeyPairs`, every key pair in the answer's order. */
export async function listKeyPairs(endpoint: string, signal: AbortSignal): Promise<KeyPair[]> {
  const output = await sendEc2(
    endpoint,
    KEY_PAIR_OPERATIONS.describeKeyPairs,
    (client, abortSignal) => client.send(new DescribeKeyPairsCommand({}), { abortSignal }),
    signal,
  );
  return (output.KeyPairs ?? []).flatMap((raw) => {
    const keyPair = keyPairOf(raw);
    return keyPair === undefined ? [] : [keyPair];
  });
}

/** What S9 creates. */
export interface NewKeyPair {
  name: string;
  type: KeyType;
  format: KeyFormat;
  tags?: readonly TagRow[];
}

function keyPairTagSpecifications(tags: readonly TagRow[] | undefined): TagSpecification[] | undefined {
  if (!tags?.length) return undefined;
  return [{ ResourceType: 'key-pair', Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }];
}

/**
 * The answer of a create: the private key, exactly as it came, with the key pair's fingerprint and ID; an answer
 * without a private key has none, never an empty one.
 */
export interface CreatedKeyPair {
  name: string;
  privateKey?: string;
  fingerprint?: string;
  id?: string;
}

/** `CreateKeyPair` with `KeyName`, `KeyType` and `KeyFormat`. */
export async function createKeyPair(
  endpoint: string,
  keyPair: NewKeyPair,
  signal: AbortSignal,
): Promise<CreatedKeyPair> {
  const output = await sendEc2(
    endpoint,
    KEY_PAIR_OPERATIONS.createKeyPair,
    (client, abortSignal) =>
      client.send(
        new CreateKeyPairCommand(
          withValues<CreateKeyPairCommandInput>(
            { KeyName: keyPair.name, KeyType: keyPair.type, KeyFormat: keyPair.format },
            { TagSpecifications: keyPairTagSpecifications(keyPair.tags) },
          ),
        ),
        { abortSignal },
      ),
    signal,
  );
  const created: CreatedKeyPair = { name: text(output.KeyName) ?? keyPair.name };
  const privateKey = text(output.KeyMaterial);
  if (privateKey !== undefined) {
    created.privateKey = privateKey;
  }
  const fingerprint = text(output.KeyFingerprint);
  if (fingerprint !== undefined) {
    created.fingerprint = fingerprint;
  }
  const id = text(output.KeyPairId);
  if (id !== undefined) {
    created.id = id;
  }
  return created;
}

/**
 * The UTF-8 bytes of `value`, as this realm's `Uint8Array`: the SDK sends a blob only when it is one, and an
 * encoder's array may come from another realm (a test's document).
 */
function bytesOf(value: string): Uint8Array {
  return Uint8Array.from(new TextEncoder().encode(value));
}

/** `ImportKeyPair` with `KeyName` and `PublicKeyMaterial`, the bytes of the text as it was given. */
export async function importKeyPair(
  endpoint: string,
  name: string,
  publicKey: string,
  signal: AbortSignal,
  tags?: readonly TagRow[],
): Promise<void> {
  await sendEc2(
    endpoint,
    KEY_PAIR_OPERATIONS.importKeyPair,
    (client, abortSignal) =>
      client.send(
        new ImportKeyPairCommand(
          withValues<ImportKeyPairCommandInput>(
            { KeyName: name, PublicKeyMaterial: bytesOf(publicKey) },
            { TagSpecifications: keyPairTagSpecifications(tags) },
          ),
        ),
        { abortSignal },
      ),
    signal,
  );
}

/** `DeleteKeyPair` by `KeyName`. */
export async function deleteKeyPair(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    KEY_PAIR_OPERATIONS.deleteKeyPair,
    (client, abortSignal) => client.send(new DeleteKeyPairCommand({ KeyName: name }), { abortSignal }),
    signal,
  );
}
