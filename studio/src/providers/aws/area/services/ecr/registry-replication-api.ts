import {
  DescribeRegistryCommand,
  PutReplicationConfigurationCommand,
  type PutReplicationConfigurationCommandInput,
  type ReplicationRule,
} from '@aws-sdk/client-ecr';

import { sendEcr } from './client';

export { listRoutingRegions } from '../../lib/ec2-regions';

export const DESCRIBE_REGISTRY = 'DescribeRegistry';
export const PUT_REPLICATION = 'PutReplicationConfiguration';

export interface ReplicationRead {
  registryId: string | undefined;
  rules: ReplicationRule[] | undefined;
}

export async function readReplication(endpoint: string, signal: AbortSignal): Promise<ReplicationRead> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_REGISTRY,
    (client, abortSignal) => client.send(new DescribeRegistryCommand({}), { abortSignal }),
    signal,
  );
  const configuration = output.replicationConfiguration;
  return {
    registryId: output.registryId,
    rules: configuration === undefined ? undefined : (configuration.rules ?? []),
  };
}

export async function putReplication(
  endpoint: string,
  input: PutReplicationConfigurationCommandInput,
  signal: AbortSignal,
): Promise<void> {
  await sendEcr(
    endpoint,
    PUT_REPLICATION,
    (client, abortSignal) => client.send(new PutReplicationConfigurationCommand(input), { abortSignal }),
    signal,
  );
}
