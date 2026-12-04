import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import type { RepositorySettings } from './repository-form';
import { repositorySaveCalls, repositorySettings, saveFailureSentence, saveRepository } from './repository-save';
import { putScanOnPush, putTagMutability, tagRepository, untagRepository } from './update-api';

vi.mock('./update-api', async (original) => ({
  ...(await original<typeof import('./update-api')>()),
  putTagMutability: vi.fn(),
  putScanOnPush: vi.fn(),
  tagRepository: vi.fn(),
  untagRepository: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8306';
const signal = new AbortController().signal;
const name = 'team/app';
const arn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const team = { key: 'team', value: 'dev' };
const blank = { key: '', value: 'outside Studio' };
const stage = { key: 'stage', value: 'test' };
const starting: RepositorySettings = {
  mutability: 'IMMUTABLE_WITH_EXCLUSION',
  filters: ['dev-*', 'latest'],
  scanOnPush: true,
  tags: [team, blank, stage],
};
const changed: RepositorySettings = {
  mutability: 'MUTABLE',
  filters: [],
  scanOnPush: false,
  tags: [team, { key: 'owner', value: 'ops' }],
};
const operations = [putTagMutability, putScanOnPush, untagRepository, tagRepository];

beforeEach(() => {
  for (const operation of operations) vi.mocked(operation).mockReset().mockResolvedValue(undefined);
});

async function save(patch: Partial<RepositorySettings>) {
  return saveRepository(endpoint, repositorySaveCalls(name, arn, starting, { ...starting, ...patch }), signal);
}

function expectSent(...sent: typeof operations) {
  for (const operation of operations) expect(operation).toHaveBeenCalledTimes(sent.includes(operation) ? 1 : 0);
}

it('starts with the settings and ordered tags from the reads, including the empty key', () => {
  expect(
    repositorySettings(
      {
        imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
        imageTagMutabilityExclusionFilters: [
          { filterType: 'WILDCARD', filter: 'dev-*' },
          { filterType: 'WILDCARD', filter: 'latest' },
        ],
        imageScanningConfiguration: { scanOnPush: true },
      },
      [
        { Key: 'team', Value: 'dev' },
        { Key: '', Value: 'outside Studio' },
        { Key: 'stage', Value: 'test' },
      ],
    ),
  ).toEqual(starting);
});

it('plans no calls for unchanged settings', async () => {
  expect(repositorySaveCalls(name, arn, starting, starting)).toEqual([]);
  await save({});
  expectSent();
});

it('sends only the mutability when changing to a value without exclusions', async () => {
  await save({ mutability: 'IMMUTABLE', filters: [] });

  expectSent(putTagMutability);
  expect(putTagMutability).toHaveBeenCalledWith(endpoint, name, 'IMMUTABLE', [], signal);
});

it.each([
  { change: 'changed', filters: ['dev-*', 'release'] },
  { change: 'added', filters: ['dev-*', 'latest', 'release'] },
  { change: 'removed', filters: ['latest'] },
  { change: 'reordered', filters: ['latest', 'dev-*'] },
  { change: 'all removed', filters: [] },
])('sends the current mutability and filters when filters are $change', async ({ filters }) => {
  await save({ filters });

  expectSent(putTagMutability);
  expect(putTagMutability).toHaveBeenCalledWith(endpoint, name, 'IMMUTABLE_WITH_EXCLUSION', filters, signal);
});

it('sends only scan on push when that setting changes', async () => {
  await save({ scanOnPush: false });

  expectSent(putScanOnPush);
  expect(putScanOnPush).toHaveBeenCalledWith(endpoint, name, false, signal);
});

it.each([team, blank])('removes the key "$key" when its row is removed', async (removed) => {
  await save({ tags: starting.tags.filter((row) => row !== removed) });

  expectSent(untagRepository);
  expect(untagRepository).toHaveBeenCalledWith(endpoint, arn, [removed.key], signal);
});

it('sets a changed value without removing its key', async () => {
  const updated = { ...team, value: 'prod' };
  await save({ tags: [updated, blank, stage] });

  expectSent(tagRepository);
  expect(tagRepository).toHaveBeenCalledWith(endpoint, arn, [updated], signal);
});

it('removes an edited key and then puts the renamed tag', async () => {
  const renamed = { ...team, key: 'owner' };
  await save({ tags: [renamed, blank, stage] });

  expectSent(untagRepository, tagRepository);
  expect(untagRepository).toHaveBeenCalledWith(endpoint, arn, ['team'], signal);
  expect(tagRepository).toHaveBeenCalledWith(endpoint, arn, [renamed], signal);
  expect(untagRepository).toHaveBeenCalledBefore(vi.mocked(tagRepository));
});

it('puts only the added tag', async () => {
  const added = { key: 'owner', value: '' };
  await save({ tags: [...starting.tags, added] });

  expectSent(tagRepository);
  expect(tagRepository).toHaveBeenCalledWith(endpoint, arn, [added], signal);
});

it('waits for each request before sending the next and reports success after the last', async () => {
  const requests = operations.map((operation) => {
    let resolve!: () => void;
    const promise = new Promise<void>((finish) => {
      resolve = finish;
    });
    vi.mocked(operation).mockReturnValueOnce(promise);
    return { promise, resolve };
  });
  const run = save(changed);

  for (const [index, request] of requests.entries()) {
    expectSent(...operations.slice(0, index + 1));
    request.resolve();
    await request.promise;
  }
  await expect(run).resolves.toEqual({ kind: 'saved' });
});

it.each([
  { index: 0, operation: 'PutImageTagMutability' },
  { index: 2, operation: 'UntagResource' },
  { index: 3, operation: 'TagResource' },
])('stops and reports the saved and unsaved parts when $operation fails', async ({ index, operation }) => {
  const failure = { kind: 'other', operation, code: 'InvalidParameterException', message: 'Refused.' } as const;
  const refused = operations[index];
  if (refused === undefined) throw new Error('Expected the refused operation');
  vi.mocked(refused).mockRejectedValueOnce(new RequestError(failure));
  const parts = ['tag mutability', 'scan on push', 'removed resource tags', 'added and changed resource tags'];

  const result = await save(changed);
  expectSent(...operations.slice(0, index + 1));
  expect(result).toEqual({ kind: 'failed', failure, saved: parts.slice(0, index), notSaved: parts.slice(index) });
  if (result.kind !== 'failed') throw new Error('Expected a refused save');
  if (index === 0) expect(saveFailureSentence(result)).not.toContain('Saved:');
  if (index === 2)
    expect(saveFailureSentence(result)).toBe(
      'Saved: tag mutability, scan on push. Not saved: removed resource tags, added and changed resource tags. UntagResource: InvalidParameterException: Refused.',
    );
});
