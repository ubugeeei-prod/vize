// The `vize` package ships `bin/vize-content-mapper` as an executable `bin`
// entry, and the shim maps every machine name its shells report onto the
// platform package Node's loader would pick.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  assertPackedMapperExecutable,
  tarballModes,
} from "../../.x/support/release/smoke_release_install/content-mapper-launch.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cli = path.join(root, "cli/npm/vize");
const shim = path.join(cli, "bin/vize-content-mapper");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "vize-shim-packaging-"));
after(() => fs.rmSync(scratch, { force: true, recursive: true }));

const npm = spawnSync("npm", ["--version"], { encoding: "utf8" });
const posix = process.platform !== "win32";

test("the vize manifest declares the content-mapper shim as a bin", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(cli, "package.json"), "utf8")) as {
    bin: Record<string, string>;
    typescript: { contentMapper: { exec: string[] } };
  };
  assert.equal(manifest.bin["vize-content-mapper"], "bin/vize-content-mapper");
  assert.deepEqual(manifest.typescript.contentMapper.exec, ["./bin/vize-content-mapper"]);
});

test(
  "npm packs the content-mapper shim executable",
  { skip: npm.status === 0 ? false : "npm unavailable" },
  () => {
    const packs = path.join(scratch, "packs");
    fs.mkdirSync(packs);
    const packed = spawnSync(
      "npm",
      ["pack", "--ignore-scripts", "--json", "--pack-destination", packs],
      { cwd: cli, encoding: "utf8", shell: process.platform === "win32" },
    );
    assert.equal(packed.status, 0, packed.stderr);
    const [archive] = JSON.parse(packed.stdout) as { filename: string }[];
    const tarball = path.join(packs, archive!.filename);
    assertPackedMapperExecutable(tarball);
    assert.equal((tarballModes(tarball).get("package/bin/vize") ?? 0) & 0o111, 0o111);
  },
);

test("a tarball that packs the shim without executable bits is refused", () => {
  const dir = path.join(scratch, "refused");
  const pkg = path.join(dir, "package");
  fs.mkdirSync(path.join(pkg, "bin"), { recursive: true });
  fs.writeFileSync(path.join(pkg, "bin/vize-content-mapper"), "#!/bin/sh\n", { mode: 0o644 });
  fs.chmodSync(path.join(pkg, "bin/vize-content-mapper"), 0o644);
  const tarball = path.join(dir, "refused.tgz");
  const tar = spawnSync("tar", ["-czf", tarball, "-C", dir, "package"], { encoding: "utf8" });
  if (tar.status !== 0) return;
  assert.equal(tarballModes(tarball).get("package/bin/vize-content-mapper"), 0o644);
  assert.throws(() => assertPackedMapperExecutable(tarball), /hosts cannot execute it/);
});

// Every machine name the shim can see: uname's and each bash's own.
const names: [string, string | null][] = [
  ["Darwin arm64", "darwin-arm64"],
  ["Darwin aarch64", "darwin-arm64"],
  ["Darwin x86_64", "darwin-x64"],
  ["Linux x86_64", "linux-x64"],
  ["Linux aarch64", "linux-arm64"],
  ["Linux arm64", "linux-arm64"],
  ["darwin25.6.0 aarch64", "darwin-arm64"],
  ["darwin25 arm64", "darwin-arm64"],
  ["darwin25.6.0 x86_64", "darwin-x64"],
  ["linux-gnu x86_64", "linux-x64"],
  ["linux-gnu aarch64", "linux-arm64"],
  ["linux-musl x86_64", "linux-x64"],
  ["linux-musl aarch64", "linux-arm64"],
  ["FreeBSD amd64", null],
  ["Linux riscv64", null],
  [" ", null],
];

function shellPath(name: string): string | undefined {
  return ["/bin", "/usr/bin"].map((dir) => path.join(dir, name)).find((f) => fs.existsSync(f));
}

for (const shell of ["sh", "bash", "dash"]) {
  const program = shellPath(shell);
  test(
    `${shell}: platform_of maps every uname and bash machine name`,
    { skip: posix && program ? false : `${shell} unavailable` },
    () => {
      const text = fs.readFileSync(shim, "utf8");
      const start = text.indexOf("# platform_of:begin\n");
      const end = text.indexOf("# platform_of:end\n");
      assert.ok(start >= 0 && end > start, "platform_of markers");
      const script = `${text.slice(start, end)}
for name in "$@"; do
  platform=
  if platform_of "$name"; then printf '%s=%s\\n' "$name" "$platform"; else printf '%s=\\n' "$name"; fi
done
`;
      const result = spawnSync(program!, ["-c", script, "sh", ...names.map(([name]) => name)], {
        encoding: "utf8",
        env: {},
      });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(
        result.stdout.trimEnd().split("\n"),
        names.map(([name, platform]) => `${name}=${platform ?? ""}`),
      );
    },
  );
}

function hostLibc(): "gnu" | "musl" {
  try {
    return fs.readFileSync("/usr/bin/ldd", "utf8").includes("musl") ? "musl" : "gnu";
  } catch {
    return "gnu";
  }
}

// A layout holding every platform package, each executable naming itself.
function everyPlatform(): string {
  const modules = path.join(
    scratch,
    `every-${Math.random().toString(16).slice(2)}`,
    "node_modules",
  );
  const write = (dir: string, name: string) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      `{\n  "name": "${name}",\n  "version": "9.9.9"\n}\n`,
    );
  };
  const cliDir = path.join(modules, "vize");
  write(cliDir, "vize");
  fs.mkdirSync(path.join(cliDir, "bin"), { recursive: true });
  fs.copyFileSync(shim, path.join(cliDir, "bin/vize-content-mapper"));
  fs.chmodSync(path.join(cliDir, "bin/vize-content-mapper"), 0o755);
  write(path.join(modules, "@vizejs/native"), "@vizejs/native");
  for (const platform of [
    "darwin-arm64",
    "darwin-x64",
    "linux-x64-gnu",
    "linux-x64-musl",
    "linux-arm64-gnu",
    "linux-arm64-musl",
  ]) {
    const dir = path.join(modules, `@vizejs/native-${platform}`);
    write(dir, `@vizejs/native-${platform}`);
    fs.writeFileSync(path.join(dir, "vize"), `#!/bin/sh\nprintf '%s' ${platform}\n`, {
      mode: 0o755,
    });
    fs.chmodSync(path.join(dir, "vize"), 0o755);
  }
  return cliDir;
}

const bash = shellPath("bash");
test(
  "bash machine names start the matching platform package",
  { skip: posix && bash ? false : "bash unavailable" },
  () => {
    const cliDir = everyPlatform();
    const libc = hostLibc();
    for (const [ostype, hosttype, platform] of [
      ["darwin25.6.0", "aarch64", "darwin-arm64"],
      ["darwin25.6.0", "arm64", "darwin-arm64"],
      ["darwin25.6.0", "x86_64", "darwin-x64"],
      ["linux-gnu", "x86_64", `linux-x64-${libc}`],
      ["linux-gnu", "aarch64", `linux-arm64-${libc}`],
      ["linux-musl", "x86_64", `linux-x64-${libc}`],
    ]) {
      const result = spawnSync(bash!, ["./bin/vize-content-mapper"], {
        cwd: cliDir,
        encoding: "utf8",
        env: { OSTYPE: ostype, HOSTTYPE: hosttype },
        input: "",
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, platform, `${ostype} ${hosttype}`);
    }
  },
);
