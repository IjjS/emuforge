// @vitest-environment node
/// <reference types="node" />
// The rules `bun run lint` runs after ESLint (issue 696, R3b and R3c; test-criteria.md, "Unit s1 —
// src/test/repository-rules.test.ts"), each given a small folder of the case's own, made under the checkout's ignored
// `output/` and removed when the case ends, and file lists of the case's own; never the repository.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';

import { runRepositoryRules } from '../../scripts/repository-rules';
import { AREA_WAIT_FILES } from './case-bounds';

// import.meta.url as a string: jsdom replaces the global URL, which node:url does not accept.
const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Scratch directories live in the checkout's ignored output/, never in a shared system directory.
const SCRATCH = path.join(STUDIO, '..', 'output', 'tests', 'repository-rules');

/** A `studio/` folder of the case's own holding `files` (paths under it to text), removed when the case ends. */
function folder(files: Record<string, string>): string {
  mkdirSync(SCRATCH, { recursive: true });
  const root = mkdtempSync(path.join(SCRATCH, 'studio-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

/** The absolute paths of `files` under `root`. */
function under(root: string, ...files: string[]): string[] {
  return files.map((file) => path.join(root, file));
}

/** The 1-based line of the first line of `source` that starts, after its indent, with `start`. */
function lineStarting(source: string, start: string): number {
  const at = source.split('\n').findIndex((line) => line.trimStart().startsWith(start));
  expect(at, `a line starting ${start}`).toBeGreaterThanOrEqual(0);
  return at + 1;
}

/** No project lists: the case-bound rules alone are under test. */
const NO_LISTS = { appFiles: [], testFiles: [] };

const RAISED = [
  "import { it } from 'vitest';",
  '',
  "it('waits for a slow thing', () => {",
  '  expect(true).toBe(true);',
  '}, 20_000);',
  '',
].join('\n');

const RAISED_COMMENTED = [
  "import { it } from 'vitest';",
  '',
  '// Bound: a real poll of three seconds.',
  "it('waits for a slow thing', () => {",
  '  expect(true).toBe(true);',
  '}, 20_000);',
  '',
].join('\n');

// The setting's name is put together, so this file itself holds no line the scan refuses.
const SETTING = ['test', 'Timeout'].join('');
const SET_CONFIG = ["import { vi } from 'vitest';", '', `vi.setConfig({ ${SETTING}: 20_000 });`, ''].join('\n');

const SUITE_TIMEOUT = [
  "import { describe, it } from 'vitest';",
  '',
  "describe('a suite', { timeout: 9000 }, () => {",
  "  it('a case', () => {});",
  '});',
  '',
].join('\n');

const LONG_WAIT = [
  "import { screen } from '@testing-library/react';",
  "import { it } from 'vitest';",
  '',
  "it('opens the area', async () => {",
  "  await screen.findByRole('button', {}, { timeout: 6000 });",
  '});',
  '',
].join('\n');

/** A source file of the app, importing nothing of test support. */
const APP_SOURCE = 'export const value = 1;\n';

describe('the bounds of the unit cases (issue 469)', () => {
  it('a test file whose case is closed by `}, 20_000);` with no comment above → fails naming the file, the line of the case and the reason', () => {
    const root = folder({ 'src/a.test.ts': RAISED });
    const run = runRepositoryRules(root, NO_LISTS);
    expect(run.failed).toBe(true);
    expect(run.lines).toHaveLength(1);
    expect(run.lines[0]).toMatch(
      new RegExp(`^src/a\\.test\\.ts:${String(lineStarting(RAISED, 'it('))} a case bound of 20_000 above 5000 ms`),
    );
  });

  it('the same with `// Bound: <reason>` directly above the case → passes, naming nothing', () => {
    const root = folder({ 'src/a.test.ts': RAISED_COMMENTED });
    expect(runRepositoryRules(root, NO_LISTS)).toEqual({ failed: false, lines: [] });
  });

  it('a test file naming the setting of the default bound → fails naming the file and the line', () => {
    const root = folder({ 'src/a.test.ts': SET_CONFIG });
    const run = runRepositoryRules(root, NO_LISTS);
    expect(run.failed).toBe(true);
    expect(run.lines).toEqual([expect.stringMatching(new RegExp(`^src/a\\.test\\.ts:3 "${SETTING}"`))]);
  });

  it('a test file giving a suite a timeout → fails naming the file and the line', () => {
    const root = folder({ 'src/a.test.ts': SUITE_TIMEOUT });
    const run = runRepositoryRules(root, NO_LISTS);
    expect(run.failed).toBe(true);
    expect(run.lines).toEqual([
      expect.stringMatching(new RegExp(`^src/a\\.test\\.ts:${String(lineStarting(SUITE_TIMEOUT, 'describe('))} `)),
    ]);
  });

  it('a wait of 6000 ms at the path of a suite issue 466 names → fails naming the file, the line and the reason; at another path → passes', () => {
    const named = AREA_WAIT_FILES[0];
    const line = lineStarting(LONG_WAIT, 'await screen.findByRole');
    const run = runRepositoryRules(folder({ [named]: LONG_WAIT }), NO_LISTS);
    expect(run.failed).toBe(true);
    expect(run.lines).toEqual([`${named}:${String(line)} a wait with a timeout of 6000 above 5000 ms`]);

    const elsewhere = runRepositoryRules(folder({ 'src/features/other.test.tsx': LONG_WAIT }), NO_LISTS);
    expect(elsewhere).toEqual({ failed: false, lines: [] });
  });
});

describe('where test support lives (issue 14)', () => {
  it('the app project given a file under src/test/ → fails naming that file', () => {
    const root = folder({ 'src/app/x.ts': APP_SOURCE, 'src/test/kit.ts': APP_SOURCE });
    const run = runRepositoryRules(root, {
      appFiles: under(root, 'src/app/x.ts', 'src/test/kit.ts'),
      testFiles: under(root, 'src/test/kit.ts'),
    });
    expect(run.failed).toBe(true);
    expect(run.lines).toEqual([expect.stringMatching(/^src\/test\/kit\.ts /)]);
  });

  it('the app project given a file that imports a test-only package → fails naming that file', () => {
    const root = folder({
      'src/app/x.ts': APP_SOURCE,
      'src/features/y.tsx': "import { render } from '@testing-library/react';\n\nexport const used = render;\n",
    });
    const run = runRepositoryRules(root, {
      appFiles: under(root, 'src/app/x.ts', 'src/features/y.tsx'),
      testFiles: [],
    });
    expect(run.failed).toBe(true);
    expect(run.lines).toEqual([expect.stringMatching(/^src\/features\/y\.tsx /)]);
  });

  it('the test project given without a file under src/test/ → fails naming that file', () => {
    const root = folder({ 'src/test/kit.ts': APP_SOURCE, 'src/test/setup.ts': APP_SOURCE });
    const run = runRepositoryRules(root, { appFiles: [], testFiles: under(root, 'src/test/setup.ts') });
    expect(run.failed).toBe(true);
    expect(run.lines).toEqual([expect.stringMatching(/^src\/test\/kit\.ts /)]);
  });

  it('a source file importing the old path of the home test kit → fails naming that file', () => {
    const root = folder({
      'src/features/home/home-page.test.tsx':
        "import { renderHome } from './home-test-kit';\n\nexport const used = renderHome;\n",
      'src/app/x.ts': APP_SOURCE,
    });
    const run = runRepositoryRules(root, NO_LISTS);
    expect(run.failed).toBe(true);
    expect(run.lines).toEqual([expect.stringMatching(/^src\/features\/home\/home-page\.test\.tsx /)]);
  });
});

describe('a folder and lists with none of these', () => {
  it('→ the run passes, naming nothing', () => {
    const root = folder({
      'src/app/x.ts': APP_SOURCE,
      'src/test/setup.ts': APP_SOURCE,
      'src/test/home-test-kit.tsx': APP_SOURCE,
      'src/features/home/home-page.test.tsx':
        "import { renderHome } from '../../test/home-test-kit';\n\nexport const used = renderHome;\n",
      'src/a.test.ts': RAISED_COMMENTED,
    });
    const run = runRepositoryRules(root, {
      appFiles: under(root, 'src/app/x.ts'),
      testFiles: under(root, 'src/test/setup.ts', 'src/test/home-test-kit.tsx', 'src/features/home/home-page.test.tsx'),
    });
    expect(run).toEqual({ failed: false, lines: [] });
  });
});

describe('the lint command', () => {
  it("package.json's lint, read as text → ESLint over . with --max-warnings 0, then the repository rules, joined by &&", () => {
    const pkg = JSON.parse(readFileSync(path.join(STUDIO, 'package.json'), 'utf8')) as { scripts: { lint: string } };
    expect(pkg.scripts.lint).toBe('eslint --max-warnings 0 . && bun scripts/repository-rules.ts');
  });
});
