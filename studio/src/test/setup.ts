/// <reference types="node" />
import '@testing-library/jest-dom/vitest';
import process from 'node:process';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

// Under Vitest the SDK clients take their Node configuration, which reads the shared files AWS_CONFIG_FILE and
// AWS_SHARED_CREDENTIALS_FILE name, or $HOME/.aws/config and $HOME/.aws/credentials when they are unset. Every test
// file points both at a fixed absolute path that does not exist and lies outside every home directory, whatever the
// starting shell held, so no unit test reads a developer's or the emulator's files.
const SHARED_FILES = {
  AWS_CONFIG_FILE: '/nonexistent/emuforge-studio-unit-tests/config',
  AWS_SHARED_CREDENTIALS_FILE: '/nonexistent/emuforge-studio-unit-tests/credentials',
} as const;

// Assigned, not stubbed: vi.unstubAllEnvs() in a test file restores what was here before its own stubs, which is the
// redirect, so the redirect holds after it as well.
function redirectSharedFiles(): void {
  for (const [name, path] of Object.entries(SHARED_FILES)) {
    process.env[name] = path;
  }
}

// Before the file's own hooks, its beforeAll included.
redirectSharedFiles();

// The guard of every wait of Testing Library (`waitFor`, `findBy…`, `waitForElementToBeRemoved`) that names no timeout
// of its own (issue 696, R1): a wait ends when its condition holds, and fails only when its result never comes. Set here
// alone for every test file; `bun run lint` refuses it anywhere else. It stays below the case's default bound of
// `vite.config.ts`, so a case that fails by a wait still names what it waited for.
configure({ asyncUtilTimeout: 10_000 });

// A test that sets either variable itself keeps its value for that test; the next test is redirected again. A file
// that needs its own value sets it in its own beforeEach (as client-factory.test.ts does) or in the test; a value set
// in beforeAll or at module level is replaced before each test.
beforeEach(() => {
  redirectSharedFiles();
});

afterEach(() => {
  cleanup();
});
