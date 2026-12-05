/** Private debugger provisioning: download and extract packages without installing them. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function debuggerRoot() {
  const temporary = process.env.RUNNER_TEMP;
  assert(temporary && path.isAbsolute(temporary));
  return path.join(temporary, "source-coverage-debugger");
}

export function coverageDebugger(root = debuggerRoot()) {
  const image = path.join(root, "image");
  const bundledLoader = path.join(image, "usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2");
  return {
    program: fs.existsSync(bundledLoader) ? bundledLoader : "/lib64/ld-linux-x86-64.so.2",
    args: [
      "--library-path",
      path.join(image, "usr/lib/x86_64-linux-gnu"),
      path.join(image, "usr/bin/gdb"),
      "--data-directory",
      path.join(image, "usr/share/gdb"),
    ],
    receipt: path.join(root, "provider.json"),
  };
}

if (import.meta.main) {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const root = debuggerRoot();
  assert(!fs.existsSync(root), "one fresh debugger directory per runner");
  for (const directory of [
    "state/lists/partial",
    "cache/archives/partial",
    "log",
    "empty",
    "image",
  ])
    fs.mkdirSync(path.join(root, directory), { recursive: true });
  const sha = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const statusBefore = sha("/var/lib/dpkg/status");
  const configuration = path.join(root, "apt.conf");
  fs.writeFileSync(path.join(root, "empty.conf"), "");
  // Read the runner's existing package sources and keys. State, caches and logs
  // are private; no global config hooks or maintainer scripts are executed.
  fs.writeFileSync(
    configuration,
    [
      `Dir::State ${JSON.stringify(path.join(root, "state"))};`,
      'Dir::State::status "/var/lib/dpkg/status";',
      `Dir::Cache ${JSON.stringify(path.join(root, "cache"))};`,
      `Dir::Log ${JSON.stringify(path.join(root, "log"))};`,
      `Dir::Etc::parts ${JSON.stringify(path.join(root, "empty"))};`,
      `Dir::Etc::main ${JSON.stringify(path.join(root, "empty.conf"))};`,
      'Dir::Etc::sourcelist "/etc/apt/sources.list";',
      'Dir::Etc::sourceparts "/etc/apt/sources.list.d";',
      'Dir::Etc::trusted "/etc/apt/trusted.gpg";',
      'Dir::Etc::trustedparts "/etc/apt/trusted.gpg.d";',
      'APT::Architecture "amd64";',
      'Debug::NoLocking "true";',
      'APT::Get::AllowUnauthenticated "false";',
      'Acquire::AllowInsecureRepositories "false";',
      'Acquire::AllowDowngradeToInsecureRepositories "false";',
      "",
    ].join("\n"),
  );
  const command = (program: string, args: string[], env = process.env) => {
    const result = spawnSync(program, args, {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 300_000,
      env,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout + result.stderr;
  };
  const aptEnvironment = { ...process.env, APT_CONFIG: configuration };
  fs.writeFileSync(
    path.join(root, "apt-update.txt"),
    command("/usr/bin/apt-get", ["update"], aptEnvironment),
  );
  fs.writeFileSync(
    path.join(root, "apt-download.txt"),
    command(
      "/usr/bin/apt-get",
      ["--yes", "--download-only", "--no-install-recommends", "install", "gdb"],
      aptEnvironment,
    ),
  );
  assert.equal(sha("/var/lib/dpkg/status"), statusBefore, "no system package was installed");
  const archives = path.join(root, "cache/archives");
  const packages = fs
    .readdirSync(archives)
    .filter((file) => file.endsWith(".deb"))
    .sort();
  assert(packages.some((file) => file.startsWith("gdb_")));
  const packageReceipts = packages.map((name) => {
    const file = path.join(archives, name);
    command("/usr/bin/dpkg-deb", ["--extract", file, path.join(root, "image")]);
    return { name, bytes: fs.statSync(file).size, sha256: sha(file) };
  });
  const debuggerCommand = coverageDebugger(root);
  const version = command(debuggerCommand.program, [...debuggerCommand.args, "--version"]);
  const smoke = command(debuggerCommand.program, [
    ...debuggerCommand.args,
    "--batch",
    "--nx",
    "--nh",
    "--return-child-result",
    "-ex",
    "set disable-randomization off",
    "-ex",
    "set auto-load off",
    "-ex",
    "run",
    "--args",
    "/usr/bin/true",
  ]);
  assert.match(
    smoke,
    /exited normally/u,
    "debugger can trace its own child without permission changes",
  );
  const provider = {
    schema: "vize.private-coverage-debugger.v1",
    method: "APT authenticated download-only, dpkg-deb extraction; no installation",
    packages: packageReceipts,
    systemPackageStatusUnchanged: sha("/var/lib/dpkg/status") === statusBefore,
    systemPackageStatusSha256: statusBefore,
    debugger: { path: debuggerCommand.args[2], sha256: sha(debuggerCommand.args[2]!), version },
    loader: { path: debuggerCommand.program, sha256: sha(debuggerCommand.program) },
    smoke,
    environment: "no debugger library path is exported into the environment",
  };
  fs.writeFileSync(debuggerCommand.receipt, JSON.stringify(provider, null, 2) + "\n");
  console.log(
    JSON.stringify({
      packages: packages.length,
      version: version.split("\n")[0],
      systemPackageStatusUnchanged: provider.systemPackageStatusUnchanged,
    }),
  );
}
