import { DescribeExecutionCommand, StartExecutionCommand, StartSyncExecutionCommand } from '@aws-sdk/client-sfn';

import { RequestError, reportedServiceCode, type RequestFailure } from '../../../../../lib/aws/request';
import { sendStates } from './clients';

// The calls of "Start execution", S5 (issue 86, design task 3), through the engine: the name check of a Standard
// machine, `StartExecution` and `StartSyncExecution`. The emulator answers a start of a name the machine used with the
// earlier execution as though it were started, so the page checks the name first, by an ARN formed from the machine's
// own (requirement, "A name already held"). A failure rejects with the shared `RequestError` naming its operation.

/** The operations of S5, as a failure names them. */
export const START_OPERATIONS = {
  describeExecution: 'DescribeExecution',
  startExecution: 'StartExecution',
  startSyncExecution: 'StartSyncExecution',
} as const;

/** What the name check found: the name is free, or the machine already has an execution of that name. */
export type ExecutionNameCheck = 'free' | 'held';

const MACHINE_PART = ':stateMachine:';
const EXECUTION_PART = ':execution:';

/**
 * The ARN of the execution `name` of the machine `machineArn`: the machine's ARN with `:stateMachine:` replaced by
 * `:execution:` and `:{name}` after it (every execution ARN of the probes reads so).
 */
export function executionArnOf(machineArn: string, name: string): string {
  const at = machineArn.indexOf(MACHINE_PART);
  const base =
    at < 0
      ? `${machineArn}${EXECUTION_PART}`
      : `${machineArn.slice(0, at)}${EXECUTION_PART}${machineArn.slice(at + MACHINE_PART.length)}`;
  return `${base}:${name}`;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Whether the machine `machineArn` already has an execution named `name`: `DescribeExecution` of its ARN.
 * `ExecutionDoesNotExist` is free, an execution found is held; any other refusal rejects with its `RequestError`, and
 * the name is neither.
 */
export async function checkExecutionName(
  endpoint: string,
  machineArn: string,
  name: string,
  signal: AbortSignal,
): Promise<ExecutionNameCheck> {
  const arn = executionArnOf(machineArn, name);
  try {
    await sendStates(
      endpoint,
      START_OPERATIONS.describeExecution,
      (client, abortSignal) => client.send(new DescribeExecutionCommand({ executionArn: arn }), { abortSignal }),
      signal,
    );
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'ExecutionDoesNotExist'
    ) {
      return 'free';
    }
    throw error;
  }
  return 'held';
}

/** What a start sends: the machine, the name only when given, and the input as entered. */
export interface ExecutionStart {
  machineArn: string;
  /** Empty or absent: the emulator gives a UUID. */
  name?: string;
  /** The input exactly as entered. */
  input: string;
}

function members({ machineArn, name, input }: ExecutionStart) {
  return {
    stateMachineArn: machineArn,
    ...(name === undefined || name === '' ? {} : { name }),
    input,
  };
}

/** A started Standard execution: the ARN as the emulator gave it. */
export interface StartedExecution {
  arn: string;
  startDate?: Date;
}

/** `StartExecution` of a Standard machine. */
export async function startExecution(
  endpoint: string,
  start: ExecutionStart,
  signal: AbortSignal,
): Promise<StartedExecution> {
  const output = await sendStates(
    endpoint,
    START_OPERATIONS.startExecution,
    (client, abortSignal) => client.send(new StartExecutionCommand(members(start)), { abortSignal }),
    signal,
  );
  const started: StartedExecution = { arn: text(output.executionArn) ?? '' };
  if (output.startDate !== undefined) started.startDate = output.startDate;
  return started;
}

/** An Express execution's result as `StartSyncExecution` gives it; an absent member is absent. */
export interface ExpressResult {
  arn?: string;
  name?: string;
  status?: string;
  startDate?: Date;
  stopDate?: Date;
  /** The output exactly as the emulator gives it. */
  output?: string;
  error?: string;
  cause?: string;
}

/** `StartSyncExecution` of an Express machine, answered when the execution has ended. */
export async function startSyncExecution(
  endpoint: string,
  start: ExecutionStart,
  signal: AbortSignal,
): Promise<ExpressResult> {
  const output = await sendStates(
    endpoint,
    START_OPERATIONS.startSyncExecution,
    (client, abortSignal) => client.send(new StartSyncExecutionCommand(members(start)), { abortSignal }),
    signal,
  );
  const result: ExpressResult = {};
  const arn = text(output.executionArn);
  if (arn !== undefined) result.arn = arn;
  const name = text(output.name);
  if (name !== undefined) result.name = name;
  const status = text(output.status);
  if (status !== undefined) result.status = status;
  if (output.startDate !== undefined) result.startDate = output.startDate;
  if (output.stopDate !== undefined) result.stopDate = output.stopDate;
  const result_ = text(output.output);
  if (result_ !== undefined) result.output = result_;
  const error = text(output.error);
  if (error !== undefined) result.error = error;
  const cause = text(output.cause);
  if (cause !== undefined) result.cause = cause;
  return result;
}

/** Whether `failure` is the engine's `EmulatorTimeout`, which no other failure of the engine or the emulator is. */
export function isEmulatorTimeout(failure: RequestFailure): boolean {
  return failure.kind === 'emulator-did-not-answer' && reportedServiceCode(failure) === 'EmulatorTimeout';
}
