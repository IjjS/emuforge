import { Runtime } from '@aws-sdk/client-lambda';
import { describe, expect, it } from 'vitest';

import { offeredRuntime, RUNTIMES, runtimeOptions } from './runtimes';

// The one list of runtimes Studio offers (issue 516, test criteria "Unit s1 — runtimes.test.ts").

const TEN = [
  { label: 'Node.js 24.x', value: 'nodejs24.x', language: 'nodejs' },
  { label: 'Node.js 22.x', value: 'nodejs22.x', language: 'nodejs' },
  { label: 'Node.js 20.x', value: 'nodejs20.x', language: 'nodejs' },
  { label: 'Node.js 18.x', value: 'nodejs18.x', language: 'nodejs' },
  { label: 'Python 3.14', value: 'python3.14', language: 'python' },
  { label: 'Python 3.13', value: 'python3.13', language: 'python' },
  { label: 'Python 3.12', value: 'python3.12', language: 'python' },
  { label: 'Python 3.11', value: 'python3.11', language: 'python' },
  { label: 'Python 3.10', value: 'python3.10', language: 'python' },
  { label: 'Python 3.9', value: 'python3.9', language: 'python' },
];

// The emulator's CreateFunction model from issue 680, probe/model-inputs.txt.
const MODEL = [
  'nodejs',
  'nodejs4.3',
  'nodejs6.10',
  'nodejs8.10',
  'nodejs10.x',
  'nodejs12.x',
  'nodejs14.x',
  'nodejs16.x',
  'java8',
  'java8.al2',
  'java11',
  'python2.7',
  'python3.6',
  'python3.7',
  'python3.8',
  'python3.9',
  'dotnetcore1.0',
  'dotnetcore2.0',
  'dotnetcore2.1',
  'dotnetcore3.1',
  'dotnet6',
  'dotnet8',
  'nodejs4.3-edge',
  'go1.x',
  'ruby2.5',
  'ruby2.7',
  'provided',
  'provided.al2',
  'nodejs18.x',
  'python3.10',
  'java17',
  'ruby3.2',
  'ruby3.3',
  'ruby3.4',
  'python3.11',
  'nodejs20.x',
  'provided.al2023',
  'python3.12',
  'java21',
  'python3.13',
  'nodejs22.x',
  'nodejs24.x',
  'python3.14',
  'java25',
  'dotnet10',
  'ruby4.0',
];

describe('the runtimes offered', () => {
  it('holds the model values once each, with the ten starter runtimes first', () => {
    const first = TEN.map(({ value }) => value);
    const values = RUNTIMES.map(({ value }) => value);
    expect(values).toEqual([...first, ...MODEL.filter((value) => !first.includes(value))]);
    expect(new Set(values).size).toBe(values.length);
    const sdk: string[] = Object.values(Runtime);
    expect(values.every((value) => sdk.includes(value))).toBe(true);
    expect(sdk.filter((value) => !values.includes(value)).sort()).toEqual([
      'java11.al2023',
      'java17.al2023',
      'java8.al2023',
      'nodejs26.x',
      'python3.15',
    ]);
  });

  it('describes the first ten by what they offer and the rest by what the user needs', () => {
    expect(RUNTIMES.slice(0, TEN.length)).toEqual(
      TEN.map((runtime) => ({
        ...runtime,
        description: `${runtime.value} · Starter code or your own .zip file.`,
        hasStarterCode: true,
      })),
    );
    expect(offeredRuntime('java21')).toEqual({
      label: 'java21',
      value: 'java21',
      description: 'Your own .zip file. Studio has no starter code for this runtime.',
      hasStarterCode: false,
    });
  });
});

describe('the options of a runtime field', () => {
  it.each(['nodejs22.x', 'python3.9', 'java21', undefined, ''])('offers only the model values for %s', (runtime) => {
    expect(runtimeOptions(runtime).map(({ value }) => value)).toEqual(RUNTIMES.map(({ value }) => value));
  });

  it('describes the named starter runtimes by identifier and keeps a missing current runtime first', () => {
    const options = runtimeOptions();
    expect(options.find(({ value }) => value === 'nodejs22.x')).toEqual({
      value: 'nodejs22.x',
      label: 'Node.js 22.x',
      description: 'nodejs22.x',
    });
    expect(options.find(({ value }) => value === 'java21')).toEqual({ value: 'java21', label: 'java21' });
    expect(runtimeOptions('unlisted')).toEqual([
      { label: 'unlisted', value: 'unlisted', description: "Not in the emulator's list" },
      ...options,
    ]);
  });
});
