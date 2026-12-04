import type { Repository, Tag } from '@aws-sdk/client-ecr';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf } from '../../components/use-token-listing';
import { checkRepositorySettings, hasExclusions, type RepositorySettings } from './repository-form';
import {
  PUT_SCAN_ON_PUSH,
  PUT_TAG_MUTABILITY,
  TAG_REPOSITORY,
  UNTAG_REPOSITORY,
  putScanOnPush,
  putTagMutability,
  tagRepository,
  untagRepository,
} from './update-api';

export function repositorySettings(repository: Repository, tags: readonly Tag[]): RepositorySettings {
  return {
    mutability: repository.imageTagMutability ?? 'MUTABLE',
    filters: (repository.imageTagMutabilityExclusionFilters ?? []).map(({ filter }) => filter ?? ''),
    scanOnPush: repository.imageScanningConfiguration?.scanOnPush ?? false,
    tags: tags.map(({ Key, Value }) => ({ key: Key ?? '', value: Value ?? '' })),
  };
}

export function checkEditSettings(starting: RepositorySettings, form: RepositorySettings) {
  const { filterErrors, tagCheck } = checkRepositorySettings(form);
  const emptyKey = starting.tags.find(({ key }) => key === '');
  const unchangedEmptyKey = form.tags.findIndex(({ key, value }) => key === '' && value === emptyKey?.value);
  const firstInvalid = tagCheck.errors.findIndex(
    (error, index) => (error !== undefined && index !== unchangedEmptyKey) || tagCheck.valueErrors[index] !== undefined,
  );
  return { filterErrors, tagCheck, unchangedEmptyKey, firstInvalid };
}

interface SaveCall {
  operation: string;
  part: string;
  send: (endpoint: string, signal: AbortSignal) => Promise<void>;
}

export function repositorySaveCalls(
  name: string,
  arn: string,
  starting: RepositorySettings,
  form: RepositorySettings,
): SaveCall[] {
  const calls: SaveCall[] = [];
  const filters = hasExclusions(form.mutability) ? form.filters : [];
  if (
    form.mutability !== starting.mutability ||
    filters.length !== starting.filters.length ||
    filters.some((filter, index) => filter !== starting.filters[index])
  ) {
    calls.push({
      operation: PUT_TAG_MUTABILITY,
      part: 'tag mutability',
      send: (endpoint, signal) => putTagMutability(endpoint, name, form.mutability, filters, signal),
    });
  }
  if (form.scanOnPush !== starting.scanOnPush) {
    calls.push({
      operation: PUT_SCAN_ON_PUSH,
      part: 'scan on push',
      send: (endpoint, signal) => putScanOnPush(endpoint, name, form.scanOnPush, signal),
    });
  }

  const startingTags = new Map(starting.tags.map(({ key, value }) => [key, value]));
  const formKeys = new Set(form.tags.map(({ key }) => key));
  const removed = [...startingTags.keys()].filter((key) => !formKeys.has(key));
  const changed = form.tags.filter(({ key, value }) => startingTags.get(key) !== value);
  if (removed.length > 0) {
    calls.push({
      operation: UNTAG_REPOSITORY,
      part: 'removed resource tags',
      send: (endpoint, signal) => untagRepository(endpoint, arn, removed, signal),
    });
  }
  if (changed.length > 0) {
    calls.push({
      operation: TAG_REPOSITORY,
      part: 'added and changed resource tags',
      send: (endpoint, signal) => tagRepository(endpoint, arn, changed, signal),
    });
  }
  return calls;
}

export type SaveFailure = {
  kind: 'failed';
  failure: RequestFailure;
  saved: string[];
  notSaved: string[];
};

export async function saveRepository(
  endpoint: string,
  calls: readonly SaveCall[],
  signal: AbortSignal,
): Promise<{ kind: 'saved' } | SaveFailure> {
  const saved: string[] = [];
  for (const call of calls) {
    try {
      signal.throwIfAborted();
      await call.send(endpoint, signal);
    } catch (error) {
      signal.throwIfAborted();
      return {
        kind: 'failed',
        failure: failureOf(error, call.operation),
        saved,
        notSaved: calls.slice(saved.length).map(({ part }) => part),
      };
    }
    saved.push(call.part);
  }
  return { kind: 'saved' };
}

export function saveFailureSentence({ failure, saved, notSaved }: SaveFailure): string {
  const savedSentence = saved.length > 0 ? `Saved: ${saved.join(', ')}. ` : '';
  const reason = saveFailureReason(failure);
  return `${savedSentence}Not saved: ${notSaved.join(', ')}. ${failure.operation}: ${reason}`;
}

function saveFailureReason(failure: RequestFailure): string {
  switch (failure.kind) {
    case 'other':
      return failure.message === undefined ? failure.code : `${failure.code}: ${failure.message}`;
    case 'access-denied':
      return failure.message;
    case 'emulator-did-not-answer':
      return failure.message || 'The emulator did not answer.';
    case 'engine-did-not-answer':
      return 'The EmuForge engine did not answer.';
    case 'not-implemented':
      return 'The emulator answered 501 Not Implemented.';
  }
}
