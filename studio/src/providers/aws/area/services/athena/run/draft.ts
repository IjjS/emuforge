import type { ResultReuseConfiguration } from '@aws-sdk/client-athena';

import { resultConfiguration, resultDraft, resultErrors, type ResultDraft, type ResultErrors } from '../results/result';
import type { FixedOption } from '../results/settings';
import type { QueryDraft } from '../shared/visit';
import type { QueryRunInput } from './start-query-execution';

export const RUN_QUERY_TITLE = 'Run query';

export type ReuseChoice = 'Yes' | 'No';

export const REUSE_OPTIONS: readonly FixedOption<ReuseChoice>[] = [
  { value: 'Yes', description: 'Send true for result reuse.' },
  { value: 'No', description: 'Send false for result reuse.' },
];

/** The most minutes the emulator takes. */
const MAX_AGE = 10_080;
export const AGE_RULE = `Whole minutes from 0 to ${String(MAX_AGE)}.`;

/** What the fields hold, apart from the work group and the context, which have states of their own. */
export interface RunDraft {
  /** Exactly as typed or handed over. */
  sql: string;
  /** One SQL expression each, in the order they are sent. */
  parameters: readonly string[];
  result: ResultDraft;
  reuse: ReuseChoice | undefined;
  /** The maximum age as typed, `''` for none. */
  age: string;
}

export const runDraft = (sql = '', parameters: readonly string[] = []): RunDraft => ({
  sql,
  parameters,
  result: resultDraft(),
  reuse: undefined,
  age: '',
});

/**
 * What to know of the parameters of a query that was handed over. How many it takes is never counted from the SQL,
 * where a `?` can also be text or a comment.
 */
export function parameterHint(handed: QueryDraft | undefined): string | undefined {
  if (handed?.kind === 'statement') {
    return 'Add one parameter for each ? placeholder in the prepared statement SQL, in the order they appear.';
  }
  if (handed?.kind === 'execution' && !handed.parameters?.length) {
    return 'The execution returned no parameters. If its SQL or prepared statement has ? placeholders, add one parameter for each, in the order they appear.';
  }
  return undefined;
}

/** Whether something would be lost with the form. A prefix without a bucket is not shown, so it does not count. */
export function runDraftChanged(draft: RunDraft, initial: RunDraft): boolean {
  const entered = ({ sql, parameters, result, reuse, age }: RunDraft) =>
    JSON.stringify([sql, parameters, resultConfiguration(result), result.key, reuse, age]);
  return entered(draft) !== entered(initial);
}

export interface RunErrors {
  sql?: string;
  /** By the parameter's place. */
  parameters: readonly (string | undefined)[];
  result: ResultErrors;
  reuse?: string;
  age?: string;
}

const isBlank = (text: string) => text.trim() === '';
const isAge = (text: string) => /^\d+$/.test(text) && Number(text) <= MAX_AGE;

export function runErrors({ sql, parameters, result, reuse, age }: RunDraft): RunErrors {
  return {
    ...(isBlank(sql) && { sql: 'Enter the SQL to run.' }),
    parameters: parameters.map((text) =>
      isBlank(text) ? 'Enter an SQL expression, or remove this parameter.' : undefined,
    ),
    result: resultErrors(result),
    ...(reuse === undefined && age !== '' && { reuse: 'Choose Yes or No, or clear the maximum age.' }),
    ...(age !== '' && !isAge(age) && { age: `Enter whole minutes from 0 to ${String(MAX_AGE)}.` }),
  };
}

export function isRunnable({ sql, parameters, result, reuse, age }: RunErrors): boolean {
  return [sql, reuse, age, ...parameters, ...Object.values(result)].every((error) => error === undefined);
}

function reuseConfiguration({ reuse, age }: RunDraft): ResultReuseConfiguration | undefined {
  if (reuse === undefined) return undefined;
  return {
    ResultReuseByAgeConfiguration: { Enabled: reuse === 'Yes', ...(age !== '' && { MaxAgeInMinutes: Number(age) }) },
  };
}

const summary = (parts: readonly (string | undefined)[]) =>
  parts.filter((part) => part !== undefined).join(' · ') || 'Not set';

/** The output settings that are set, in one line. */
export function outputSummary({ result }: RunDraft): string {
  const { OutputLocation, ExpectedBucketOwner, AclConfiguration } = resultConfiguration(result) ?? {};
  return summary([
    OutputLocation,
    ExpectedBucketOwner && `Bucket owner ${ExpectedBucketOwner}`,
    AclConfiguration?.S3AclOption,
    result.mode,
    result.key && `KMS key ${result.key}`,
  ]);
}

/** The reuse settings that are set, in one line. */
export function reuseSummary({ reuse, age }: RunDraft): string {
  return summary([reuse, age === '' ? undefined : `Maximum age ${age} minutes`]);
}

interface RunPlace {
  workGroup: string;
  catalog: string | undefined;
  /** Sent with its catalog only. */
  database: string | undefined;
}

/** The request for a draft that `isRunnable`. A setting that was left alone is left out. */
export function runInput(draft: RunDraft, { workGroup, catalog, database }: RunPlace): QueryRunInput {
  const { sql, parameters, result } = draft;
  const ResultConfiguration = resultConfiguration(result);
  const ResultReuseConfiguration = reuseConfiguration(draft);
  return {
    QueryString: sql,
    WorkGroup: workGroup,
    ...(catalog !== undefined && {
      QueryExecutionContext: { Catalog: catalog, ...(database !== undefined && { Database: database }) },
    }),
    ...(parameters.length > 0 && { ExecutionParameters: [...parameters] }),
    ...(ResultConfiguration !== undefined && { ResultConfiguration }),
    ...(ResultReuseConfiguration !== undefined && { ResultReuseConfiguration }),
  };
}
