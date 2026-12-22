import type { RegistryScanningConfiguration, ScanFrequency, ScanType } from '@aws-sdk/client-ecr';

import { compatibleScanFrequency, type ScanningReplacement } from './registry-scanning-api';

export interface FilterField {
  id: number;
  value: string;
}

export interface RuleField {
  id: number;
  frequency: ScanFrequency | undefined;
  startingFrequency?: ScanFrequency | undefined;
  startingFrequencyCleared?: boolean;
  filters: FilterField[];
}

export interface ScanningDraft {
  scanType: ScanType | undefined;
  rules: RuleField[];
}

export function scanningDraft(configuration: RegistryScanningConfiguration | undefined): ScanningDraft {
  return {
    scanType: configuration?.scanType,
    rules: (configuration?.rules ?? []).map(({ scanFrequency, repositoryFilters }, index) => ({
      id: -index,
      frequency: scanFrequency,
      startingFrequency: scanFrequency,
      filters: (repositoryFilters ?? []).map(({ filter }, position) => ({ id: -position, value: filter ?? '' })),
    })),
  };
}

export function changeScanType(draft: ScanningDraft, scanType: ScanType, startingType: ScanType | undefined) {
  return {
    scanType,
    rules: draft.rules.map((rule) => {
      const compatible = compatibleScanFrequency(scanType, rule.frequency);
      if (scanType === startingType) {
        return {
          ...rule,
          frequency: compatible ?? (rule.startingFrequencyCleared ? rule.startingFrequency : undefined),
          startingFrequencyCleared: false,
        };
      }
      return {
        ...rule,
        frequency: compatible,
        startingFrequencyCleared:
          rule.startingFrequencyCleared ||
          (rule.frequency !== undefined && rule.frequency === rule.startingFrequency && compatible === undefined),
      };
    }),
  };
}

export function scanningReplacement({ scanType, rules }: ScanningDraft): ScanningReplacement | undefined {
  if (scanType === undefined) return undefined;
  const replacement: ScanningReplacement = { scanType, rules: [] };
  for (const { frequency, filters } of rules) {
    if (frequency === undefined || filters.some(({ value }) => value === '')) return undefined;
    replacement.rules.push({
      scanFrequency: frequency,
      repositoryFilters: filters.map(({ value }) => ({ filter: value, filterType: 'WILDCARD' })),
    });
  }
  return replacement;
}
