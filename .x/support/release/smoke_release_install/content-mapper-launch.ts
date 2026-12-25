// The installed `vize` package starts its content mapper through
// `bin/vize-content-mapper` (`.exe` on Windows), which runs the native
// executable from the installed platform package. These checks prove a
// packed install takes that path, with no `node` reachable, and that it
// answers a whole host session byte for byte as the Node launcher does.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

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
 * An environment that reaches no `node`. On Unix it is empty, as a host
 * that starts the mapper through Node's `process.execve` without `env`
 * leaves it: no PATH, no HOME. Windows keeps System32 and `SystemRoot`.
 */
export function nodeFreeEnvironment(): NodeJS.ProcessEnv {
  if (process.platform !== "win32") return {};
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  return { SystemRoot: systemRoot, PATH: path.join(systemRoot, "System32") };
}

type PackedFile = { mode: number; contents: Buffer };

function tarballFiles(tarball: string): Map<string, PackedFile> {
  const tar = gunzipSync(fs.readFileSync(tarball));
  const files = new Map<string, PackedFile>();
  const field = (offset: number, length: number) =>
    tar
      .subarray(offset, offset + length)
      .toString("latin1")
      .replace(/\0.*$/su, "")
      .trim();
  for (let offset = 0; offset + 512 <= tar.length;) {
    const name = field(offset, 100);
    if (name === "") break;
    const prefix = field(offset + 345, 155);
    const size = Number.parseInt(field(offset + 124, 12) || "0", 8);
    if (!Number.isSafeInteger(size) || size < 0 || offset + 512 + size > tar.length)
      throw new Error(`${tarball} has a truncated or invalid tar entry`);
    const type = field(offset + 156, 1);
    if (type === "" || type === "0")
      files.set(prefix ? `${prefix}/${name}` : name, {
        mode: Number.parseInt(field(offset + 100, 8), 8),
        contents: tar.subarray(offset + 512, offset + 512 + size),
      });
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** Each regular file's mode in a packed `.tgz`, by its archive path. */
export function tarballModes(tarball: string): Map<string, number> {
  return new Map([...tarballFiles(tarball)].map(([name, file]) => [name, file.mode]));
}

/** Header classification only; the installed runtime checks execute the real entry. */
function windowsExecutable(contents: Buffer | undefined): boolean {
  if (!contents || contents.length < 0x40 || contents.toString("latin1", 0, 2) !== "MZ")
    return false;
  const pe = contents.readUInt32LE(0x3c);
  if (pe < 0x40 || pe + 24 > contents.length) return false;
  if (contents.toString("latin1", pe, pe + 4) !== "PE\0\0") return false;
  const machine = contents.readUInt16LE(pe + 4);
  const sections = contents.readUInt16LE(pe + 6);
  const optionalBytes = contents.readUInt16LE(pe + 20);
  const flags = contents.readUInt16LE(pe + 22);
  return (
    (machine === 0x8664 || machine === 0xaa64) &&
    sections > 0 &&
    optionalBytes >= 0x70 &&
    pe + 24 + optionalBytes + sections * 40 <= contents.length &&
    (flags & 0x2002) === 2 &&
    contents.readUInt16LE(pe + 24) === 0x20b
  );
}

/**
 * Unix hosts execute the shell entry directly and need its executable bits.
 * Windows hosts execute the native `.exe` beside it; Unix mode bits do not
 * describe whether that entry can run.
 */
export function assertPackedMapperExecutable(
  tarball: string,
  platform: NodeJS.Platform = process.platform,
): void {
  const files = tarballFiles(tarball);
  const mode = files.get("package/bin/vize-content-mapper")?.mode;
  if (mode === undefined) throw new Error(`${tarball} has no package/bin/vize-content-mapper`);
  if (platform === "win32") {
    if (!windowsExecutable(files.get("package/bin/vize-content-mapper.exe")?.contents))
      throw new Error(`${tarball} has no valid Windows content-mapper executable entry`);
    return;
  }
  if ((mode & 0o111) !== 0o111)
    throw new Error(
      `${tarball} packs bin/vize-content-mapper as ${mode.toString(8)}; hosts cannot execute it`,
    );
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
 * start it, in an environment with no `node` (empty on Unix), and through
 * `node bin/vize content-mapper`. Every request must get one reply, identical in both.
 */
export function assertNativeContentMapperLaunch(installDir: string, scratch: string): void {
  const packageRoot = path.join(installDir, "node_modules", "vize");
  const projectDir = path.join(scratch, "content mapper launch project");
  copyDir(path.join(repoRoot(), FIXTURE_PROJECT), projectDir);
  const input = contentMapperSession(projectDir);
  const requests = replyFrames(input).size;
  const program = installedMapperProgram(packageRoot);
  const started = performance.now();
  const native = replyFrames(serve(program, [], packageRoot, input, nodeFreeEnvironment()));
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
  if (tsgo !== "") assertHostDiagnosticsWithoutNode(tsgo, installDir);
}

/**
 * A native TypeScript host checks the fixture's error project through the
 * installed package with and without `node` reachable: the diagnostics match,
 * so the host's mapper started natively.
 */
function assertHostDiagnosticsWithoutNode(tsgo: string, installDir: string) {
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
  assertNodeFreeHostRun(tsgo, args, projectDir, {
    status: withNode.status ?? 1,
    stdout: withNode.stdout,
  });
  console.log("content mapper: the native host reports identical diagnostics without node");
}

/**
 * Reruns one host command where no `node` is reachable and requires the same
 * status and output: the host's mapper process started natively.
 */
export function assertNodeFreeHostRun(
  command: string,
  args: readonly string[],
  cwd: string,
  expected: { readonly status: number; readonly stdout: string },
): void {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: nodeFreeEnvironment(),
    maxBuffer: Infinity,
  });
  if (result.error) throw new Error(`cannot start ${command}: ${result.error.message}`);
  if (result.status !== expected.status || result.stdout !== expected.stdout)
    throw new Error(
      `${command} ${args.join(" ")} changed without node (exit ${result.status}, expected ${expected.status})\n${result.stdout}\n${result.stderr}`,
    );
}
