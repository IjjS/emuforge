// Request checks of the referrers, signing status and replication status on an ECR image's own page (issue 758,
// test-criteria/ecr.md, "Request checks"): `referrers-api.ts`, an image's referrers of every status over their pages,
// and `image-status-api.ts`, an image's signing and replication rows read until they end.
//
// A referrer is an OCI image manifest pushed outside whose `subject` names the image; a digest, a media type, a size,
// annotations, a status, a signing profile, a failure's code and reason, a region and a registry are read from the
// emulator in the run (`services/ecr/ecr-direct.ts`). A status is told by the words Studio shows for it (`WORDS`),
// never by the emulator's value. The signing and the replication configuration are settings the registry has one
// of, so those two checks run on an emulator of their own (`own-emulator`) and clear the setting in their cleanup.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { REFERRER_TYPE, REGION } from './services/ecr/ecr-direct';
import {
  given,
  imageFormat,
  imageStatusApi,
  ownGiven,
  pagesOf,
  readUntil,
  referrersApi,
  WORDS,
  type Referrer,
} from './services/ecr/ecr-requests';

/** The region the replication check replicates to: another region of the emulator's account than `REGION`. */
const OTHER_REGION = 'us-west-2';

test('studio.ecr-request-list-referrers', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await referrersApi(studio);
  const words = await imageFormat(studio);
  const name = `${g.prefix}-rr`;
  await g.make(name);
  const subject = await g.layered(name, { tags: ['v1'] });
  const active = await g.referrer(name, subject);
  const archived = await g.referrer(name, subject);
  await g.archive(name, archived);

  const page = await api.listReferrers(studio.endpoint, name, subject.digest, undefined, studio.signal);
  const direct = await g.referrersOf(name, subject.digest);
  expect(page.next, 'the two are one page, with no next token').toBeUndefined();
  expect(page.items.map((each) => each.digest).sort(), 'both referrers pushed').toEqual([active, archived].sort());
  const shown = (each: Referrer) => ({
    digest: each.digest,
    artifactType: each.artifactType,
    mediaType: each.mediaType,
    size: each.size,
    annotations: each.annotations,
    status: each.status,
  });
  expect(
    page.items.map(shown),
    "each with the digest, artifact type, media type, size, annotations and status the emulator reports for the image's referrers with every status",
  ).toEqual(
    direct.map((each) => ({
      digest: each.digest,
      artifactType: each.artifactType,
      mediaType: each.mediaType,
      size: each.size,
      annotations: Object.entries(each.annotations ?? {})
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, value]) => ({ key, value })),
      status: { kind: 'known', value: each.artifactStatus },
    })),
  );
  const of = (digest: string) => page.items.find((each) => each.digest === digest)!;
  expect(of(active).artifactType, "the artifact type is the check's own").toBe(REFERRER_TYPE);
  expect(of(active).annotations.map((each) => each.key), "the check's two annotations, by key").toEqual([
    'org.emuforge.check',
    'org.emuforge.referrer',
  ]);
  expect(words.referrerStatusText(of(active).status), 'the one left as pushed: known as active').toBe(WORDS.active);
  expect(words.referrerStatusText(of(archived).status), 'the one archived outside: known as archived').toBe(
    WORDS.archived,
  );
});

test('studio.ecr-request-list-referrers-none', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await referrersApi(studio);
  const name = `${g.prefix}-rrn`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'v1');

  expect(
    await api.listReferrers(studio.endpoint, name, digest, undefined, studio.signal),
    'no referrers and no next token',
  ).toEqual({ items: [] });
});

test('studio.ecr-request-list-referrers-next-page', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await referrersApi(studio);
  const name = `${g.prefix}-rrp`;
  await g.make(name);
  const subject = await g.layered(name, { tags: ['v1'] });
  const pushed: string[] = [];
  for (let n = 0; n < 26; n++) pushed.push(await g.referrer(name, subject));
  expect(new Set(pushed).size, 'the 26 referrers pushed are 26 images').toBe(26);

  const pages = await pagesOf((token) => api.listReferrers(studio.endpoint, name, subject.digest, token, studio.signal));
  expect(
    pages.map((page) => [page.items.length, page.next !== undefined]),
    'the first page has 25 referrers and a token, the second the one left and no token',
  ).toEqual([
    [25, true],
    [1, false],
  ]);
  const digests = pages.flatMap((page) => page.items.map((each) => String(each.digest)));
  expect(new Set(digests).size, 'none twice').toBe(digests.length);
  expect([...digests].sort(), 'together, by digest, the 26 referrers pushed').toEqual([...pushed].sort());
});

test('studio.ecr-request-read-signing-status', async ({ ctx }) => {
  const { g, studio } = await ownGiven(ctx);
  const api = await imageStatusApi(studio);
  const words = await imageFormat(studio);
  const name = `${g.prefix}-sg`;
  await g.make(name);
  const before = await g.layeredImage(name, 'a');
  const profile = `arn:aws:signer:${REGION}:${await g.registryId()}:/signing-profiles/emuforgecheckabsent`;
  ctx.own({ dispose: () => g.deleteSigning() });
  await g.sign(name, profile);
  const after = await g.layeredImage(name, 'b');

  expect(await api.readSigningStatus(studio.endpoint, name, before, studio.signal), 'no rows for A').toEqual([]);

  const reads = await readUntil(
    `the signing of ${after}`,
    () => api.readSigningStatus(studio.endpoint, name, after, studio.signal),
    (rows) => rows.some((row) => words.signingStatusText(row.status) === WORDS.failed),
  );
  for (const rows of reads) {
    for (const row of rows) {
      expect(row.status.kind, 'every row of every read: a known status').toBe('known');
      expect([WORDS.inProgress, WORDS.failed], 'in progress or failed').toContain(words.signingStatusText(row.status));
    }
  }
  const failed = reads.at(-1)!.find((row) => words.signingStatusText(row.status) === WORDS.failed)!;
  const direct = (await g.signingOf(name, after)).find((row) => row.signingProfileArn === profile);
  if (direct?.failureCode === undefined) {
    throw new EnvError(`a direct DescribeImageSigningStatus of ${after} gave no row of the profile with a failure code`);
  }
  expect(
    failed,
    'the signing profile, the failure code and the reason the emulator reports for B when asked directly',
  ).toEqual({
    signingProfileArn: profile,
    status: { kind: 'known', value: direct.status },
    failureCode: direct.failureCode,
    failureReason: direct.failureReason,
  });

  await g.deleteSigning();
  expect(await g.signingRules(), 'with the configuration removed, the emulator reports none').toBeUndefined();
});

test('studio.ecr-request-read-replication-status', async ({ ctx }) => {
  const { g, studio } = await ownGiven(ctx);
  const api = await imageStatusApi(studio);
  const words = await imageFormat(studio);
  const name = `${g.prefix}-rp`;
  await g.make(name);
  const before = await g.layeredImage(name, 'a');
  const registryId = await g.registryId();
  ctx.own({
    dispose: async () => {
      await g.clearReplication();
      await g.deleteInRegion(OTHER_REGION, name);
    },
  });
  await g.replicate(name, OTHER_REGION, registryId);
  const after = await g.layeredImage(name, 'b');

  expect(await api.readReplicationStatus(studio.endpoint, name, before, studio.signal), 'no rows for A').toEqual([]);

  const reads = await readUntil(
    `the replication of ${after}`,
    () => api.readReplicationStatus(studio.endpoint, name, after, studio.signal),
    (rows) => rows.some((row) => words.replicationStatusText(row.status) === WORDS.complete),
  );
  for (const rows of reads) {
    for (const row of rows) {
      expect(row.status.kind, 'every row of every read: a known status').toBe('known');
      expect([WORDS.inProgress, WORDS.complete], 'in progress or complete').toContain(
        words.replicationStatusText(row.status),
      );
    }
  }
  const complete = reads.at(-1)!.find((row) => words.replicationStatusText(row.status) === WORDS.complete)!;
  const direct = (await g.replicationOf(name, after)).find((row) => row.region === OTHER_REGION);
  if (direct === undefined) {
    throw new EnvError(`a direct DescribeImageReplicationStatus of ${after} gave no row of ${OTHER_REGION}`);
  }
  expect(complete, 'the region and the registry the emulator reports for B when asked directly').toEqual({
    region: direct.region,
    registryId: direct.registryId,
    status: { kind: 'known', value: direct.status },
    failureCode: direct.failureCode,
  });
  expect(complete.registryId, "the registry is the emulator's account").toBe(registryId);

  await g.listedInRegion(OTHER_REGION, name);
  await g.clearReplication();
  await g.deleteInRegion(OTHER_REGION, name);
  expect(await g.replicationRules(), 'with the configuration cleared, the emulator reports no replication rule').toEqual(
    [],
  );
  expect(await g.namesInRegion(OTHER_REGION), `no repository ${name} left in ${OTHER_REGION}`).not.toContain(name);
});
