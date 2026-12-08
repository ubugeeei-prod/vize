/**
 * Manifest-driven hydration for the pinned third-party fixture corpus.
 *
 * Submodules remain the canonical checkout mechanism for now; this command is
 * the additive migration path. It reads the same registry revision pins and
 * materializes those exact revisions at the same paths, without fetching any
 * other fixture. A hydrated fixture whose HEAD already matches its pin is left
 * untouched, so repeated runs are cheap and idempotent.
 *
 *   node tools/support/compat/fixtures/fixture-fetch.ts list [--fixtures id,id]
 *   node tools/support/compat/fixtures/fixture-fetch.ts status [--fixtures id,id]
 *   node tools/support/compat/fixtures/fixture-fetch.ts fetch [--fixtures id,id] [--jobs N] [--recursive]
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const registryPath = "tests/_fixtures/vue-ecosystem-fixtures.json";
const benchmarkPath = "tests/_fixtures/vue-benchmarks-upstream.json";
const defaultJobs = 4;

export interface PinnedFixture {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly fixturePath: string;
  readonly repository: string;
  readonly revision: string;
  readonly source: string;
}

export type FixtureState = "current" | "missing" | "drifted" | "foreign" | "invalid";

export interface FixtureStatus extends PinnedFixture {
  readonly state: FixtureState;
  readonly head?: string;
  readonly detail?: string;
}

interface RegistryProject {
  readonly id?: unknown;
  readonly fixturePath?: unknown;
  readonly repository?: unknown;
  readonly revision?: unknown;
}

interface GitResult {
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

function readJson(root: string, relativePath: string): unknown {
  return JSON.parse(readFileSync(path.join(root, relativePath), "utf8"));
}

function fixtureName(fixturePath: string): string {
  return path.posix.basename(fixturePath);
}

function validRelativePath(fixturePath: string): boolean {
  if (path.posix.isAbsolute(fixturePath)) return false;
  const normalized = path.posix.normalize(fixturePath);
  return (
    normalized === fixturePath &&
    normalized !== "." &&
    !normalized.startsWith("../") &&
    !normalized.includes("/../")
  );
}

function validRevision(revision: string): boolean {
  return /^[0-9a-f]{40}$/u.test(revision);
}

function validRepository(repository: string): boolean {
  return repository.length > 0 && !repository.startsWith("-") && !/\s/u.test(repository);
}

function pinnedFixture(value: RegistryProject, source: string, fallbackId?: string): PinnedFixture {
  const fixturePath = typeof value.fixturePath === "string" ? value.fixturePath : "";
  const repository = typeof value.repository === "string" ? value.repository : "";
  const revision = typeof value.revision === "string" ? value.revision : "";
  const id = typeof value.id === "string" ? value.id : (fallbackId ?? fixtureName(fixturePath));
  if (
    !id ||
    !validRelativePath(fixturePath) ||
    !validRepository(repository) ||
    !validRevision(revision)
  ) {
    throw new Error(
      `${source}: invalid pinned fixture entry for ${id || fixturePath || "unknown"}`,
    );
  }
  return { id, aliases: [id], fixturePath, repository, revision, source };
}

export function readPinnedFixtures(root = repositoryRoot): PinnedFixture[] {
  const fixtures: PinnedFixture[] = [];
  const registry = readJson(root, registryPath) as { projects?: RegistryProject[] };
  if (!Array.isArray(registry.projects)) {
    throw new Error(`${registryPath}: projects must be an array`);
  }
  for (const project of registry.projects) {
    fixtures.push(pinnedFixture(project, registryPath));
  }

  const benchmark = readJson(root, benchmarkPath) as RegistryProject;
  fixtures.push(
    pinnedFixture(
      benchmark,
      benchmarkPath,
      fixtureName(typeof benchmark.fixturePath === "string" ? benchmark.fixturePath : ""),
    ),
  );

  // Some logical projects are separate lenses over one upstream checkout
  // (Primevue, Volt and the showcase share the same repository and pin). The
  // hydration unit is the checkout path, so identical aliases collapse while
  // conflicting pins remain a registry error.
  const byPath = new Map<
    string,
    { -readonly [Key in keyof PinnedFixture]: PinnedFixture[Key] } & { aliases: string[] }
  >();
  for (const fixture of fixtures) {
    const existing = byPath.get(fixture.fixturePath);
    if (existing) {
      if (existing.repository !== fixture.repository || existing.revision !== fixture.revision) {
        throw new Error(`conflicting pins for fixture path: ${fixture.fixturePath}`);
      }
      for (const alias of fixture.aliases) {
        if (!existing.aliases.includes(alias)) existing.aliases.push(alias);
      }
      continue;
    }
    byPath.set(fixture.fixturePath, { ...fixture, aliases: [...fixture.aliases] });
  }
  return [...byPath.values()].sort((left, right) =>
    left.fixturePath.localeCompare(right.fixturePath),
  );
}

export function selectFixtures(fixtures: readonly PinnedFixture[], list?: string): PinnedFixture[] {
  if (!list?.trim()) return [...fixtures];
  const requested = list
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const byName = new Map<string, PinnedFixture>();
  const byPath = new Map(fixtures.map((fixture) => [fixture.fixturePath, fixture]));
  for (const fixture of fixtures) {
    for (const alias of fixture.aliases) byName.set(alias, fixture);
  }
  const selected: PinnedFixture[] = [];
  for (const id of requested) {
    const fixture = byName.get(id) ?? byPath.get(id);
    if (!fixture) throw new Error(`unknown fixture: ${id}`);
    if (!selected.includes(fixture)) selected.push(fixture);
  }
  return selected;
}

function git(cwd: string, args: readonly string[]): GitResult {
  const result = spawnSync("git", [...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LANG: "C", LC_ALL: "C" },
    maxBuffer: 8 * 1024 * 1024,
  });
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
}

function gitAsync(cwd: string, args: readonly string[]): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...args], {
      cwd,
      env: { ...process.env, LANG: "C", LC_ALL: "C" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (status, signal) => {
      resolve({ status, signal, stdout, stderr });
    });
  });
}

function resultDetail(result: GitResult): string {
  if (result.error) return result.error.message;
  const detail = (result.stderr || result.stdout).trim().split("\n").at(-1);
  return detail || `git exited ${result.status ?? result.signal ?? "without a status"}`;
}

function redirectedFixturePath(root: string, fixturePath: string): string | undefined {
  const directory = path.resolve(root, fixturePath);
  const relative = path.relative(root, directory);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return "fixture path escapes the workspace";
  }
  let current = directory;
  while (current !== root) {
    try {
      if (lstatSync(current).isSymbolicLink()) {
        return `fixture path crosses a symlink: ${path.relative(root, current)}`;
      }
    } catch (error: unknown) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") {
        return error instanceof Error ? error.message : String(error);
      }
    }
    const parent = path.dirname(current);
    if (parent === current) return "fixture path escapes the workspace";
    current = parent;
  }
  return undefined;
}

function realpathOrSelf(directory: string): string {
  try {
    return realpathSync(directory);
  } catch {
    return directory;
  }
}

// A plain directory inside the host repository still answers `git rev-parse`
// because Git discovers the parent checkout, so a fixture checkout is only
// real when its worktree root is the fixture directory itself. Submodules
// whose `.git` is a file report the same top-level, so they pass unchanged.
function readCheckoutHead(root: string, fixturePath: string): string | null | undefined {
  const directory = path.join(root, fixturePath);
  const topLevel = git(directory, ["rev-parse", "--show-toplevel"]);
  if (topLevel.error || topLevel.signal || topLevel.status !== 0) return undefined;
  if (realpathOrSelf(topLevel.stdout.trim()) !== realpathOrSelf(directory)) return undefined;
  const result = git(directory, ["rev-parse", "--verify", "HEAD"]);
  if (result.error || result.signal || result.status !== 0) return null;
  const head = result.stdout.trim();
  return validRevision(head) ? head : undefined;
}

function isNonEmptyDirectory(directory: string): boolean {
  try {
    return existsSync(directory) && readdirSync(directory).length > 0;
  } catch {
    return false;
  }
}

export function inspectFixture(root: string, fixture: PinnedFixture): FixtureStatus {
  const directory = path.join(root, fixture.fixturePath);
  const redirected = redirectedFixturePath(root, fixture.fixturePath);
  if (redirected) return { ...fixture, state: "foreign", detail: redirected };
  if (!existsSync(directory) || !isNonEmptyDirectory(directory)) {
    return { ...fixture, state: "missing" };
  }
  const head = readCheckoutHead(root, fixture.fixturePath);
  if (head === undefined) {
    return { ...fixture, state: "foreign", detail: "path is not a git checkout" };
  }
  // A repository whose HEAD is unborn is only retryable when it carries no local
  // work: staged or untracked files would be overwritten by the forced checkout,
  // so a dirty unborn checkout is foreign rather than missing.
  if (head === null) {
    const dirty = git(directory, ["status", "--porcelain"]);
    if (dirty.error || dirty.signal || dirty.status !== 0) {
      return {
        ...fixture,
        state: "invalid",
        detail: `cannot inspect unborn checkout: ${resultDetail(dirty)}`,
      };
    }
    if (dirty.stdout.trim().length > 0) {
      return { ...fixture, state: "foreign", detail: "unborn checkout holds local work" };
    }
    return { ...fixture, state: "missing", detail: "checkout has no commit yet" };
  }
  const dirty = git(directory, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (dirty.error || dirty.signal || dirty.status !== 0) {
    return {
      ...fixture,
      state: "invalid",
      detail: `cannot inspect checkout: ${resultDetail(dirty)}`,
    };
  }
  if (dirty.stdout.trim().length > 0) {
    return { ...fixture, state: "foreign", head, detail: "checkout holds local work" };
  }
  if (head === fixture.revision) {
    return { ...fixture, state: "current", head };
  }
  return { ...fixture, state: "drifted", head, detail: `checked out ${head}` };
}

async function initializeEmptyFixture(
  root: string,
  fixture: PinnedFixture,
): Promise<string | undefined> {
  const directory = path.join(root, fixture.fixturePath);
  if (existsSync(directory) && !isNonEmptyDirectory(directory)) {
    mkdirSync(directory, { recursive: true });
  } else if (!existsSync(directory)) {
    mkdirSync(directory, { recursive: true });
  }
  const initialized = await gitAsync(directory, ["init", "--initial-branch=main"]);
  if (initialized.error || initialized.signal || initialized.status !== 0) {
    return resultDetail(initialized);
  }
  return undefined;
}

// Hydrated checkouts keep `origin` pointing at the pinned repository so the
// submodule update path can still fetch commits the pin does not contain.
async function ensureOriginRemote(
  root: string,
  fixture: PinnedFixture,
): Promise<string | undefined> {
  const directory = path.join(root, fixture.fixturePath);
  const existing = await gitAsync(directory, ["remote", "get-url", "origin"]);
  if (!existing.error && !existing.signal && existing.status === 0) {
    if (existing.stdout.trim() === fixture.repository) return undefined;
    const updated = await gitAsync(directory, ["remote", "set-url", "origin", fixture.repository]);
    if (!updated.error && !updated.signal && updated.status === 0) return undefined;
    return resultDetail(updated);
  }
  const added = await gitAsync(directory, ["remote", "add", "origin", fixture.repository]);
  if (added.error || added.signal || added.status !== 0) {
    return resultDetail(added);
  }
  return undefined;
}

async function fetchPinnedRevision(
  root: string,
  fixture: PinnedFixture,
): Promise<string | undefined> {
  const directory = path.join(root, fixture.fixturePath);
  const shallow = await gitAsync(directory, [
    "fetch",
    "--depth",
    "1",
    "--no-tags",
    fixture.repository,
    fixture.revision,
  ]);
  if (!shallow.error && !shallow.signal && shallow.status === 0) return undefined;
  const detail = `${shallow.stderr}
${shallow.stdout}`;
  const unsupported = [
    `Server does not allow request for unadvertised object ${fixture.revision}`,
    `remote error: upload-pack: not our ref ${fixture.revision}`,
    `couldn't find remote ref ${fixture.revision}`,
  ].some((message) => detail.includes(message));
  if (!unsupported) return resultDetail(shallow);

  // Some Git servers do not advertise arbitrary object ids. The compatibility
  // fallback fetches every branch head explicitly: a bare `git fetch <url>`
  // only downloads the remote HEAD, which cannot reach a pin that lives on a
  // non-default branch. It is only attempted after the shallow pin fetch
  // failed, so normal hydration never pays for unrelated history.
  const full = await gitAsync(directory, [
    "fetch",
    "--no-tags",
    fixture.repository,
    "+refs/heads/*:refs/remotes/fixture-fetch/*",
  ]);
  if (full.error || full.signal || full.status !== 0) {
    return `${resultDetail(shallow)}; full fallback failed: ${resultDetail(full)}`;
  }
  return undefined;
}

async function checkoutPinnedRevision(
  root: string,
  fixture: PinnedFixture,
): Promise<string | undefined> {
  const directory = path.join(root, fixture.fixturePath);
  const checkout = await gitAsync(directory, ["checkout", "--force", "--detach", fixture.revision]);
  if (checkout.error || checkout.signal || checkout.status !== 0) {
    return resultDetail(checkout);
  }
  const head = readCheckoutHead(root, fixture.fixturePath);
  if (head !== fixture.revision) {
    return `checked out ${head ?? "no revision"}, expected ${fixture.revision}`;
  }
  return undefined;
}

async function hydrateNestedSubmodules(
  root: string,
  fixture: PinnedFixture,
): Promise<string | undefined> {
  const directory = path.join(root, fixture.fixturePath);
  const declared = await gitAsync(directory, ["cat-file", "-e", `${fixture.revision}:.gitmodules`]);
  if (declared.error || declared.signal || declared.status === null) {
    return `cannot inspect pinned nested fixture metadata: ${resultDetail(declared)}`;
  }
  if (declared.status !== 0) return undefined;
  if (!existsSync(path.join(directory, ".gitmodules"))) {
    return "pinned revision declares .gitmodules, but the local file is missing";
  }
  const nested = await gitAsync(directory, [
    "submodule",
    "update",
    "--checkout",
    "--init",
    "--recursive",
    "--depth",
    "1",
  ]);
  if (nested.error || nested.signal || nested.status !== 0) {
    const detail = `nested fixture hydration failed: ${resultDetail(nested)}`;
    const cleanup = await gitAsync(directory, ["submodule", "deinit", "--force", "--all"]);
    if (cleanup.error || cleanup.signal || cleanup.status !== 0) {
      return `${detail}; partial nested cleanup failed: ${resultDetail(cleanup)}`;
    }
    return detail;
  }
  return undefined;
}

export async function fetchFixture(
  root: string,
  fixture: PinnedFixture,
  recursive = false,
): Promise<FixtureStatus> {
  const before = inspectFixture(root, fixture);
  if (before.state === "current") {
    if (!recursive) return before;
    const nested = await hydrateNestedSubmodules(root, fixture);
    return nested ? { ...fixture, state: "invalid", detail: nested } : before;
  }
  if (before.state === "foreign") return before;
  if (before.state === "invalid") return before;

  const initialize = await initializeEmptyFixture(root, fixture);
  if (initialize) return { ...fixture, state: "invalid", detail: initialize };
  const remote = await ensureOriginRemote(root, fixture);
  if (remote) return { ...fixture, state: "invalid", detail: remote };
  const fetched = await fetchPinnedRevision(root, fixture);
  if (fetched) return { ...fixture, state: "invalid", detail: fetched };
  const checkedOut = await checkoutPinnedRevision(root, fixture);
  if (checkedOut) return { ...fixture, state: "invalid", detail: checkedOut };
  if (recursive) {
    const nested = await hydrateNestedSubmodules(root, fixture);
    if (nested) return { ...fixture, state: "invalid", detail: nested };
  }
  return inspectFixture(root, fixture);
}

async function fetchSelected(
  root: string,
  fixtures: readonly PinnedFixture[],
  jobs: number,
  recursive: boolean,
): Promise<FixtureStatus[]> {
  const results: (FixtureStatus | undefined)[] = Array.from({ length: fixtures.length });
  let next = 0;
  const worker = async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= fixtures.length) return;
      const fixture = fixtures[index]!;
      process.stdout.write(`fetch ${fixture.id}: ${fixture.fixturePath}\n`);
      results[index] = await fetchFixture(root, fixture, recursive);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
  return results.map((result, index) => {
    if (!result) throw new Error(`internal error: no result for ${fixtures[index]!.id}`);
    return result;
  });
}

function parseArguments(argv: readonly string[]): {
  command: string;
  fixtures?: string;
  jobs: number;
  root: string;
  recursive: boolean;
} {
  const [command = "status", ...rest] = argv;
  if (!["list", "status", "fetch"].includes(command)) {
    throw new Error(`unknown command: ${command || "missing"}`);
  }
  const options: { fixtures?: string; jobs: number; root: string; recursive: boolean } = {
    jobs: defaultJobs,
    root: repositoryRoot,
    recursive: false,
  };
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index]!;
    const value = rest[index + 1];
    if (argument === "--fixtures" && value) {
      options.fixtures = value;
      index += 1;
    } else if (argument === "--recursive") {
      options.recursive = true;
    } else if (argument === "--jobs" && value) {
      options.jobs = Number.parseInt(value, 10);
      if (!Number.isInteger(options.jobs) || options.jobs < 1) {
        throw new Error("--jobs must be a positive integer");
      }
      index += 1;
    } else if (argument === "--root" && value) {
      options.root = path.resolve(value);
      index += 1;
    } else {
      throw new Error(`unknown argument: ${argument}`);
    }
  }
  return { command, ...options };
}

function printStatus(statuses: readonly FixtureStatus[]): void {
  for (const status of statuses) {
    const detail = status.detail ? ` (${status.detail})` : "";
    process.stdout.write(`${status.state} ${status.id} ${status.fixturePath}${detail}\n`);
  }
}

function summarize(statuses: readonly FixtureStatus[]): Record<FixtureState, number> {
  const counts: Record<FixtureState, number> = {
    current: 0,
    missing: 0,
    drifted: 0,
    foreign: 0,
    invalid: 0,
  };
  for (const status of statuses) counts[status.state] += 1;
  return counts;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const options = parseArguments(argv);
  const fixtures = selectFixtures(readPinnedFixtures(options.root), options.fixtures);
  if (options.command === "list") {
    for (const fixture of fixtures) {
      process.stdout.write(`${fixture.id} ${fixture.fixturePath} ${fixture.revision}\n`);
    }
    return 0;
  }
  if (options.command === "status") {
    const statuses = fixtures.map((fixture) => inspectFixture(options.root, fixture));
    printStatus(statuses);
    const counts = summarize(statuses);
    process.stdout.write(
      `status: ${counts.current} current, ${statuses.length - counts.current} not current\n`,
    );
    return counts.current === statuses.length ? 0 : 1;
  }

  const statuses = await fetchSelected(options.root, fixtures, options.jobs, options.recursive);
  printStatus(statuses);
  const counts = summarize(statuses);
  process.stdout.write(
    `fetch: ${counts.current} current, ${counts.missing} missing, ${counts.drifted} drifted, ${counts.foreign} foreign, ${counts.invalid} invalid\n`,
  );
  return counts.current === statuses.length ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (status) => {
      process.exitCode = status;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      console.error(
        "Usage: fixture-fetch.ts list|status|fetch [--fixtures id,id] [--jobs N] [--recursive] [--root PATH]",
      );
      process.exitCode = 2;
    },
  );
}
