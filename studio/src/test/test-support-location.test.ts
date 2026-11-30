// @vitest-environment node
/// <reference types="node" />
// Where shared unit-test support lives (issue #14, requirement R1 to R3), on given files: the five test files that
// use Home's test kit, and a file the case holds in memory as the only root the compiler is given, under the app
// project's own options. The rule on every file of the repository (each project's whole file list, every source file
// under `src/`) is `bun run lint`'s (issue 696, R3c; `scripts/repository-rules.ts`). This file writes nothing and
// starts no process.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { compiledFiles, importTargets, KIT, STUDIO_DIR, testSupportIn } from './test-support-location';

describe('test support: the app project', () => {
  it('src/features/home/x.tsx importing @testing-library/react, in memory as the only root → the check reports that file only', () => {
    const extra = {
      'src/features/home/x.tsx': "import { render } from '@testing-library/react';\n\nexport const used = render;\n",
    };
    expect(existsSync(path.join(STUDIO_DIR, 'src/features/home/x.tsx')), 'x.tsx is not on disk').toBe(false);
    expect(testSupportIn(STUDIO_DIR, compiledFiles(STUDIO_DIR, 'tsconfig.app.json', extra), extra)).toEqual([
      'src/features/home/x.tsx',
    ]);
  });

  it('src/features/home/y.tsx importing src/test/setup.ts, in memory as the only root → the check reports src/test/setup.ts only', () => {
    const extra = { 'src/features/home/y.tsx': "import '../../test/setup';\n\nexport const used = true;\n" };
    expect(existsSync(path.join(STUDIO_DIR, 'src/features/home/y.tsx')), 'y.tsx is not on disk').toBe(false);
    expect(testSupportIn(STUDIO_DIR, compiledFiles(STUDIO_DIR, 'tsconfig.app.json', extra), extra)).toEqual([
      'src/test/setup.ts',
    ]);
  });
});

describe('test support: the test project', () => {
  it('reads the imports of the five test files → each imports src/test/home-test-kit.tsx', () => {
    const users = [
      'src/app/app.test.tsx',
      'src/features/home/command-block.test.tsx',
      'src/features/home/connection-status.test.tsx',
      'src/features/home/home-page.test.tsx',
      'src/lib/engine/engine-client.test.ts',
    ];
    expect(users.filter((file) => !importTargets(STUDIO_DIR, file).includes(KIT))).toEqual([]);
  });
});
