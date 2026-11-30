/// <reference types="node" />
// The rules of Studio's sources that hold on every file of the repository, run by `bun run lint` after ESLint
// (issue 696, R3): a rule checked on every file is part of the lint step, never a case of the unit suite.
//
// - The bounds of the unit cases (issue 469; R3b): the scan of `src/test/case-bounds.ts` over every test file under
//   `src/`, the waits included in the files issue 466 names.
// - Where test support lives (issue 14; R3c): the rule of `src/test/test-support-location.ts` on the file lists the
//   TypeScript compiler gives for the app and test projects, and on every source file under `src/`.
//
// Each finding is one line on stderr, `<file>:<line> <reason>` or `<file> <reason>`; any finding fails the run. The
// unit cases of `src/test/repository-rules.test.ts` give these rules small folders and lists of their own.

import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { scanRepository } from '../src/test/case-bounds.ts';
import { compiledFiles, locationFindings } from '../src/test/test-support-location.ts';

/** What a run of the rules gives: whether it failed, and the line of each finding. */
export interface RulesRun {
  failed: boolean;
  lines: string[];
}

/** The two projects' file lists, absolute paths, as the compiler gives them for `<studio>`. */
export function projectLists(studio: string): { appFiles: string[]; testFiles: string[] } {
  return {
    appFiles: compiledFiles(studio, 'tsconfig.app.json'),
    testFiles: compiledFiles(studio, 'tsconfig.test.json'),
  };
}

/** The rules on `<studio>`, the projects' file lists given. */
export function runRepositoryRules(studio: string, lists: { appFiles: string[]; testFiles: string[] }): RulesRun {
  const lines = [
    ...scanRepository(studio).map((finding) => `${finding.file}:${String(finding.line)} ${finding.reason}`),
    ...locationFindings(studio, lists).map((finding) => `${finding.file} ${finding.reason}`),
  ];
  return { failed: lines.length > 0, lines };
}

function main(): void {
  const studio = path.resolve(import.meta.dirname, '..');
  const run = runRepositoryRules(studio, projectLists(studio));
  for (const line of run.lines) {
    process.stderr.write(`${line}\n`);
  }
  if (run.failed) {
    process.stderr.write(`repository rules: ${String(run.lines.length)} finding(s)\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
