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
  return `${STATES_PATH}/executions/execution/${encodeURIComponent(arn)}`;
}

const MACHINE_ARN = /:stateMachine:([^:]+)$/;
const EXECUTION_ARN = /^(.*):execution:([^:]+):([^:]+)$/;

/** A state machine's name: the text after its ARN's `:stateMachine:`, or undefined for a text that is no such ARN. */
export function machineName(arn: string): string | undefined {
  return MACHINE_ARN.exec(arn)?.[1];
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

/** "Standard" or "Express"; any other value as given. */
export function typeWord(type: string): string {
  switch (type) {
    case 'STANDARD':
      return 'Standard';
    case 'EXPRESS':
      return 'Express';
    default:
      return type;
  }
}

/** "Active" or "Deleting"; any other value as given. */
export function machineStatusWord(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'Active';
    case 'DELETING':
      return 'Deleting';
    default:
      return status;
  }
}

/** An execution's status word; any other value as given. */
export function executionStatusWord(status: string): string {
  switch (status) {
    case 'RUNNING':
      return 'Running';
    case 'SUCCEEDED':
      return 'Succeeded';
    case 'FAILED':
      return 'Failed';
    case 'TIMED_OUT':
      return 'Timed out';
    case 'ABORTED':
      return 'Aborted';
    case 'PENDING_REDRIVE':
      return 'Pending redrive';
    default:
      return status;
  }
}

/** The encryption type's word; any other value as given. */
export function encryptionTypeWord(type: string): string {
  switch (type) {
    case 'AWS_OWNED_KEY':
      return 'AWS owned key';
    case 'CUSTOMER_MANAGED_KMS_KEY':
      return 'Customer managed KMS key';
    default:
      return type;
  }
}

/** A reuse period's text, "300 seconds". */
export function reusePeriodText(seconds: number): string {
  return `${String(seconds)} seconds`;
}

/** The logging level's word; any other value as given. */
export function loggingLevelWord(level: string): string {
  switch (level) {
    case 'OFF':
      return 'Off';
    case 'ALL':
      return 'All';
    case 'ERROR':
      return 'Error';
    case 'FATAL':
      return 'Fatal';
    default:
      return level;
  }
}

/** "On" or "Off" for tracing; "-" when the answer lacks it. */
export function tracingWord(enabled: boolean | undefined): string {
  if (enabled === undefined) {
    return NONE;
  }
  return enabled ? 'On' : 'Off';
}

/** A value of the answer shown as it is, or "-" when the answer lacks it. */
export function valueOrNone(value: string | undefined): string {
  return value ?? NONE;
}
