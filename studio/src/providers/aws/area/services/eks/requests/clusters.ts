import {
  AssociateEncryptionConfigCommand,
  CreateClusterCommand,
  DeleteClusterCommand,
  DeregisterClusterCommand,
  DescribeClusterCommand,
  ListClustersCommand,
  RegisterClusterCommand,
  UpdateClusterConfigCommand,
  type ActiveCertificateAuthority,
  type Cluster,
  type ConnectorConfigResponse,
  type CreateClusterRequest,
  type EncryptionConfig,
  type RegisterClusterRequest,
  type UpdateClusterConfigRequest,
} from '@aws-sdk/client-eks';

import type { TokenPage } from '../../../components/use-token-listing';
import { OPERATIONS, readRecord, sendEks, unreadable, type RecordRead } from './client';
import { submittedUpdate, type UpdateRecord } from './updates';

/** A cluster as the screens hold it: as returned, without certificate data or an activation code. */
export type ClusterRecord = Omit<
  Cluster,
  'name' | 'certificateAuthority' | 'connectorConfig' | 'clientRequestToken'
> & {
  name: string;
  certificateAuthority?: { active?: ActiveCertificateAuthority };
  connectorConfig?: Omit<ConnectorConfigResponse, 'activationCode'>;
};

/** What a registration returns once. Hand it to its one consumer and keep it out of every cache. */
export interface RegistrationReceipt {
  name: string;
  activationId: string | undefined;
  activationCode: string | undefined;
  activationExpiry: Date | undefined;
}

export type CreateClusterInput = Omit<CreateClusterRequest, 'clientRequestToken' | 'bootstrapSelfManagedAddons'>;
export type RegisterClusterInput = Omit<RegisterClusterRequest, 'clientRequestToken'>;
export type UpdateClusterConfigInput = Omit<UpdateClusterConfigRequest, 'clientRequestToken'>;

const CLUSTERS_PAGE_SIZE = 4;

function clusterRecord(operation: string, cluster: Cluster | undefined, expected: string): ClusterRecord {
  if (cluster?.name !== expected) {
    throw unreadable(operation, 'The response did not identify the requested cluster.');
  }
  const { certificateAuthority: authority, connectorConfig, ...record } = cluster;
  delete record.clientRequestToken;
  const connector = connectorConfig && { ...connectorConfig };
  delete connector?.activationCode;
  return {
    ...record,
    name: expected,
    ...(authority && { certificateAuthority: authority.active ? { active: authority.active } : {} }),
    ...(connector && { connectorConfig: connector }),
  };
}

/** Cluster names, registrations included, in the emulator's order. */
export async function listClusters(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<string>> {
  const command = new ListClustersCommand({
    include: ['all'],
    maxResults: CLUSTERS_PAGE_SIZE,
    ...(token === undefined ? {} : { nextToken: token }),
  });
  const { clusters, nextToken } = await sendEks(
    endpoint,
    OPERATIONS.listClusters,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return { items: clusters ?? [], ...(nextToken ? { next: nextToken } : {}) };
}

export async function describeCluster(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<RecordRead<ClusterRecord, 'cluster'>> {
  const command = new DescribeClusterCommand({ name });
  const read = await readRecord(
    endpoint,
    OPERATIONS.describeCluster,
    'cluster',
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return read.found
    ? { found: true, value: clusterRecord(OPERATIONS.describeCluster, read.value.cluster, name) }
    : read;
}

/** The accepted cluster, usually still being created. */
export async function createCluster(
  endpoint: string,
  input: CreateClusterInput,
  signal: AbortSignal,
): Promise<ClusterRecord> {
  const command = new CreateClusterCommand(input);
  const { cluster } = await sendEks(
    endpoint,
    OPERATIONS.createCluster,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return clusterRecord(OPERATIONS.createCluster, cluster, input.name ?? '');
}

export async function registerCluster(
  endpoint: string,
  input: RegisterClusterInput,
  signal: AbortSignal,
): Promise<RegistrationReceipt> {
  const command = new RegisterClusterCommand(input);
  const { cluster } = await sendEks(
    endpoint,
    OPERATIONS.registerCluster,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const { name } = clusterRecord(OPERATIONS.registerCluster, cluster, input.name ?? '');
  return {
    name,
    activationId: cluster?.connectorConfig?.activationId,
    activationCode: cluster?.connectorConfig?.activationCode,
    activationExpiry: cluster?.connectorConfig?.activationExpiry,
  };
}

export async function deleteCluster(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  const command = new DeleteClusterCommand({ name });
  await sendEks(
    endpoint,
    OPERATIONS.deleteCluster,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}

export async function deregisterCluster(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  const command = new DeregisterClusterCommand({ name });
  await sendEks(
    endpoint,
    OPERATIONS.deregisterCluster,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}

export async function updateClusterConfig(
  endpoint: string,
  input: UpdateClusterConfigInput,
  signal: AbortSignal,
): Promise<UpdateRecord> {
  const command = new UpdateClusterConfigCommand(input);
  const { update } = await sendEks(
    endpoint,
    OPERATIONS.updateClusterConfig,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return submittedUpdate(OPERATIONS.updateClusterConfig, update);
}

/** The one entry EKS accepts: secrets, with the ARN of a KMS key. */
export function secretsEncryption(keyArn: string): EncryptionConfig[] {
  return [{ resources: ['secrets'], provider: { keyArn } }];
}

export async function associateEncryptionConfig(
  endpoint: string,
  clusterName: string,
  keyArn: string,
  signal: AbortSignal,
): Promise<UpdateRecord> {
  const command = new AssociateEncryptionConfigCommand({ clusterName, encryptionConfig: secretsEncryption(keyArn) });
  const { update } = await sendEks(
    endpoint,
    OPERATIONS.associateEncryptionConfig,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return submittedUpdate(OPERATIONS.associateEncryptionConfig, update);
}
