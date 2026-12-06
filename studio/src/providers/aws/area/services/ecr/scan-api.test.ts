import { DescribeImageScanFindingsCommand, StartImageScanCommand, type ECRClient } from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { RequestError } from '../../../../../lib/aws/request';
import { isScanRunning, readScan, startImageScan } from './scan-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:abcd';
const signal = new AbortController().signal;
const known = (value: string) => ({ kind: 'known', value });
const given = (value: string | undefined) => ({ kind: 'given', value });

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it.each([undefined, 'next'])('requests a findings page with token %s', async (token) => {
  send.mockResolvedValueOnce({});
  await readScan(endpoint, name, digest, token, signal);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImageScanFindingsCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    imageId: { imageDigest: digest },
    maxResults: 25,
    ...(token === undefined ? {} : { nextToken: token }),
  });
});

const absent = { kind: 'other', operation: 'DescribeImageScanFindings', code: 'ScanNotFoundException' } as const;

it('reads ScanNotFoundException as none', async () => {
  send.mockRejectedValueOnce(new RequestError(absent));
  await expect(readScan(endpoint, name, digest, undefined, signal)).resolves.toEqual({ kind: 'none' });
});

it('keeps a session refusal carrying the missing-scan code', async () => {
  send.mockRejectedValueOnce(new EngineCommandSessionRefusal({ Code: absent.code }));
  await expect(readScan(endpoint, name, digest, undefined, signal)).rejects.toMatchObject({
    failure: { ...absent, sessionRefused: true },
  });
});

it('keeps an abort reason carrying the missing-scan code', async () => {
  const controller = new AbortController();
  const reason = new RequestError(absent);
  send.mockImplementationOnce(() => {
    controller.abort(reason);
    return Promise.reject(reason);
  });
  await expect(readScan(endpoint, name, digest, undefined, controller.signal)).rejects.toBe(reason);
});

it.each(['ImageNotFoundException', 'OtherCode'])('keeps the read refusal %s', async (code) => {
  const failure = { ...absent, code, message: 'Could not read the scan' };
  send.mockRejectedValueOnce(new RequestError(failure));
  await expect(readScan(endpoint, name, digest, undefined, signal)).rejects.toMatchObject({ failure });
});

it('keeps the complete scan details and finding order, with counts ordered by severity', async () => {
  const completedAt = new Date(123_456);
  const first = {
    name: 'CVE-2',
    description: 'Finding details',
    uri: 'https://example.test/cve-2',
    severity: 'HIGH',
    attributes: [{ key: 'package_name', value: 'openssl' }, { key: 'package_version' }],
  };
  const second = { name: 'CVE-1', severity: 'CRITICAL' };
  send.mockResolvedValueOnce({
    imageScanStatus: { status: 'COMPLETE', description: 'Scan finished' },
    imageScanFindings: {
      imageScanCompletedAt: completedAt,
      findings: [first, second],
      findingSeverityCounts: { LOW: 1, CRITICAL: 2, NEW: 3, HIGH: 0 },
    },
    nextToken: 'page-two',
  });

  await expect(readScan(endpoint, name, digest, undefined, signal)).resolves.toStrictEqual({
    kind: 'scan',
    status: known('COMPLETE'),
    description: 'Scan finished',
    completedAt,
    counts: [
      { severity: known('CRITICAL'), count: 2 },
      { severity: known('HIGH'), count: 0 },
      { severity: known('LOW'), count: 1 },
      { severity: given('NEW'), count: 3 },
    ],
    findings: [
      {
        ...first,
        severity: known('HIGH'),
        attributes: [
          { key: 'package_name', value: 'openssl' },
          { key: 'package_version', value: undefined },
        ],
      },
      {
        ...second,
        severity: known('CRITICAL'),
        description: undefined,
        uri: undefined,
        attributes: [],
      },
    ],
    next: 'page-two',
  });
});

it('keeps a failed scan and its description without findings or counts', async () => {
  send.mockResolvedValueOnce({ imageScanStatus: { status: 'FAILED', description: 'Scan failed' } });
  await expect(readScan(endpoint, name, digest, undefined, signal)).resolves.toStrictEqual({
    kind: 'scan',
    status: known('FAILED'),
    description: 'Scan failed',
    completedAt: undefined,
    counts: [],
    findings: [],
    next: undefined,
  });
});

it.each([
  ['PENDING', true],
  ['IN_PROGRESS', true],
  ['COMPLETE', false],
  ['FAILED', false],
  ['UNSUPPORTED_IMAGE', false],
  ['ACTIVE', false],
  ['SCAN_ELIGIBILITY_EXPIRED', false],
  ['FINDINGS_UNAVAILABLE', false],
  ['LIMIT_EXCEEDED', false],
  ['IMAGE_ARCHIVED', false],
] as const)('classifies %s and decides whether to keep scanning', async (status, running) => {
  send.mockResolvedValueOnce({ imageScanStatus: { status } });
  const result = await readScan(endpoint, name, digest, undefined, signal);
  expect(result).toMatchObject({ kind: 'scan', status: known(status) });
  if (result.kind !== 'scan') throw new Error('Expected a scan');
  expect(isScanRunning(result.status)).toBe(running);
});

it.each(['NEW', undefined])('preserves a given status %s without polling', async (status) => {
  send.mockResolvedValueOnce({ imageScanStatus: status === undefined ? undefined : { status } });
  const result = await readScan(endpoint, name, digest, undefined, signal);
  expect(result).toMatchObject({ kind: 'scan', status: given(status) });
  if (result.kind !== 'scan') throw new Error('Expected a scan');
  expect(isScanRunning(result.status)).toBe(false);
});

it('classifies each finding severity and reads an empty map as no counts', async () => {
  const severities = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL', 'UNDEFINED'];
  send.mockResolvedValueOnce({
    imageScanFindings: {
      findings: [...severities, 'NEW'].map((severity) => ({ severity })),
      findingSeverityCounts: {},
    },
  });
  const result = await readScan(endpoint, name, digest, undefined, signal);
  expect(result).toMatchObject({ kind: 'scan', counts: [] });
  if (result.kind !== 'scan') throw new Error('Expected a scan');
  expect(result.findings.map(({ severity }) => severity)).toEqual([...severities.map(known), given('NEW')]);
});

it('starts a scan by digest and classifies the status in the answer', async () => {
  send.mockResolvedValueOnce({ imageScanStatus: { status: 'PENDING' } });
  await expect(startImageScan(endpoint, name, digest, signal)).resolves.toEqual(known('PENDING'));
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(StartImageScanCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    imageId: { imageDigest: digest },
  });
});

it.each(['LimitExceededException', 'UnsupportedImageTypeException', 'ImageArchivedException'])(
  'keeps the start refusal %s',
  async (code) => {
    send.mockRejectedValueOnce({ name: code, $fault: 'client', $metadata: { httpStatusCode: 400 } });
    await expect(startImageScan(endpoint, name, digest, signal)).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'StartImageScan', code },
    });
  },
);
