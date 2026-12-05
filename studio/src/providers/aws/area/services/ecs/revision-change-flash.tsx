import type { ReactNode } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { actionFailureItem, CodeAndMessage } from '../../components/failure-states';
import { NameText } from '../../components/name-text';
import type { FlashItem, FlashResult } from '../../components/page-flash';
import { ValueText } from '../../components/value-text';
import type { DeleteOutcome } from './definition-change-api';
import type { DeregisterOutcome } from './definition-change-queries';

type RevisionFailure = { value: string } & ({ reason: string } | { failure: RequestFailure });
type RevisionFlashResult = FlashResult | readonly [];
type Change = { past: 'deregistered' | 'deleted'; doing: 'Deregistering' | 'Deleting' };

function failureSentence(failure: RequestFailure): string {
  switch (failure.kind) {
    case 'other':
      return failure.message === undefined ? failure.code : `${failure.code}: ${failure.message}`;
    case 'not-implemented':
      return 'Not implemented by the emulator';
    case 'access-denied':
      return `Access denied: ${failure.message}`;
    case 'emulator-did-not-answer':
      return 'The emulator did not answer';
    case 'engine-did-not-answer':
      return 'The EmuForge engine did not answer';
  }
}

function singleError(entry: RevisionFailure, change: Change, engineOrigin: string | undefined): FlashItem {
  if ('failure' in entry && entry.failure.kind !== 'other') {
    return actionFailureItem(entry.failure, `${change.doing} revision ${entry.value}`, engineOrigin);
  }
  let content: ReactNode;
  if ('reason' in entry) {
    content = <ValueText kind="text" value={entry.reason} />;
  } else if (entry.failure.kind === 'other') {
    content = <CodeAndMessage code={entry.failure.code} message={entry.failure.message} />;
  }
  return {
    type: 'error',
    header: (
      <>
        Revision <NameText name={entry.value} /> could not be {change.past}.
      </>
    ),
    content,
  };
}

function errorItem(
  failures: readonly RevisionFailure[],
  change: Change,
  engineOrigin: string | undefined,
): FlashItem | undefined {
  const [first, ...rest] = failures;
  if (first === undefined) return undefined;
  if (rest.length === 0) return singleError(first, change, engineOrigin);
  return {
    type: 'error',
    header: `${failures.length} revisions could not be ${change.past}.`,
    content: failures.map((entry, index) => (
      <div key={`${index}:${entry.value}`}>
        <NameText name={entry.value} />:{' '}
        <ValueText kind="text" value={'reason' in entry ? entry.reason : failureSentence(entry.failure)} />
      </div>
    )),
  };
}

function resultOf(
  changed: readonly string[],
  failures: readonly RevisionFailure[],
  change: Change,
  engineOrigin: string | undefined,
): RevisionFlashResult {
  const error = errorItem(failures, change, engineOrigin);
  const [first, ...rest] = changed;
  if (first === undefined) {
    return error === undefined ? [] : [error];
  }
  const deleting = change.past === 'deleted';
  const success: FlashItem = {
    type: 'success',
    content:
      rest.length === 0 ? (
        <>
          {deleting ? 'Deletion of revision' : 'Revision'} <NameText name={first} />{' '}
          {deleting ? 'requested.' : 'deregistered.'}
        </>
      ) : deleting ? (
        `Deletion of ${changed.length} revisions requested.`
      ) : (
        `${changed.length} revisions deregistered.`
      ),
  };
  return error === undefined ? [success] : [success, error];
}

const DEREGISTER = { past: 'deregistered', doing: 'Deregistering' } as const;
const DELETE = { past: 'deleted', doing: 'Deleting' } as const;

export function hasRevisionFlash(result: RevisionFlashResult): result is FlashResult {
  return result.length > 0;
}

export function deregisterFlash(outcome: DeregisterOutcome, engineOrigin: string | undefined): RevisionFlashResult {
  return resultOf(outcome.deregistered, outcome.failures, DEREGISTER, engineOrigin);
}

export function deleteFlash(outcome: DeleteOutcome, engineOrigin: string | undefined): RevisionFlashResult {
  return resultOf(outcome.deleted, outcome.failures, DELETE, engineOrigin);
}

export function deleteFailureFlash(
  values: readonly string[],
  failure: RequestFailure,
  engineOrigin: string | undefined,
): RevisionFlashResult {
  return resultOf(
    [],
    values.map((value) => ({ value, failure })),
    DELETE,
    engineOrigin,
  );
}
