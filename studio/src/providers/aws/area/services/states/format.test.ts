import { describe, expect, it } from 'vitest';

import { patternParams } from '../../screen-paths';
import {
  CREATE_STATE_MACHINE_PATH,
  EDIT_PATH,
  EXECUTION_PATH,
  MACHINE_PATH,
  START_PATH,
  STATE_MACHINES_PATH,
  STATES_PATH,
  editHref,
  encryptionTypeWord,
  executionHref,
  executionName,
  executionStatusWord,
  loggingLevelWord,
  machineHref,
  machineName,
  machineStatusWord,
  reusePeriodText,
  startHref,
  tracingWord,
  typeWord,
  valueOrNone,
} from './format';

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const machineArn = (name: string) => `${ACCOUNT}:stateMachine:${name}`;
const executionArn = (machine: string, name: string) => `${ACCOUNT}:execution:${machine}:${name}`;

describe('the Step Functions paths', () => {
  it("are the requirement's paths for S1 to S6", () => {
    expect(STATES_PATH).toBe('/aws/states');
    expect(STATE_MACHINES_PATH).toBe('/aws/states/state-machines');
    expect(CREATE_STATE_MACHINE_PATH).toBe('/aws/states/state-machines/create');
    expect(MACHINE_PATH).toBe('/aws/states/state-machines/machine/{arn}');
    expect(EDIT_PATH).toBe('/aws/states/state-machines/machine/{arn}/edit');
    expect(START_PATH).toBe('/aws/states/state-machines/machine/{arn}/start');
    expect(EXECUTION_PATH).toBe('/aws/states/executions/execution/{arn}');
  });

  it.each(['arn', '.', '..', 'a/b', 'é'])('reads a machine named %s back from its address as the same ARN', (name) => {
    const arn = machineArn(name);
    expect(patternParams(MACHINE_PATH, machineHref(arn))).toEqual({ arn });
    expect(patternParams(START_PATH, startHref(arn))).toEqual({ arn });
    expect(patternParams(EDIT_PATH, editHref(arn))).toEqual({ arn });
  });

  it('reads an execution back from its address as the same ARN', () => {
    const arn = executionArn('a/b', '.');
    expect(patternParams(EXECUTION_PATH, executionHref(arn))).toEqual({ arn });
  });

  it('writes an ARN as one segment, percent-encoded once', () => {
    expect(machineHref(machineArn('a/b'))).toBe(
      `/aws/states/state-machines/machine/${encodeURIComponent(machineArn('a/b'))}`,
    );
    expect(machineHref(machineArn('a/b')).split('/')).toHaveLength(6);
  });
});

describe('names read off the ARNs', () => {
  it("a machine's ARN gives its name after :stateMachine:", () => {
    expect(machineName(machineArn('orders'))).toBe('orders');
    expect(machineName(machineArn('a/b'))).toBe('a/b');
  });

  it('a text that is no machine ARN gives no name', () => {
    expect(machineName('orders')).toBeUndefined();
    expect(machineName(executionArn('orders', 'run-1'))).toBeUndefined();
  });

  it("an execution's ARN gives its name, its machine's name and the machine's ARN it names", () => {
    expect(executionName(executionArn('orders', 'run-1'))).toEqual({
      name: 'run-1',
      machine: 'orders',
      machineArn: machineArn('orders'),
    });
  });

  it('a text that is no execution ARN gives no name', () => {
    expect(executionName('run-1')).toBeUndefined();
    expect(executionName(machineArn('orders'))).toBeUndefined();
  });
});

describe('the words of the answers', () => {
  it('the types and machine statuses have their words; an unknown value is shown as given', () => {
    expect(typeWord('STANDARD')).toBe('Standard');
    expect(typeWord('EXPRESS')).toBe('Express');
    expect(typeWord('OTHER')).toBe('OTHER');
    expect(machineStatusWord('ACTIVE')).toBe('Active');
    expect(machineStatusWord('DELETING')).toBe('Deleting');
    expect(machineStatusWord('OTHER')).toBe('OTHER');
  });

  it('the execution statuses have their words', () => {
    expect(
      ['RUNNING', 'SUCCEEDED', 'FAILED', 'TIMED_OUT', 'ABORTED', 'PENDING_REDRIVE'].map(executionStatusWord),
    ).toEqual(['Running', 'Succeeded', 'Failed', 'Timed out', 'Aborted', 'Pending redrive']);
    expect(executionStatusWord('OTHER')).toBe('OTHER');
  });

  it('the encryption types, the reuse period, the logging levels and tracing have their words', () => {
    expect(encryptionTypeWord('AWS_OWNED_KEY')).toBe('AWS owned key');
    expect(encryptionTypeWord('CUSTOMER_MANAGED_KMS_KEY')).toBe('Customer managed KMS key');
    expect(reusePeriodText(300)).toBe('300 seconds');
    expect(['OFF', 'ALL', 'ERROR', 'FATAL'].map(loggingLevelWord)).toEqual(['Off', 'All', 'Error', 'Fatal']);
    expect(tracingWord(true)).toBe('On');
    expect(tracingWord(false)).toBe('Off');
    expect(tracingWord(undefined)).toBe('-');
  });

  it('an absent value is shown as a dash', () => {
    expect(valueOrNone(undefined)).toBe('-');
    expect(valueOrNone('x')).toBe('x');
  });
});
