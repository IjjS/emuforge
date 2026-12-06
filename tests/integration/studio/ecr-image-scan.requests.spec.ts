// Request checks of the scan on an ECR image's own page (issue 758, test-criteria/ecr.md, "Request checks"):
// `scan-api.ts`, a scan never started read as none, and a scan Studio started read until it is no longer running, to
// its end complete (a scannable image) or failed (an image with no package database).
//
// The status, description, completion date, counts and findings of a scan are read from the emulator in the run
// (`services/ecr/ecr-direct.ts`); a status is told by the words Studio shows for it (`WORDS`), never by the emulator's
// value. A scan ends within seconds on the emulator (probe 1D); the bound only keeps a read from waiting for ever.

import { expect, test } from './support/request-check';
import { given, imageFormat, readUntil, scanApi, time, WORDS, type ScanRead } from './services/ecr/ecr-requests';

type Scan = Extract<ScanRead, { kind: 'scan' }>;

/** A scan as Studio read it; the check fails when Studio read none. */
function scanOf(read: ScanRead, what: string): Scan {
  if (read.kind !== 'scan') throw new Error(`${what}: Studio read no scan`);
  return read;
}

test('studio.ecr-request-read-scan-none', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await scanApi(studio);
  const name = `${g.prefix}-sn`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'v1');

  expect(
    await api.readScan(studio.endpoint, name, digest, undefined, studio.signal),
    'none, not a failure',
  ).toEqual({ kind: 'none' });
});

/**
 * Starts a scan of `digest` with Studio's function and reads it with Studio's function, from no token, until it is no
 * longer running; asserts the start and every read before the last, and gives the last.
 */
async function scannedToTheEnd(
  studio: Parameters<typeof scanApi>[0],
  name: string,
  digest: string,
): Promise<Scan> {
  const api = await scanApi(studio);
  const words = await imageFormat(studio);
  const started = await api.startImageScan(studio.endpoint, name, digest, studio.signal);
  expect(started.kind, 'the start answers a known status').toBe('known');
  expect(api.isScanRunning(started), 'held running').toBe(true);

  const reads = await readUntil(
    `the scan of ${digest}`,
    async () => scanOf(await api.readScan(studio.endpoint, name, digest, undefined, studio.signal), 'a read'),
    (scan) => !api.isScanRunning(scan.status),
  );
  for (const scan of reads.slice(0, -1)) {
    expect(scan.status.kind, 'each read before: a known status').toBe('known');
    expect(api.isScanRunning(scan.status), 'each read before: held running').toBe(true);
    expect([WORDS.pending, WORDS.inProgress], 'each read before: pending or in progress').toContain(
      words.scanStatusText(scan.status),
    );
  }
  return reads.at(-1)!;
}

test('studio.ecr-request-start-scan-and-read-complete', async ({ ctx, studio }) => {
  const g = given(ctx);
  const name = `${g.prefix}-sc`;
  await g.make(name);
  const { digest } = await g.scannableImage(name, 'v1');

  const last = await scannedToTheEnd(studio, name, digest);
  const direct = await g.scanOf(name, digest);
  expect(
    (await imageFormat(studio)).scanStatusText(last.status),
    `the known status complete (the description the emulator gives: ${String(last.description)})`,
  ).toBe(WORDS.complete);
  expect(
    {
      status: last.status,
      description: last.description,
      completed: time(last.completedAt),
      counts: last.counts.map(({ severity, count }) => [severity.value, count]).sort(),
      findings: last.findings.map((finding) => [finding.name, finding.uri, finding.severity.value]),
      next: last.next,
    },
    'the status, description, completion date, counts (their order is a unit line) and findings the emulator reports, no next token',
  ).toEqual({
    status: { kind: 'known', value: direct.imageScanStatus?.status },
    description: direct.imageScanStatus?.description,
    completed: time(direct.imageScanFindings?.imageScanCompletedAt),
    counts: Object.entries(direct.imageScanFindings?.findingSeverityCounts ?? {}).sort(),
    findings: (direct.imageScanFindings?.findings ?? []).map((finding) => [finding.name, finding.uri, finding.severity]),
    next: undefined,
  });
  expect(last.completedAt, 'a completed scan has a completion date').toBeInstanceOf(Date);
});

test('studio.ecr-request-start-scan-and-read-failed', async ({ ctx, studio }) => {
  const g = given(ctx);
  const name = `${g.prefix}-sf`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'v1');

  const last = await scannedToTheEnd(studio, name, digest);
  const direct = await g.scanOf(name, digest);
  expect((await imageFormat(studio)).scanStatusText(last.status), 'the known status failed').toBe(WORDS.failed);
  expect(
    { status: last.status, description: last.description, findings: last.findings, next: last.next },
    'with the status and description the emulator reports, no findings and no next token',
  ).toEqual({
    status: { kind: 'known', value: direct.imageScanStatus?.status },
    description: direct.imageScanStatus?.description,
    findings: [],
    next: undefined,
  });
  expect(direct.imageScanFindings?.findings ?? [], 'the emulator reports no findings either').toEqual([]);
});
