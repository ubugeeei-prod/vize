// The installed `vize` package starts its content mapper through
// `bin/vize-content-mapper` (`.exe` on Windows), which runs the native
// executable from the installed platform package. These checks prove a
// packed install takes that path, with no `node` reachable, and that it
// answers a whole host session byte for byte as the Node launcher does.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { copyDir, repoRoot } from "./process.ts";

const SESSION = "tests/fixtures/release/content-mapper-launch-session.json";
const FIXTURE_PROJECT = "crates/vize/tests/fixtures/content_mapper_project";

interface SessionFile {
  readonly requests: readonly Record<string, unknown>[];
}

/** The host's spelling of a path: TypeScript hosts send forward slashes. */
function hostPath(file: string): string {
  return file.split(path.sep).join("/");
}

/** The pinned session as wire frames, bound to `projectDir`. */
export function contentMapperSession(projectDir: string, root = repoRoot()): Buffer {
  const session = JSON.parse(fs.readFileSync(path.join(root, SESSION), "utf8")) as SessionFile;
  const project = hostPath(projectDir);
  const bind = (value: unknown): unknown => {
    if (typeof value === "string") return value.replaceAll("${project}", project);
    if (Array.isArray(value)) return value.map(bind);
    if (value !== null && typeof value === "object") {
      const file = (value as { file?: unknown }).file;
      if (typeof file === "string" && Object.keys(value).length === 1)
        return fs.readFileSync(path.join(projectDir, file), "utf8");
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, bind(item)]));
    }
    return value;
  };
  return Buffer.concat(
    session.requests.map((request) => {
      const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...(bind(request) as object) }));
      return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
    }),
  );
}

/** Each reply body by its JSON-encoded id, in arrival order. */
export function replyFrames(stdout: Buffer): Map<string, Buffer> {
  const replies = new Map<string, Buffer>();
  for (let offset = 0; offset < stdout.length;) {
    const end = stdout.indexOf("\r\n\r\n", offset);
    if (end < 0) throw new Error(`truncated reply header at byte ${offset}`);
    const length = /Content-Length: (\d+)/u.exec(stdout.subarray(offset, end).toString("latin1"));
    if (!length) throw new Error(`reply without Content-Length at byte ${offset}`);
    const body = stdout.subarray(end + 4, end + 4 + Number(length[1]));
    if (body.length !== Number(length[1])) throw new Error("truncated reply body");
    const id = JSON.stringify((JSON.parse(body.toString("utf8")) as { id?: unknown }).id ?? null);
    if (replies.has(id)) throw new Error(`duplicate reply for id ${id}`);
    replies.set(id, body);
    offset = end + 4 + body.length;
  }
  return replies;
}

/**
 * An environment whose PATH reaches no `node`: only what the POSIX shim
 * itself runs (`uname`) on Unix, and only System32 on Windows.
 */
export function nodeFreeEnvironment(scratch: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.toUpperCase() === "PATH") delete env[key];
  if (process.platform === "win32") {
    env.PATH = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
    return env;
  }
  const bin = path.join(scratch, "node-free-bin");
  fs.mkdirSync(bin, { recursive: true });
  const uname = (process.env.PATH ?? "")
    .split(path.delimiter)
    .map((dir) => path.join(dir, "uname"))
    .find((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile());
  if (!uname) throw new Error("cannot locate uname for the node-free PATH");
  const link = path.join(bin, "uname");
  if (!fs.existsSync(link)) fs.symlinkSync(uname, link);
  env.PATH = bin;
  return env;
}

/** The mapper program a TypeScript host starts from the installed package. */
export function installedMapperProgram(packageRoot: string): string {
  const shim = path.join(packageRoot, "bin", "vize-content-mapper");
  return process.platform === "win32" ? `${shim}.exe` : shim;
}

function serve(command: string, args: readonly string[], cwd: string, input: Buffer, env?: object) {
  const result = spawnSync(command, args, {
    cwd,
    env: env as NodeJS.ProcessEnv | undefined,
    input,
    maxBuffer: Infinity,
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (result.error) throw new Error(`cannot start ${command}: ${result.error.message}`);
  if (result.status !== 0)
    throw new Error(`${command} exited with ${result.status}: ${result.stderr.toString()}`);
  return result.stdout;
}

/**
 * Replays the pinned session through the installed package twice: as hosts
 * start it, with no `node` on PATH, and through `node bin/vize
 * content-mapper`. Every request must get one reply, identical in both.
 */
export function assertNativeContentMapperLaunch(installDir: string, scratch: string): void {
  const packageRoot = path.join(installDir, "node_modules", "vize");
  const projectDir = path.join(scratch, "content mapper launch project");
  copyDir(path.join(repoRoot(), FIXTURE_PROJECT), projectDir);
  const input = contentMapperSession(projectDir);
  const requests = replyFrames(input).size;
  const program = installedMapperProgram(packageRoot);
  const started = performance.now();
  const native = replyFrames(serve(program, [], packageRoot, input, nodeFreeEnvironment(scratch)));
  const nativeMs = performance.now() - started;
  const viaNode = replyFrames(
    serve(
      process.execPath,
      [path.join(packageRoot, "bin", "vize"), "content-mapper"],
      packageRoot,
      input,
    ),
  );
  if (native.size !== requests || viaNode.size !== requests)
    throw new Error(
      `expected ${requests} replies, native gave ${native.size} and node gave ${viaNode.size}`,
    );
  for (const [id, body] of viaNode) {
    const nativeBody = native.get(id);
    if (!nativeBody?.equals(body))
      throw new Error(
        `reply ${id} differs between launch paths\nnative: ${nativeBody?.toString("utf8").slice(0, 2000)}\nnode:   ${body.toString("utf8").slice(0, 2000)}`,
      );
  }
  console.log(
    `content mapper: ${program} served ${requests} replies natively in ${nativeMs.toFixed(0)} ms, byte-identical to the Node launcher`,
  );
  const tsgo = process.env.VIZE_TEST_CONTENT_MAPPER_TSGO ?? "";
  if (tsgo !== "") assertHostDiagnosticsWithoutNode(tsgo, installDir, scratch);
}

/**
 * A native TypeScript host checks the fixture's error project through the
 * installed package with and without `node` on PATH: the diagnostics match,
 * so the host's mapper started natively.
 */
function assertHostDiagnosticsWithoutNode(tsgo: string, installDir: string, scratch: string) {
  const projectDir = path.join(installDir, "content mapper host project");
  copyDir(path.join(repoRoot(), FIXTURE_PROJECT), projectDir);
  const args = ["--runExternalCode", "--pretty", "false", "--noEmit", "-p", "tsconfig.error.json"];
  const withNode = spawnSync(tsgo, args, {
    cwd: projectDir,
    encoding: "utf8",
    maxBuffer: Infinity,
  });
  if (withNode.error) throw new Error(`cannot start ${tsgo}: ${withNode.error.message}`);
  if (withNode.status === 0 || !withNode.stdout.includes("TS2322"))
    throw new Error(`the error project did not report its diagnostics:\n${withNode.stdout}`);
  assertNodeFreeHostRun(
    tsgo,
    args,
    projectDir,
    { status: withNode.status ?? 1, stdout: withNode.stdout },
    scratch,
  );
  console.log("content mapper: the native host reports identical diagnostics without node");
}

/**
 * Reruns one host command with no `node` on PATH and requires the same
 * status and output: the host's mapper process started natively.
 */
export function assertNodeFreeHostRun(
  command: string,
  args: readonly string[],
  cwd: string,
  expected: { readonly status: number; readonly stdout: string },
  scratch: string,
): void {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: nodeFreeEnvironment(scratch),
    maxBuffer: Infinity,
  });
  if (result.error) throw new Error(`cannot start ${command}: ${result.error.message}`);
  if (result.status !== expected.status || result.stdout !== expected.stdout)
    throw new Error(
      `${command} ${args.join(" ")} changed without node on PATH (exit ${result.status}, expected ${expected.status})\n${result.stdout}\n${result.stderr}`,
    );
}
