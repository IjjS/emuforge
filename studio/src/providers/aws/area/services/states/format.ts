import type { ExecutionStatus } from '@aws-sdk/client-sfn';

import { AWS_PATH } from '../../../identity';

// How the Step Functions screens address a state machine and an execution, and read their names and words (issue 86,
// design section 1 and "The service's files"). A state machine and an execution are addressed by their ARN as one
// segment, percent-encoded once by `encodeURIComponent`; the area decodes it once. Every name is cut from an ARN the
// emulator returned, and every word is the emulator's value written as the requirement's text gives it.

/** Shown for a value the answer lacks. */
export const NONE = '-';

/** Step Functions' route in the area, `/aws/states`. */
export const STATES_PATH = `${AWS_PATH}/states`;

/** S1, the state machines list, at its own path (the service's route shows it too). */
export const STATE_MACHINES_PATH = `${STATES_PATH}/state-machines`;

/** S2, "Create state machine". */
export const CREATE_STATE_MACHINE_PATH = `${STATE_MACHINES_PATH}/create`;

/** S3's address of a state machine, its ARN as one segment below `machine/`. */
export const MACHINE_PATH = `${STATE_MACHINES_PATH}/machine/{arn}`;

/** S4, "Edit state machine", below the machine. */
export const EDIT_PATH = `${MACHINE_PATH}/edit`;

/** S5, "Start execution", below the machine. */
export const START_PATH = `${MACHINE_PATH}/start`;

/** S6, an execution, its ARN as one segment below `executions/execution/`. */
export const EXECUTION_PATH = `${STATES_PATH}/executions/execution/{arn}`;

/** The entries of the service's other resource kinds, each shown by the list read of its own (`entries.ts`). */
export const ACTIVITIES_PATH = `${STATES_PATH}/activities`;
export const EXECUTIONS_PATH = `${STATES_PATH}/executions`;
export const STATE_MACHINE_ALIASES_PATH = `${STATES_PATH}/state-machine-aliases`;
export const STATE_MACHINE_VERSIONS_PATH = `${STATES_PATH}/state-machine-versions`;

/** S3 of the state machine `arn`. */
export function machineHref(arn: string): string {
  return `${STATE_MACHINES_PATH}/machine/${encodeURIComponent(arn)}`;
}

/** S4 of the state machine `arn`. */
export function editHref(arn: string): string {
  return `${machineHref(arn)}/edit`;
}

/** S5 of the state machine `arn`. */
export function startHref(arn: string): string {
  return `${machineHref(arn)}/start`;
}

/** S6 of the execution `arn`. */
export function executionHref(arn: string): string {
  return `${EXECUTIONS_PATH}/execution/${encodeURIComponent(arn)}`;
}

// A state machine's ARN is `arn:{partition}:states:{region}:{account}:stateMachine:{name}`, an execution's
// `arn:{partition}:states:{region}:{account}:execution:{machine}:{name}`. A version's or an alias's ARN carries more
// after the name and is read as neither.
const MACHINE_ARN = /^arn:[^:]+:states:[^:]*:[^:]*:stateMachine:([^:]+)$/;
const EXECUTION_ARN = /^(arn:[^:]+:states:[^:]*:[^:]*):execution:([^:]+):([^:]+)$/;

/** A state machine's name: the text after its ARN's `:stateMachine:`, or undefined for a text that is no such ARN. */
export function machineName(arn: string): string | undefined {
  return MACHINE_ARN.exec(arn)?.[1];
}

/** S3's title and crumb: the machine's name off its ARN, or the address's text when it is no machine's ARN. */
export function machinePageTitle(arn: string): string {
  return machineName(arn) ?? arn;
}

/** S6's title and last crumb: the execution's name off its ARN, or the address's text when it is no execution's ARN. */
export function executionPageTitle(arn: string): string {
  return executionName(arn)?.name ?? arn;
}

/**
 * A machine as a list shows it: the name the answer gave, else the one its ARN ends with, else the ARN as given.
 * Nothing is built from a name: an ARN the emulator returned is shown as it came.
 */
export function machineLabel(machine: { arn: string; name?: string }): string {
  return machine.name ?? machineName(machine.arn) ?? machine.arn;
}

/** An execution's name, its machine's name and the machine's ARN, which `:execution:{machine}:{name}` names. */
export interface ExecutionName {
  name: string;
  machine: string;
  machineArn: string;
}

/** An execution's name off its ARN, or undefined for a text that is no such ARN. */
export function executionName(arn: string): ExecutionName | undefined {
  const parts = EXECUTION_ARN.exec(arn);
  if (parts === null) {
    return undefined;
  }
  const [, prefix = '', machine = '', name = ''] = parts;
  return { name, machine, machineArn: `${prefix}:stateMachine:${machine}` };
}

/** The word of a value of the answer: its word when it has one, the value as given when it has none, "-" when absent. */
function wordOf(value: string | undefined, words: ReadonlyMap<string, string>): string {
  if (value === undefined) {
    return NONE;
  }
  return words.get(value) ?? value;
}

const TYPE_WORDS: ReadonlyMap<string, string> = new Map([
  ['STANDARD', 'Standard'],
  ['EXPRESS', 'Express'],
]);

/** "Standard" or "Express". */
export function typeWord(type: string | undefined): string {
  return wordOf(type, TYPE_WORDS);
}

const MACHINE_STATUS_WORDS: ReadonlyMap<string, string> = new Map([
  ['ACTIVE', 'Active'],
  ['DELETING', 'Deleting'],
]);

/** "Active" or "Deleting". */
export function machineStatusWord(status: string | undefined): string {
  return wordOf(status, MACHINE_STATUS_WORDS);
}

const EXECUTION_STATUS_WORDS: ReadonlyMap<string, string> = new Map([
  ['RUNNING', 'Running'],
  ['SUCCEEDED', 'Succeeded'],
  ['FAILED', 'Failed'],
  ['TIMED_OUT', 'Timed out'],
  ['ABORTED', 'Aborted'],
  ['PENDING_REDRIVE', 'Pending redrive'],
]);

/** The six statuses an execution's list can be narrowed to, in the order the choice offers them. */
export const EXECUTION_STATUSES = [...EXECUTION_STATUS_WORDS.keys()] as readonly ExecutionStatus[];

/** An execution's status word. */
export function executionStatusWord(status: string | undefined): string {
  return wordOf(status, EXECUTION_STATUS_WORDS);
}

const ENCRYPTION_WORDS: ReadonlyMap<string, string> = new Map([
  ['AWS_OWNED_KEY', 'AWS owned key'],
  ['CUSTOMER_MANAGED_KMS_KEY', 'Customer managed KMS key'],
]);

/** The encryption type's word. */
export function encryptionTypeWord(type: string | undefined): string {
  return wordOf(type, ENCRYPTION_WORDS);
}

/** A reuse period's text, "300 seconds". */
export function reusePeriodText(seconds: number | undefined): string {
  return seconds === undefined ? NONE : `${String(seconds)} seconds`;
}

const LOGGING_WORDS: ReadonlyMap<string, string> = new Map([
  ['OFF', 'Off'],
  ['ALL', 'All'],
  ['ERROR', 'Error'],
  ['FATAL', 'Fatal'],
]);

/** The logging level's word. */
export function loggingLevelWord(level: string | undefined): string {
  return wordOf(level, LOGGING_WORDS);
}

/** "On" or "Off" for tracing. */
export function tracingWord(enabled: boolean | undefined): string {
  if (enabled === undefined) {
    return NONE;
  }
  return enabled ? 'On' : 'Off';
}

/** A chosen value a later answer of its list does not hold (`create-forms.md`, C2a). */
export const NOT_IN_LIST = "Not in the emulator's list";

/** The bounds of a data key's reuse period, in seconds. */
export const REUSE_PERIOD_MIN = 60;
export const REUSE_PERIOD_MAX = 900;

/** The reuse period's field text as seconds: `undefined` for an empty field or a text that is no whole number. */
export function reusePeriodSeconds(typed: string): number | undefined {
  return /^\d+$/.test(typed) ? Number(typed) : undefined;
}

/** What is wrong with the reuse period's field text; none for an empty field, which sends none. */
export function reusePeriodError(typed: string): string | undefined {
  if (typed === '') {
    return undefined;
  }
  const seconds = reusePeriodSeconds(typed);
  return seconds === undefined || seconds < REUSE_PERIOD_MIN || seconds > REUSE_PERIOD_MAX
    ? `Enter a whole number of seconds from ${String(REUSE_PERIOD_MIN)} to ${String(REUSE_PERIOD_MAX)}.`
    : undefined;
}

/** The page's title, its `h1` and its crumb. */
export const CREATE_STATE_MACHINE_TITLE = 'Create state machine';

/** S4's title is "Edit {name}"; its last crumb is the word alone. */
export const EDIT_TITLE = 'Edit';

/** The definition the form opens with: one `Pass` state that ends, which the emulator accepts. */
export const START_DEFINITION = JSON.stringify(
  {
    Comment: 'One Pass state that ends the execution.',
    StartAt: 'Hello',
    States: { Hello: { Type: 'Pass', End: true } },
  },
  null,
  2,
);
