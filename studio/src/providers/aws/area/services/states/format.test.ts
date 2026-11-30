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
  executionPageTitle,
  executionStatusWord,
  loggingLevelWord,
  machineHref,
  machineLabel,
  machineName,
  machineStatusWord,
  reusePeriodText,
  startHref,
  tracingWord,
  typeWord,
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

  it('a text that is no machine ARN gives no name, and the list shows the text as it is', () => {
    for (const text of [
      'orders',
      executionArn('orders', 'run-1'),
      `${machineArn('orders')}:3`,
      `arn:aws:sns:us-east-1:000000000000:stateMachine:orders`,
    ]) {
      expect(machineName(text)).toBeUndefined();
      expect(machineLabel({ arn: text })).toBe(text);
    }
  });

  it('a version or an alias ARN of a machine is not read as the name of the machine', () => {
    expect(machineName(`${machineArn('x')}:3`)).toBeUndefined();
    expect(machineName(`${machineArn('x')}:live`)).toBeUndefined();
  });

  it('a machine label is the name the answer gave, else the name its ARN ends with', () => {
    expect(machineLabel({ arn: machineArn('orders'), name: 'orders' })).toBe('orders');
    expect(machineLabel({ arn: machineArn('orders') })).toBe('orders');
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

  it("S6's title is the execution's name, or the address's text when it is no execution ARN", () => {
    expect(executionPageTitle(executionArn('orders', 'run-1'))).toBe('run-1');
    expect(executionPageTitle('not-an-arn')).toBe('not-an-arn');
  });
});

describe('the words of the answers', () => {
  it('each type, machine status and execution status has its word, and an unknown value is shown as given', () => {
    expect(typeWord('STANDARD')).toBe('Standard');
    expect(typeWord('EXPRESS')).toBe('Express');
    expect(typeWord('OTHER')).toBe('OTHER');
    expect(machineStatusWord('ACTIVE')).toBe('Active');
    expect(machineStatusWord('DELETING')).toBe('Deleting');
    expect(machineStatusWord('OTHER')).toBe('OTHER');
    expect(
      ['RUNNING', 'SUCCEEDED', 'FAILED', 'TIMED_OUT', 'ABORTED', 'PENDING_REDRIVE'].map(executionStatusWord),
    ).toEqual(['Running', 'Succeeded', 'Failed', 'Timed out', 'Aborted', 'Pending redrive']);
    expect(executionStatusWord('OTHER')).toBe('OTHER');
  });

  it('the encryption types, a reuse period, the logging levels and tracing have their words', () => {
    expect(encryptionTypeWord('AWS_OWNED_KEY')).toBe('AWS owned key');
    expect(encryptionTypeWord('CUSTOMER_MANAGED_KMS_KEY')).toBe('Customer managed KMS key');
    expect(reusePeriodText(300)).toBe('300 seconds');
    expect(['OFF', 'ALL', 'ERROR', 'FATAL'].map(loggingLevelWord)).toEqual(['Off', 'All', 'Error', 'Fatal']);
    expect(tracingWord(true)).toBe('On');
    expect(tracingWord(false)).toBe('Off');
  });

  it('every word of an absent value is "-"', () => {
    expect(typeWord(undefined)).toBe('-');
    expect(machineStatusWord(undefined)).toBe('-');
    expect(executionStatusWord(undefined)).toBe('-');
    expect(encryptionTypeWord(undefined)).toBe('-');
    expect(reusePeriodText(undefined)).toBe('-');
    expect(loggingLevelWord(undefined)).toBe('-');
    expect(tracingWord(undefined)).toBe('-');
  });
});
