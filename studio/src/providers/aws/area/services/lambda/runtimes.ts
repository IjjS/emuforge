/** The language of a runtime, which decides its starter code. */
export type RuntimeLanguage = 'nodejs' | 'python';

/** A runtime Studio offers: the console's name, the API's identifier and its language. */
export interface OfferedRuntime {
  label: string;
  value: string;
  language?: RuntimeLanguage;
  description: string;
  hasStarterCode: boolean;
}

const STARTER_RUNTIMES = [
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
] as const;

// The rest of the emulator's CreateFunction model, in model order (issue 680, Lambda F1).
const ZIP_RUNTIMES = [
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
  'java17',
  'ruby3.2',
  'ruby3.3',
  'ruby3.4',
  'provided.al2023',
  'java21',
  'java25',
  'dotnet10',
  'ruby4.0',
];

/** The probed runtimes, keeping the ten with starter code first and the initial choice at the top. */
export const RUNTIMES: readonly OfferedRuntime[] = [
  ...STARTER_RUNTIMES.map((runtime) => ({
    ...runtime,
    description: `${runtime.value} · Starter code or your own .zip file.`,
    hasStarterCode: true,
  })),
  ...ZIP_RUNTIMES.map((value) => ({
    label: value,
    value,
    description: 'Your own .zip file. Studio has no starter code for this runtime.',
    hasStarterCode: false,
  })),
];

/** The offered runtime of identifier `runtime`, or `undefined` for one Studio does not offer. */
export function offeredRuntime(runtime: string | undefined): OfferedRuntime | undefined {
  return RUNTIMES.find(({ value }) => value === runtime);
}

export interface RuntimeOption {
  label: string;
  value: string;
  description?: string;
}

/** A modify form keeps the function's current runtime even when the emulator's list lacks it. */
export function runtimeOptions(current?: string): RuntimeOption[] {
  const options = RUNTIMES.map(({ label, value, hasStarterCode }) =>
    hasStarterCode ? { label, value, description: value } : { label, value },
  );
  if (current !== undefined && current !== '' && offeredRuntime(current) === undefined) {
    options.unshift({ label: current, value: current, description: "Not in the emulator's list" });
  }
  return options;
}
