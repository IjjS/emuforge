import { DescribeImageScanFindingsCommand, StartImageScanCommand, type ImageScanFinding } from '@aws-sdk/client-ecr';

import { classify, type Classified } from './classify';
import { sendEcr } from './client';
import { policyNotFound } from './policy-api';

export const DESCRIBE_IMAGE_SCAN_FINDINGS = 'DescribeImageScanFindings';
export const START_IMAGE_SCAN = 'StartImageScan';

const PAGE_SIZE = 25;
const SCAN_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETE',
  'FAILED',
  'UNSUPPORTED_IMAGE',
  'ACTIVE',
  'SCAN_ELIGIBILITY_EXPIRED',
  'FINDINGS_UNAVAILABLE',
  'LIMIT_EXCEEDED',
  'IMAGE_ARCHIVED',
] as const;
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL', 'UNDEFINED'] as const;

export type ScanStatus = Classified<(typeof SCAN_STATUSES)[number], string | undefined>;
export type Severity = Classified<(typeof SEVERITIES)[number], string | undefined>;
export type ScanFinding = Omit<ImageScanFinding, 'severity' | 'attributes'> & {
  severity: Severity;
  attributes: NonNullable<ImageScanFinding['attributes']>;
};

export type ScanRead =
  | { kind: 'none' }
  | {
      kind: 'scan';
      status: ScanStatus;
      description: string | undefined;
      completedAt: Date | undefined;
      counts: { severity: Severity; count: number }[];
      findings: ScanFinding[];
      next: string | undefined;
    };

function severityCounts(counts: Readonly<Record<string, number | undefined>>) {
  const ordered = new Map<string, number>();
  for (const severity of SEVERITIES) {
    const count = counts[severity];
    if (count !== undefined) ordered.set(severity, count);
  }
  for (const [severity, count] of Object.entries(counts)) {
    if (count !== undefined && !ordered.has(severity)) ordered.set(severity, count);
  }
  return Array.from(ordered, ([severity, count]) => ({ severity: classify(SEVERITIES, severity), count }));
}

export async function readScan(
  endpoint: string,
  name: string,
  digest: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<ScanRead> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_IMAGE_SCAN_FINDINGS,
    (client, abortSignal) =>
      client.send(
        new DescribeImageScanFindingsCommand({
          repositoryName: name,
          imageId: { imageDigest: digest },
          maxResults: PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  ).catch((error: unknown) => policyNotFound(error, signal, 'ScanNotFoundException'));
  if (output === undefined) return { kind: 'none' };

  const findings = output.imageScanFindings;
  return {
    kind: 'scan',
    status: classify(SCAN_STATUSES, output.imageScanStatus?.status),
    description: output.imageScanStatus?.description,
    completedAt: findings?.imageScanCompletedAt,
    counts: severityCounts(findings?.findingSeverityCounts ?? {}),
    findings: (findings?.findings ?? []).map(({ name, description, uri, severity, attributes }) => ({
      name,
      description,
      uri,
      severity: classify(SEVERITIES, severity),
      attributes: (attributes ?? []).map(({ key, value }) => ({ key, value })),
    })),
    next: output.nextToken,
  };
}

export async function startImageScan(
  endpoint: string,
  name: string,
  digest: string,
  signal: AbortSignal,
): Promise<ScanStatus> {
  const output = await sendEcr(
    endpoint,
    START_IMAGE_SCAN,
    (client, abortSignal) =>
      client.send(new StartImageScanCommand({ repositoryName: name, imageId: { imageDigest: digest } }), {
        abortSignal,
      }),
    signal,
  );
  return classify(SCAN_STATUSES, output.imageScanStatus?.status);
}

export function isScanRunning(status: ScanStatus): boolean {
  return status.kind === 'known' && (status.value === 'PENDING' || status.value === 'IN_PROGRESS');
}
