// The product checks of starts that must fail (issues 34, 437 and 484, test-criteria.md): ports that collide, on the host
// or in the form's namespace, and an image that does not build. One list of cases, the same on every platform. Each
// case starts its own form with the start line; after a failing one the stop line and the line that removes the
// volume too leave nothing of the form.
//
// `engine.product-does-not-come-up-on-a-port-collision` (on request: run it with `pm-check --checks`),
// `engine.product-start-fails-when-the-image-does-not-build`.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';

import { expect, freePortExcept, OwnEmulator, test, type Ctx } from './support';
import { runAt } from './support/product-inspect';
import {
  expectExit,
  Form,
  LINES,
  NEVER_STARTED,
  productPath,
  productTimeout,
  START_BOUND_MS,
  STOP_BOUND_MS,
  tail,
  UP_BOUND_MS,
  waitReachable,
  type CommandResult,
  type FormOptions,
} from './support/product';

/** The port as a whole number in a text (not part of a longer number). */
function namesPort(text: string, port: number): boolean {
  return new RegExp(`(^|\\D)${String(port)}(\\D|$)`).test(text);
}

/** A free loopback port none of the check's forms took and none of the run's or the defaults. */
async function freeOwnPort(ctx: Ctx, taken: number[]): Promise<number> {
  const port = await freePortExcept(ctx.home, [
    ctx.emulatorPort,
    ctx.enginePort,
    ctx.studioPort,
    9297,
    8296,
    8297,
    ...taken,
  ]);
  taken.push(port);
  return port;
}

/** A listener of the check on `127.0.0.1:<port>`, closed when the check ends. */
async function holdPort(ctx: Ctx, port: number): Promise<void> {
  const server = net.createServer((socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  ctx.own({ dispose: () => new Promise<void>((resolve) => server.close(() => resolve())) });
  ctx.log(`the check listens on 127.0.0.1:${String(port)}`);
}

/** The output of a command, both streams. */
function outputOf(result: CommandResult): string {
  return `${result.stdout}\n${result.stderr}`;
}

interface Case {
  what: string;
  /** The form's options, from free ports the case takes; `port` is the number the case is about. */
  options(take: () => Promise<number>): Promise<{ options: FormOptions; port: number }>;
  /** Before the start: a listener of the check on the form's Studio or engine port, or an emulator of its own. */
  before?: 'hold-studio' | 'hold-engine';
  /** What the case observes after the start line. */
  then: (ctx: Ctx, form: Form, started: CommandResult, port: number, what: string) => Promise<void>;
}

/** The start line exits non-zero and its output names the port. */
async function refusedNamingPort(_ctx: Ctx, _form: Form, started: CommandResult, port: number, what: string) {
  expectExit(started, 'non-zero');
  expect(
    namesPort(outputOf(started), port),
    `${what}: the output of ${started.line} names ${String(port)}; output:\n${tail(started)}`,
  ).toBe(true);
}

/**
 * The start line exits non-zero, `docker compose logs emuforge` holds a line with both variables and the number, and
 * the form's emulator was never started: it waits for `emuforge` to be healthy (#484 R8).
 */
function refusedByEmuforge(other: string) {
  return async (_ctx: Ctx, form: Form, started: CommandResult, port: number, what: string) => {
    expectExit(started, 'non-zero');
    const logs = await form.run(form.compose('logs', '--no-color', 'emuforge'), STOP_BOUND_MS);
    expect(
      outputOf(logs)
        .split('\n')
        .filter((line) => line.includes('EMULATOR_PORT') && line.includes(other) && namesPort(line, port)),
      `${what}: lines of ${logs.line} with EMULATOR_PORT, ${other} and ${String(port)}; output:\n${tail(logs)}`,
    ).not.toEqual([]);
    const emulators = (await form.containers()).filter((c) => c.service === 'aws-emulator');
    expect(
      emulators.filter((c) => c.running || c.startedAt !== NEVER_STARTED).map((c) => `${c.name} ${c.startedAt}`),
      `${what}: containers of aws-emulator that were started`,
    ).toEqual([]);
  };
}

const CASES: Case[] = [
  {
    what: "Studio's port taken on the host",
    before: 'hold-studio',
    async options(take) {
      const port = await take();
      return { options: { studioPort: port }, port };
    },
    then: refusedNamingPort,
  },
  {
    what: "the engine's port taken on the host",
    before: 'hold-engine',
    async options(take) {
      const port = await take();
      return { options: { enginePort: port }, port };
    },
    then: refusedNamingPort,
  },
  {
    what: "Studio's and the engine's ports equal",
    async options(take) {
      const port = await take();
      return { options: { enginePort: port, studioPort: port }, port };
    },
    then: refusedNamingPort,
  },
  {
    what: "EMULATOR_PORT equal to the engine's port",
    async options(take) {
      const port = await take();
      return { options: { emulatorPort: port, enginePort: port }, port };
    },
    then: refusedByEmuforge('EMUFORGE_ENGINE_PORT'),
  },
  {
    what: "EMULATOR_PORT equal to Studio's port",
    async options(take) {
      const port = await take();
      return { options: { emulatorPort: port, studioPort: port }, port };
    },
    then: refusedByEmuforge('EMUFORGE_STUDIO_PORT'),
  },
];

test('engine.product-does-not-come-up-on-a-port-collision', async ({ ctx }) => {
  // Each failing case: its start, its stop line, the line that removes the volume and the cleanup's; the last case: a
  // start, the cleanup's stop and an emulator of the check's own.
  const starts = CASES.length + 1;
  test.setTimeout(productTimeout(starts, 3 * starts) + UP_BOUND_MS);
  const taken: number[] = [];

  for (const c of CASES) {
    const { options, port } = await c.options(() => freeOwnPort(ctx, taken));
    const form = await Form.create(ctx, options);
    taken.push(form.emulatorPort, form.enginePort, form.studioPort);
    const what = `${c.what} (${form.project}, port ${String(port)})`;
    if (c.before === 'hold-studio') await holdPort(ctx, form.studioPort);
    if (c.before === 'hold-engine') await holdPort(ctx, form.enginePort);
    ctx.log(`case: ${what}`);

    const started = await form.start();
    await c.then(ctx, form, started, port, what);

    // After each failing case → the stop line exits 0, and after the line that removes the volume too no container,
    // network or volume of the form is left.
    const stopped = await form.stop();
    expect(stopped.code, `${what}: ${stopped.line}: exit code; output:\n${tail(stopped)}`).toBe(0);
    const removed = await form.removeVolume();
    expect(removed.code, `${what}: ${removed.line}: exit code; output:\n${tail(removed)}`).toBe(0);
    expect(
      { ...(await form.waitGone()), volumes: await form.volumes() },
      `${what}: what is left of ${form.project}`,
    ).toEqual({ containers: [], networks: [], volumes: [] });
  }

  // An emulator of the check's own published on the host's 127.0.0.1:<EMULATOR_PORT> → exit 0 and health
  // `reachable: true` (not a collision any more).
  const own = await OwnEmulator.start(ctx);
  const form = await Form.create(ctx, { emulatorPort: own.port });
  const what = `an emulator of the check's own on 127.0.0.1:${String(own.port)} (${form.project})`;
  const started = await form.start();
  expect(started.code, `${what}: ${started.line}: exit code; output:\n${tail(started)}`).toBe(0);
  expect(await waitReachable(form.enginePort, true), `${what}: GET /__emuforge/health`).toMatchObject({
    status: 200,
    body: { emulator: { reachable: true } },
  });
});

// Eight Docker phases at most: tag, inspect, inspect after down, remove containers,
// remove networks and volumes, verify resources, remove images, verify tags. Compose can take 320 + 80 s
// including Proc.stop. Direct Docker commands get SIGKILL at their bound.
const DOCKER_BOUND_MS = 17_500;
const execDocker = promisify(execFile);

test('engine.product-start-fails-when-the-image-does-not-build', async ({ ctx }) => {
  test.setTimeout(productTimeout(1, 2) + 60_000);
  expect(ctx.productImage).toBeTruthy();
  expect(ctx.emulatorImage).toBeTruthy();
  const image = `${ctx.productImage}-no-build`;
  const emulatorImage = `${ctx.emulatorImage}-no-build`;

  // Own the project here: Form.dispose would inspect it again without a bound after the verdict.
  const taken: number[] = [];
  const studio = await freeOwnPort(ctx, taken);
  const project = image; // Includes the integration run ID and the check suffix.
  const controls = path.join(ctx.checkout, 'tests/integration/studio/support/product-controls.yml');
  const env: Record<string, string> = {
    PATH: productPath(ctx),
    HOME: ctx.home,
    COMPOSE_PROJECT_NAME: project,
    BUILDKIT_PROGRESS: 'plain',
    COMPOSE_FILE: ['docker-compose.yml', controls, 'no-build.yml'].join(path.delimiter),
    EMUFORGE_STUDIO_PORT: String(studio),
    EMUFORGE_ENGINE_PORT: String(await freeOwnPort(ctx, taken)),
    EMULATOR_PORT: String(await freeOwnPort(ctx, taken)),
    EMUFORGE_IMAGE: image,
    EMUFORGE_EMULATOR_IMAGE: emulatorImage,
  };
  for (const key of ['DOCKER_CONFIG', 'DOCKER_HOST', 'DOCKER_CONTEXT']) {
    const value = process.env[key];
    if (value) env[key] = value;
  }

  fs.mkdirSync(ctx.tmp, { recursive: true });
  fs.appendFileSync(path.join(ctx.tmp, 'product-projects'), `${project}\n`);
  const dir = fs.mkdtempSync(path.join(ctx.tmp, 'no-build-'));
  const errors: string[] = [];
  // Record failures without interrupting the remaining cleanup or losing a pre-cleanup finding.
  async function checked(args: string[]) {
    try {
      const { stdout } = await execDocker('docker', args, {
        cwd: dir,
        env,
        timeout: DOCKER_BOUND_MS,
        killSignal: 'SIGKILL',
      });
      ctx.log(`docker ${args.join(' ')}: ${stdout.trim()}`);
      return stdout.trim();
    } catch (error) {
      errors.push(String(error));
      return undefined;
    }
  }
  const inspect = (tag: string) => checked(['image', 'ls', '-q', `${tag}:latest`]);
  try {
    // Keep the product Compose file and target only the missing input in the scratch Dockerfile.
    // No base pulls, compiler stages or independent emulator build precede this COPY.
    fs.copyFileSync(path.join(ctx.checkout, 'docker-compose.yml'), path.join(dir, 'docker-compose.yml'));
    fs.mkdirSync(path.join(dir, 'infra/emuforge'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'engine'));
    fs.copyFileSync(path.join(ctx.checkout, 'engine/Cargo.lock'), path.join(dir, 'engine/Cargo.lock'));
    fs.writeFileSync(path.join(dir, 'infra/emuforge/Dockerfile'), 'FROM scratch\nCOPY engine/Cargo.toml /engine/\n');
    fs.writeFileSync(
      path.join(dir, 'no-build.yml'),
      `services:
  aws-emulator:
    build: !reset null
    pull_policy: never
`,
    );
    if ((await checked(['tag', ctx.emulatorImage, emulatorImage])) !== undefined) {
      const started = await runAt(ctx, dir, LINES.start, env, START_BOUND_MS);
      expect(started.code, tail(started)).not.toBeNull();
      expectExit(started, 'non-zero');
      // Match the BuildKit step ID so a missing context or Dockerfile cannot satisfy the check.
      expect(outputOf(started), tail(started)).toMatch(
        /^(#\d+) .*COPY engine\/Cargo\.toml \/engine\/\s*$[\s\S]*?^\1 ERROR: .*engine\/Cargo\.toml.*(?:not found|no such file|does not exist)/im,
      );
    }
  } catch (error) {
    errors.push(String(error));
  } finally {
    const filter = ['-q', '--filter', `label=com.docker.compose.project=${project}`];
    async function resources() {
      const [containers, networks, volumes] = await Promise.all([
        checked(['ps', '-a', '--no-trunc', ...filter]),
        checked(['network', 'ls', '--no-trunc', ...filter]),
        checked(['volume', 'ls', ...filter]),
      ]);
      return { containers, networks, volumes };
    }
    const [before, product, emulator] = await Promise.all([resources(), inspect(image), inspect(emulatorImage)]);
    const empty = (state: typeof before) => Object.values(state).every((value) => value === '');
    if (!empty(before) || product !== '') errors.push(`Before cleanup: ${JSON.stringify({ ...before, product })}`);
    if (!empty(before)) {
      try {
        expectExit(await runAt(ctx, dir, LINES.removeVolume, env, STOP_BOUND_MS), 'zero');
      } catch (error) {
        errors.push(String(error));
      }
      const left = await resources();
      if (left.containers) await checked(['rm', '-f', ...left.containers.split('\n')]);
      await Promise.all([
        left.networks && checked(['network', 'rm', ...left.networks.split('\n')]),
        left.volumes && checked(['volume', 'rm', ...left.volumes.split('\n')]),
      ]);
      const remaining = await resources();
      if (!empty(remaining)) errors.push(`After cleanup: ${JSON.stringify(remaining)}`);
    }
    const tags = [];
    if (product !== '') tags.push(image);
    if (emulator !== '') tags.push(emulatorImage);
    if (tags.length) await checked(['image', 'rm', ...tags]);
    const after = await Promise.all([inspect(image), inspect(emulatorImage)]);
    if (after.some((value) => value !== '')) errors.push(`Images after cleanup: ${JSON.stringify(after)}`);
    try {
      fs.rmSync(dir, { recursive: true });
      expect(fs.existsSync(dir)).toBe(false);
    } catch (error) {
      errors.push(String(error));
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
