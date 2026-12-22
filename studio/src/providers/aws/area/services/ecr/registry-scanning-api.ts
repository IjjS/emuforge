import {
  GetRegistryScanningConfigurationCommand,
  PutRegistryScanningConfigurationCommand,
  type GetRegistryScanningConfigurationResponse,
  type ScanFrequency,
  type ScanType,
} from '@aws-sdk/client-ecr';

import { sendEcr } from './client';

export const GET_REGISTRY_SCANNING = 'GetRegistryScanningConfiguration';
export const PUT_REGISTRY_SCANNING = 'PutRegistryScanningConfiguration';

export interface ScanningReplacement {
  scanType: ScanType;
  rules: {
    scanFrequency: ScanFrequency;
    repositoryFilters: { filter: string; filterType: 'WILDCARD' }[];
  }[];
}

export function scanFrequencies(scanType: ScanType): readonly ScanFrequency[] {
  return scanType === 'BASIC' ? ['SCAN_ON_PUSH', 'MANUAL'] : ['SCAN_ON_PUSH', 'CONTINUOUS_SCAN'];
}

export function compatibleScanFrequency(
  scanType: ScanType,
  frequency: ScanFrequency | undefined,
): ScanFrequency | undefined {
  return frequency !== undefined && scanFrequencies(scanType).includes(frequency) ? frequency : undefined;
}

export async function readScanning(
  endpoint: string,
  signal: AbortSignal,
): Promise<GetRegistryScanningConfigurationResponse> {
  const { registryId, scanningConfiguration } = await sendEcr(
    endpoint,
    GET_REGISTRY_SCANNING,
    (client, abortSignal) => client.send(new GetRegistryScanningConfigurationCommand({}), { abortSignal }),
    signal,
  );
  return { registryId, scanningConfiguration };
}

export function putScanning(endpoint: string, input: ScanningReplacement, signal: AbortSignal) {
  return sendEcr(
    endpoint,
    PUT_REGISTRY_SCANNING,
    (client, abortSignal) => client.send(new PutRegistryScanningConfigurationCommand(input), { abortSignal }),
    signal,
  );
}
