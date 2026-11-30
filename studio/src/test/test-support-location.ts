/// <reference types="node" />
// Used by unit tests and by `bun run lint` (`scripts/repository-rules.ts`); nothing in the app imports it. Where
// shared unit-test support lives (issue #14, requirement R1 to R3): the app project compiles no test support, the test
// project compiles all of it, and nothing imports the old path of Home's test kit. A project's file list is the
// TypeScript compiler's own answer from the project's own tsconfig, the set `tsc -p <project> --listFilesOnly` prints.
// A file given in memory is held by the compiler host and never written. Every function takes the `studio/` folder it
// reads, so a case can give one of its own (issue 696, R3c).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/** `studio/`. */
export const STUDIO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Home's test kit, where it lives, relative to `studio/` without its extension. */
export const KIT = 'src/test/home-test-kit';
/** Where Home's test kit lived before issue 14. */
export const OLD_KIT = 'src/features/home/home-test-kit';

/** What the rule names: a file relative to `studio/`, and why. */
export interface LocationFinding {
  file: string;
  reason: string;
}

/** `file` relative to `studio`, with forward slashes. */
export function rel(studio: string, file: string): string {
  return path.relative(studio, file).split(path.sep).join('/');
}

function isUnder(file: string, dir: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** The options and root files of `<studio>/<project>`, as its own tsconfig gives them. */
function readProject(studio: string, project: string): ts.ParsedCommandLine {
  const configPath = path.join(studio, project);
  const read = ts.readConfigFile(configPath, (file) => ts.sys.readFile(file));
  if (read.error !== undefined) {
    throw new Error(`${project}: ${ts.flattenDiagnosticMessageText(read.error.messageText, '\n')}`);
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, studio, undefined, configPath);
  if (parsed.errors.length > 0) {
    const messages = parsed.errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    throw new Error(`${project}: ${messages.join('; ')}`);
  }
  return parsed;
}

/**
 * The absolute paths of every file the compiler reads for `<studio>/<project>` under the project's own options. With
 * `memory` (paths under `studio` to source text) given, those files, held in the compiler host's memory alone, are
 * the only roots, so the compiler reads them and what they import and not the project's file list; with none, the
 * roots are the project's own file list.
 */
export function compiledFiles(studio: string, project: string, memory: Record<string, string> = {}): string[] {
  const parsed = readProject(studio, project);
  const held = new Map(Object.entries(memory).map(([file, text]) => [path.join(studio, file), text]));
  const host = ts.createCompilerHost(parsed.options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (file) => held.has(path.resolve(file)) || fileExists.call(host, file);
  host.readFile = (file) => held.get(path.resolve(file)) ?? readFile.call(host, file);
  host.getSourceFile = (file, languageVersion, onError, shouldCreate) => {
    const text = held.get(path.resolve(file));
    return text === undefined
      ? getSourceFile.call(host, file, languageVersion, onError, shouldCreate)
      : ts.createSourceFile(file, text, languageVersion, true);
  };
  const program = ts.createProgram({
    rootNames: held.size > 0 ? [...held.keys()] : parsed.fileNames,
    options: parsed.options,
    host,
  });
  return program.getSourceFiles().map((source) => path.resolve(source.fileName));
}

/** Every module specifier `source` names: import, export from, `import()`, `import x = require()`, type imports. */
function specifiersOf(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
      if (ts.isStringLiteralLike(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [first] = node.arguments;
      if (first !== undefined && ts.isStringLiteralLike(first)) found.push(first.text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const expression = node.moduleReference.expression;
      if (ts.isStringLiteralLike(expression)) found.push(expression.text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const literal = node.argument.literal;
      if (ts.isStringLiteralLike(literal)) found.push(literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function parse(file: string, text: string = readFileSync(file, 'utf8')): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** `vitest`, `@testing-library/*` or `@cloudscape-design/components/test-utils/*`. */
function isTestOnlyPackage(specifier: string): boolean {
  return (
    specifier === 'vitest' ||
    specifier.startsWith('vitest/') ||
    specifier.startsWith('@testing-library/') ||
    specifier.startsWith('@cloudscape-design/components/test-utils/')
  );
}

/**
 * The test support among `files` (absolute paths), relative to `studio` and sorted: each file under `src/` that is
 * under `src/test/` or imports a test-only package. `memory` holds the text of files that exist only in memory.
 */
export function testSupportIn(studio: string, files: string[], memory: Record<string, string> = {}): string[] {
  const src = path.join(studio, 'src');
  const testDir = path.join(src, 'test');
  const held = new Map(Object.entries(memory).map(([file, text]) => [path.join(studio, file), text]));
  return files
    .filter((file) => isUnder(file, src))
    .filter(
      (file) => isUnder(file, testDir) || specifiersOf(parse(file, held.get(file))).some((s) => isTestOnlyPackage(s)),
    )
    .map((file) => rel(studio, file))
    .sort();
}

/** Every file under `dir`, recursively, as absolute paths; none when `dir` does not exist. */
export function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** The targets of the relative imports of `<studio>/<file>`, relative to `studio` without their extension. */
export function importTargets(studio: string, file: string): string[] {
  const absolute = path.join(studio, file);
  return specifiersOf(parse(absolute)).flatMap((specifier) =>
    specifier.startsWith('.')
      ? [rel(studio, path.resolve(path.dirname(absolute), specifier)).replace(/\.(tsx?|jsx?)$/, '')]
      : [],
  );
}

/** The source files under `<studio>/src/` that import the old path of Home's test kit, relative to `studio`, sorted. */
export function oldKitImporters(studio: string): string[] {
  return filesUnder(path.join(studio, 'src'))
    .filter((file) => /\.(tsx?|jsx?)$/.test(file))
    .map((file) => rel(studio, file))
    .filter((file) => importTargets(studio, file).includes(OLD_KIT))
    .sort();
}

/**
 * What the rule names in `studio`, given the two projects' file lists (absolute paths): a file of test support the
 * app project compiles, a file under `src/test/` the test project does not, and a source file importing the old path
 * of Home's test kit.
 */
export function locationFindings(
  studio: string,
  lists: { appFiles: string[]; testFiles: string[] },
): LocationFinding[] {
  const inApp = testSupportIn(studio, lists.appFiles).map((file) => ({
    file,
    reason:
      'test support compiled by the app project (tsconfig.app.json): under src/test/ or importing a test-only package',
  }));
  const compiled = new Set(lists.testFiles.map((file) => path.resolve(file)));
  const notInTest = filesUnder(path.join(studio, 'src', 'test'))
    .filter((file) => !compiled.has(file))
    .map((file) => ({
      file: rel(studio, file),
      reason: 'a file under src/test/ the test project (tsconfig.test.json) does not compile',
    }))
    .sort((a, b) => a.file.localeCompare(b.file));
  const oldPath = oldKitImporters(studio).map((file) => ({
    file,
    reason: `imports ${OLD_KIT}, the old path of Home's test kit; it is ${KIT}`,
  }));
  return [...inApp, ...notInTest, ...oldPath];
}
