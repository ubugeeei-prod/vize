// The `vize` package's content-mapper entry (`bin/vize-content-mapper`, and
// its Windows twin built from cli/npm/vize/launcher/vize_content_mapper.rs) runs
// the native executable from the installed platform package when every
// package resolves to the same release, and the Node launcher otherwise.
// Both entries resolve the same layouts here, against stand-in executables
// that report how they were started.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shim = path.join(root, "cli/npm/vize/bin/vize-content-mapper");
const launcherSource = path.join(root, "cli/npm/vize/launcher/vize_content_mapper.rs");
const VERSION = "1.2.3";
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "vize-mapper-launch-"));
after(() => fs.rmSync(scratch, { force: true, recursive: true }));

function isMusl(): boolean {
  try {
    return fs.readFileSync("/usr/bin/ldd", "utf8").includes("musl");
  } catch {
    return false;
  }
}

/** The platform package Node's loader would pick on this host. */
function hostPlatform(): string | null {
  const arch = process.arch === "arm64" || process.arch === "x64" ? process.arch : null;
  if (arch === null) return null;
  if (process.platform === "darwin") return `darwin-${arch}`;
  if (process.platform === "linux") return `linux-${arch}-${isMusl() ? "musl" : "gnu"}`;
  return null;
}
const platform = hostPlatform();
const skip = platform === null ? "no POSIX shim on this host" : false;

/** The launcher built for this host, or null without a Rust compiler. */
const launcher = ((): string | null => {
  if (skip) return null;
  const output = path.join(scratch, "launcher");
  const built = spawnSync(
    "rustc",
    ["--edition", "2024", "-C", "opt-level=1", "-o", output, launcherSource],
    { encoding: "utf8" },
  );
  return built.status === 0 ? output : null;
})();

// Stand-ins: each prints how it was started, its working directory and stdin.
// Absolute /bin/cat: some cases run without PATH.
const reporter = (via: string) => `#!/bin/sh\nprintf '%s|' ${via} "$@"\npwd -P\n/bin/cat\n`;

function writeExecutable(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  fs.chmodSync(file, 0o755);
}

function writePackage(dir: string, name: string, version = VERSION): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    `${JSON.stringify({ name, version, description: "stand-in" }, null, 2)}\n`,
  );
}

function link(target: string, at: string): void {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(path.relative(path.dirname(at), target), at, "dir");
}

interface Layout {
  /** The `vize` package directory as the host sees it. */
  readonly cli: string;
  /** The real platform package directory. */
  readonly platformPackage: string;
  readonly native: string;
}

let layouts = 0;
function writeCli(dir: string): void {
  writePackage(dir, "vize");
  writeExecutable(path.join(dir, "bin/vize"), reporter("node"));
  fs.copyFileSync(shim, path.join(dir, "bin/vize-content-mapper"));
  fs.chmodSync(path.join(dir, "bin/vize-content-mapper"), 0o755);
  if (launcher) fs.copyFileSync(launcher, path.join(dir, "bin/launcher"));
}

function writePlatform(dir: string, version = VERSION): void {
  writePackage(dir, `@vizejs/native-${platform}`, version);
  writeExecutable(path.join(dir, "vize"), reporter("native"));
}

/** npm and Yarn's hoisted node_modules. */
function hoisted(): Layout {
  const modules = path.join(scratch, `hoisted-${layouts++}`, "node_modules");
  const cli = path.join(modules, "vize");
  const native = path.join(modules, "@vizejs/native");
  const platformPackage = path.join(modules, `@vizejs/native-${platform}`);
  writeCli(cli);
  writePackage(native, "@vizejs/native");
  writePlatform(platformPackage);
  return { cli, native, platformPackage };
}

/** Dependencies nested under their dependents. */
function nested(): Layout {
  const cli = path.join(scratch, `nested-${layouts++}`, "node_modules/vize");
  const native = path.join(cli, "node_modules/@vizejs/native");
  const platformPackage = path.join(native, `node_modules/@vizejs/native-${platform}`);
  writeCli(cli);
  writePackage(native, "@vizejs/native");
  writePlatform(platformPackage);
  return { cli, native, platformPackage };
}

/** pnpm's virtual store: every package is a symlink beside its dependencies. */
function pnpm(): Layout {
  const project = path.join(scratch, `pnpm-${layouts++}`);
  const store = path.join(project, "node_modules/.pnpm");
  const realCli = path.join(store, `vize@${VERSION}/node_modules/vize`);
  const native = path.join(store, `@vizejs+native@${VERSION}/node_modules/@vizejs/native`);
  const platformPackage = path.join(
    store,
    `@vizejs+native-${platform}@${VERSION}/node_modules/@vizejs/native-${platform}`,
  );
  writeCli(realCli);
  writePackage(native, "@vizejs/native");
  writePlatform(platformPackage);
  link(native, path.join(store, `vize@${VERSION}/node_modules/@vizejs/native`));
  link(
    platformPackage,
    path.join(store, `@vizejs+native@${VERSION}/node_modules/@vizejs/native-${platform}`),
  );
  const cli = path.join(project, "node_modules/vize");
  link(realCli, cli);
  return { cli, native, platformPackage };
}

// `shim` runs through its own `#!/bin/sh`; the named shells run it explicitly,
// since bash (macOS /bin/sh) and dash (Debian /bin/sh) find the machine
// differently. `launcher` is the Windows entry built for this host.
type Entry = "shim" | "bash" | "dash" | "launcher";
const entries: Entry[] = ["shim", "bash", "dash", "launcher"];
const shells = Object.fromEntries(
  (["bash", "dash"] as const).map((shell) => [
    shell,
    ["/bin", "/usr/bin"].map((dir) => path.join(dir, shell)).find((file) => fs.existsSync(file)),
  ]),
) as Record<"bash" | "dash", string | undefined>;

function unavailable(entry: Entry): string | false {
  if (entry === "launcher" && !launcher) return "rustc unavailable";
  if ((entry === "bash" || entry === "dash") && !shells[entry]) return `${entry} unavailable`;
  return false;
}

const fakeNode = path.join(scratch, "fake-node", "node");

/**
 * Starts an entry as a host does: `./bin/<entry>` from the package directory,
 * with that cwd. `env` is merged over this process's environment with the
 * stand-in `node` first on PATH; `exactEnv` is passed as the whole
 * environment instead.
 */
function spawnEntry(
  layout: Layout,
  entry: Entry,
  env: NodeJS.ProcessEnv = {},
  exactEnv?: NodeJS.ProcessEnv,
) {
  const program = entry === "launcher" ? "./bin/launcher" : "./bin/vize-content-mapper";
  const shell = entry === "bash" || entry === "dash" ? shells[entry] : undefined;
  writeExecutable(fakeNode, '#!/bin/sh\nexec "$@"\n');
  let environment = exactEnv;
  if (environment === undefined) {
    environment = { ...process.env, ...env };
    delete environment.NAPI_RS_NATIVE_LIBRARY_PATH;
    Object.assign(environment, env);
    environment.PATH = `${path.dirname(fakeNode)}${path.delimiter}${process.env.PATH ?? ""}`;
  }
  const [command, args] = shell
    ? [shell, [program, "extra"]]
    : [path.join(layout.cli, program), ["extra"]];
  return spawnSync(command, args, {
    cwd: layout.cli,
    encoding: "utf8",
    env: environment,
    input: "frames",
  });
}

function start(
  layout: Layout,
  entry: Entry,
  env: NodeJS.ProcessEnv = {},
  exactEnv?: NodeJS.ProcessEnv,
) {
  const result = spawnEntry(layout, entry, env, exactEnv);
  assert.equal(result.status, 0, result.stderr);
  const [line, stdin] = result.stdout.split("\n");
  const [via, ...rest] = line!.split("|");
  return { via, args: rest.slice(0, -1), cwd: rest.at(-1), stdin };
}

function assertNative(
  layout: Layout,
  entry: Entry,
  env?: NodeJS.ProcessEnv,
  exactEnv?: NodeJS.ProcessEnv,
): void {
  const run = start(layout, entry, env, exactEnv);
  assert.equal(run.via, "native", `${entry} fell back to node`);
  assert.deepEqual(run.args, ["content-mapper", "--reply-when-ready", "extra"]);
  assert.equal(run.cwd, fs.realpathSync(layout.cli), "the host's working directory is kept");
  assert.equal(run.stdin, "frames", "stdin reaches the native server unread");
}

function assertNode(
  layout: Layout,
  entry: Entry,
  env?: NodeJS.ProcessEnv,
  exactEnv?: NodeJS.ProcessEnv,
): void {
  const run = start(layout, entry, env, exactEnv);
  assert.equal(run.via, "node", `${entry} started the native executable`);
  assert.deepEqual(run.args, ["content-mapper", "extra"]);
  assert.equal(run.cwd, fs.realpathSync(layout.cli));
  assert.equal(run.stdin, "frames");
}

for (const entry of entries) {
  const options = { skip: skip || unavailable(entry) };

  test(
    `${entry}: npm hoisted, nested and pnpm layouts start the native executable`,
    options,
    () => {
      for (const layout of [hoisted(), nested(), pnpm()]) assertNative(layout, entry);
    },
  );

  test(
    `${entry}: the dedicated mapper keeps every layout, frame and working directory`,
    options,
    () => {
      for (const layout of [hoisted(), nested(), pnpm()]) {
        writeExecutable(
          path.join(layout.platformPackage, "vize-content-mapper"),
          reporter("dedicated"),
        );
        for (const exactEnv of [undefined, {}]) {
          const result = start(layout, entry, undefined, exactEnv);
          assert.deepEqual(result, {
            via: "dedicated",
            args: ["--reply-when-ready", "extra"],
            cwd: fs.realpathSync(layout.cli),
            stdin: "frames",
          });
        }
        fs.rmSync(path.join(layout.platformPackage, "vize"));
        assert.equal(start(layout, entry).via, "dedicated");
      }
    },
  );

  test(`${entry}: the dedicated mapper preserves version and executable admission`, options, () => {
    const stale = hoisted();
    writeExecutable(path.join(stale.platformPackage, "vize-content-mapper"), reporter("dedicated"));
    writePackage(stale.platformPackage, `@vizejs/native-${platform}`, "1.2.2");
    assertNode(stale, entry);
    const denied = hoisted();
    writeExecutable(
      path.join(denied.platformPackage, "vize-content-mapper"),
      reporter("dedicated"),
    );
    fs.chmodSync(path.join(denied.platformPackage, "vize-content-mapper"), 0o644);
    assertNative(denied, entry);
  });

  test(`${entry}: a missing platform package falls back to the Node launcher`, options, () => {
    for (const layout of [hoisted(), pnpm()]) {
      fs.rmSync(layout.platformPackage, { recursive: true });
      assertNode(layout, entry);
    }
  });

  test(`${entry}: a missing @vizejs/native falls back to the Node launcher`, options, () => {
    const layout = hoisted();
    fs.rmSync(layout.native, { recursive: true });
    assertNode(layout, entry);
  });

  test(`${entry}: any version mismatch falls back to the Node launcher`, options, () => {
    const stalePlatform = hoisted();
    writePlatform(stalePlatform.platformPackage, "1.2.2");
    assertNode(stalePlatform, entry);
    const staleNative = nested();
    writePackage(staleNative.native, "@vizejs/native", "1.2.4");
    assertNode(staleNative, entry);
    const staleCli = pnpm();
    writePackage(fs.realpathSync(staleCli.cli), "vize", "1.2.3-rc.0");
    assertNode(staleCli, entry);
  });

  test(`${entry}: a platform package without an executable falls back`, options, () => {
    const missing = hoisted();
    fs.rmSync(path.join(missing.platformPackage, "vize"));
    assertNode(missing, entry);
    const notExecutable = nested();
    fs.chmodSync(path.join(notExecutable.platformPackage, "vize"), 0o644);
    assertNode(notExecutable, entry);
  });

  test(`${entry}: bindings the Node loader prefers keep the Node launcher`, options, () => {
    const local = hoisted();
    fs.writeFileSync(path.join(local.native, `vize-vitrine.${platform}.node`), "");
    assertNode(local, entry);
    assertNode(hoisted(), entry, { NAPI_RS_NATIVE_LIBRARY_PATH: "/custom/binding.node" });
    assertNative(hoisted(), entry, { NAPI_RS_NATIVE_LIBRARY_PATH: "" });
  });

  // Node's process.execve without `env` starts the host, and so the mapper,
  // with an empty environment on some Node releases: no PATH, no HOME.
  test(`${entry}: an empty environment still starts the native executable`, options, () => {
    for (const layout of [hoisted(), pnpm()]) assertNative(layout, entry, undefined, {});
  });

  test(`${entry}: without a native executable, an empty environment needs NODE`, options, () => {
    const layout = hoisted();
    fs.rmSync(layout.platformPackage, { recursive: true });
    const noNode = path.join(scratch, "no-node");
    fs.mkdirSync(noNode, { recursive: true });
    const refused = spawnEntry(layout, entry, undefined, { PATH: noNode });
    assert.equal(refused.status, 127, refused.stdout);
    assert.match(
      refused.stderr,
      /no node or bun was found to run the Node launcher \(set NODE or PATH\)/,
    );
    if (entry !== "launcher")
      assert.match(refused.stderr, new RegExp(`@vizejs/native-${platform} is not installed`));
    assertNode(layout, entry, undefined, { NODE: fakeNode });
  });

  test(`${entry}: without node, bun on PATH runs the Node launcher`, options, () => {
    const layout = hoisted();
    fs.rmSync(layout.platformPackage, { recursive: true });
    const bunOnly = path.join(scratch, "bun-only");
    writeExecutable(path.join(bunOnly, "bun"), '#!/bin/sh\nexec "$@"\n');
    assertNode(layout, entry, undefined, { PATH: bunOnly });
  });

  test(`${entry}: another platform's package is never started`, options, () => {
    const layout = hoisted();
    const other = platform!.startsWith("darwin-arm64") ? "darwin-x64" : "darwin-arm64";
    fs.renameSync(
      layout.platformPackage,
      path.join(path.dirname(layout.platformPackage), `native-${other}`),
    );
    assertNode(layout, entry);
  });
}

test("the shim reads versions from minified and pretty manifests alike", { skip }, () => {
  const layout = hoisted();
  fs.writeFileSync(
    path.join(layout.platformPackage, "package.json"),
    JSON.stringify({ name: `@vizejs/native-${platform}`, version: VERSION }),
  );
  assertNative(layout, "shim");
});

test("the shim stays POSIX sh and is executable in the repository", { skip }, () => {
  assert.ok(fs.statSync(shim).mode & 0o111, "bin/vize-content-mapper must be executable");
  const text = fs.readFileSync(shim, "utf8");
  assert.ok(text.startsWith("#!/bin/sh\n"));
  for (const shell of ["sh", "dash", "bash"]) {
    const checked = spawnSync(shell, ["-n", shim], { encoding: "utf8" });
    if (checked.error) continue;
    assert.equal(checked.status, 0, `${shell}: ${checked.stderr}`);
  }
});
