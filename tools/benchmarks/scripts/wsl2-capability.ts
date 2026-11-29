/** Capability proof only. It grants no typecheck, mapper, editor or performance acceptance. */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DISTRO,
  NODE_VERSION,
  type ProcStat,
  decodeCommandBytes,
  parseMount,
  parseProcStat,
  parseSmaps,
  requireCustody,
  requireDistro2,
  requireKernel,
  requireMounts,
  requireOwnedGroup,
  requireProcessIdentity,
  requireRoundTrip,
} from "./wsl2-capability-contract.ts";

const sourceFiles = [
  "tools/benchmarks/scripts/wsl2-capability.ts",
  "tools/benchmarks/scripts/wsl2-capability-contract.ts",
  "tools/ci/workflows/04-typecheck-wsl2/workflow.pkl",
  ".github/workflows/04-typecheck-wsl2.yml",
  "tools/ci/workflows/04-typecheck-wsl2/scripts/initialize-capability.ps1",
  "tools/ci/workflows/04-typecheck-wsl2/scripts/initialize-capability.ps1.pkl",
  "tools/ci/workflows/04-typecheck-wsl2/scripts/probe-capability.ps1",
  "tools/ci/workflows/04-typecheck-wsl2/scripts/probe-capability.ps1.pkl",
  "tools/ci/workflows/04-typecheck-wsl2/jobs/capability.pkl",
  "tools/ci/workflows/04-typecheck-wsl2/scripts/install-node-24-in-wsl2.sh",
  "tools/ci/workflows/04-typecheck-wsl2/scripts/install-node-24-in-wsl2.sh.pkl",
  "tools/benchmarks/typecheck-hosts/package.json",
  "tools/benchmarks/typecheck-hosts/package-lock.json",
];
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const sha = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sources = () =>
  Object.fromEntries(sourceFiles.map((file) => [file, sha(readFileSync(join(root, file)))]));
const command = (bin: string, args: string[]) =>
  execFileSync(bin, args, { encoding: "utf8", timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }).trim();
const save = (out: string, name: string, value: unknown) =>
  writeFileSync(join(out, name), `${JSON.stringify(value, null, 2)}\n`);
function rawWslCommand(out: string, name: string, args: string[]) {
  const result = spawnSync("wsl.exe", args, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
  const record = {
    args,
    status: result.status,
    signal: result.signal,
    error: result.error?.message,
    stdout: decodeCommandBytes(result.stdout ?? Buffer.alloc(0)),
    stderr: decodeCommandBytes(result.stderr ?? Buffer.alloc(0)),
  };
  save(out, `${name}.json`, record);
  assert.ifError(result.error);
  assert.equal(result.status, 0, `WSL command failed; inspect ${name}.json`);
  return record;
}
const provider = () => {
  const path = realpathSync(process.execPath);
  assert.equal(process.version, NODE_VERSION, "both probes require the pinned Node provider");
  return {
    path,
    sha256: sha(readFileSync(path)),
    version: process.version,
    versions: process.versions,
  };
};

function stopProbeGroup(leader: ProcStat | undefined, parent: ProcStat): void {
  if (!leader) return;
  try {
    const current = parseProcStat(readFileSync(`/proc/${leader.pid}/stat`, "utf8"));
    requireProcessIdentity(leader, current);
    requireOwnedGroup(current, parent);
    process.kill(-leader.pid, "SIGKILL");
  } catch (error) {
    if (!["ESRCH", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
}

async function descendantProbe() {
  const parentStat = readFileSync(`/proc/${process.pid}/stat`, "utf8");
  const parent = parseProcStat(parentStat);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "probe-parent"], {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let leaf: number | undefined;
  let leader: ProcStat | undefined;
  try {
    assert.ok(child.pid);
    leader = parseProcStat(readFileSync(`/proc/${child.pid}/stat`, "utf8"));
    requireOwnedGroup(leader, parent);
    leaf = await new Promise<number>((accept, reject) => {
      const timer = setTimeout(() => reject(new Error("descendant probe failed to start")), 10_000);
      let output = "";
      child.stdout.on("data", (data: Buffer) => {
        output += data.toString("utf8");
        if (!output.includes("\n")) return;
        clearTimeout(timer);
        accept(Number(output.trim()));
      });
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("descendant probe exited before sampling"));
      });
    });
    assert.ok(child.pid && Number.isSafeInteger(leaf) && leaf > 0);
    const children = new Set(
      readdirSync(`/proc/${child.pid}/task`).flatMap((tid) =>
        readFileSync(`/proc/${child.pid}/task/${tid}/children`, "utf8")
          .trim()
          .split(/\s+/u)
          .filter(Boolean)
          .map(Number),
      ),
    );
    assert.ok(children.has(leaf), "the probe must discover its real descendant through proc");
    const members = [child.pid, leaf].map((pid) => {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const before = parseProcStat(stat);
      const smaps = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
      const memory = parseSmaps(smaps);
      const statAfter = readFileSync(`/proc/${pid}/stat`, "utf8");
      const after = parseProcStat(statAfter);
      requireProcessIdentity(before, after);
      return { ...before, ...memory, stat, statAfter, smaps };
    });
    requireOwnedGroup(members[0]!, parent);
    requireProcessIdentity(leader, members[0]!);
    assert.equal(members[1]!.ppid, child.pid);
    assert.equal(members[1]!.processGroup, child.pid);
    assert.equal(members[1]!.session, child.pid);
    const ticksPerSecond = Number(command("getconf", ["CLK_TCK"]));
    const pageBytes = Number(command("getconf", ["PAGESIZE"]));
    assert.ok(Number.isSafeInteger(ticksPerSecond) && ticksPerSecond > 0);
    assert.ok(Number.isSafeInteger(pageBytes) && pageBytes > 0);
    return {
      ticksPerSecond,
      pageBytes,
      parent: { ...parent, stat: parentStat },
      members,
      scope: "two live owned descendants; capability only, no workload memory or CPU claim",
    };
  } finally {
    stopProbeGroup(leader, parent);
  }
}

async function linux(out: string, nonce: string, drive: string, argumentPath: string) {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const kernel = readFileSync("/proc/sys/kernel/osrelease", "utf8").trim();
  requireKernel(kernel, process.env.WSL_DISTRO_NAME ?? "");
  const node = provider();
  assert.equal(
    readFileSync(node.path).subarray(0, 4).toString("hex"),
    "7f454c46",
    "the provider must be a Linux ELF",
  );
  requireRoundTrip(nonce, readFileSync(join(out, "windows-nonce.txt"), "utf8"));
  requireRoundTrip(nonce, readFileSync(join(argumentPath, "nonce.txt"), "utf8"));
  const ext4Root = join(homedir(), "vize-wsl2-capability", nonce);
  const windowsRoot = join(out, "mounted-project");
  mkdirSync(ext4Root, { recursive: true });
  mkdirSync(windowsRoot, { recursive: true });
  for (const path of [ext4Root, windowsRoot]) {
    writeFileSync(join(path, "project-nonce.txt"), nonce);
    requireRoundTrip(nonce, readFileSync(join(path, "project-nonce.txt"), "utf8"));
  }
  const mount = (path: string) => {
    const canonical = realpathSync(path);
    const raw = command("findmnt", [
      "--json",
      "--target",
      canonical,
      "--output",
      "TARGET,SOURCE,FSTYPE,OPTIONS",
    ]);
    return { path: canonical, device: statSync(canonical).dev, ...parseMount(raw), raw };
  };
  const mounts = { ext4: mount(ext4Root), windows: mount(windowsRoot), provider: mount(node.path) };
  requireMounts(mounts.ext4, mounts.windows, drive);
  assert.equal(mounts.provider.fstype, "ext4", "the pinned Linux provider must execute from ext4");
  assert.notEqual(
    mounts.ext4.device,
    mounts.windows.device,
    "mounts must have different filesystem devices",
  );
  const linuxNonce = randomBytes(32).toString("hex");
  writeFileSync(join(windowsRoot, "linux-nonce.txt"), linuxNonce);
  const processTree = await descendantProbe();
  save(out, "linux.json", {
    kernel,
    distro: process.env.WSL_DISTRO_NAME,
    mounts,
    fileIdentityScope: {
      ext4: "Linux-local nonce write/read",
      windows: "Windows-to-WSL nonce read and WSL-to-Windows nonce write/read",
    },
    node,
    sources: sources(),
    processTree,
    linuxNonceSha256: sha(linuxNonce),
    windowsNonceSha256: sha(nonce),
    argumentFidelity: { path: realpathSync(argumentPath), nonceSha256: sha(nonce) },
    procVersion: readFileSync("/proc/version", "utf8"),
    mountInfo: readFileSync("/proc/self/mountinfo", "utf8"),
  });
}

function windows(out: string, captureOnly: boolean) {
  assert.equal(process.platform, "win32");
  const initial: unknown = JSON.parse(readFileSync(join(out, "status.json"), "utf8"));
  assert.ok(initial && typeof initial === "object" && "source" in initial);
  const source = command("git", ["-C", root, "rev-parse", "HEAD"]);
  assert.equal(source, process.env.GITHUB_SHA, "checkout must match the workflow source");
  assert.equal(initial.source, source, "bootstrap and running source must agree");
  const custody = sources();
  const volume = JSON.parse(readFileSync(join(out, "windows-volume.json"), "utf8")) as {
    FileSystem: string;
    DriveLetter: string;
  };
  assert.ok(
    ["NTFS", "ReFS"].includes(volume.FileSystem),
    "the backing Windows volume must be identified as NTFS or ReFS",
  );
  assert.equal(volume.DriveLetter.toLowerCase(), resolve(out).slice(0, 1).toLowerCase());
  const captured = {
    source,
    sources: custody,
    node: provider(),
    runner: {
      imageOS: process.env.ImageOS,
      imageVersion: process.env.ImageVersion,
      workflowRef: process.env.GITHUB_WORKFLOW_REF,
      workflowSha: process.env.GITHUB_WORKFLOW_SHA,
      run: process.env.GITHUB_RUN_ID,
      attempt: process.env.GITHUB_RUN_ATTEMPT,
    },
  };
  if (captureOnly) {
    save(out, "windows.json", captured);
    return;
  }
  const prior = JSON.parse(readFileSync(join(out, "windows.json"), "utf8")) as {
    sources: Record<string, string>;
  };
  requireCustody(custody, prior.sources);
  const wslVersion = rawWslCommand(out, "wsl-version", ["--version"]);
  const wslStatus = rawWslCommand(out, "wsl-status", ["--status"]);
  save(out, "windows.json", { ...captured, wslVersion, wslStatus });
  const list = rawWslCommand(out, "wsl-list", ["--list", "--verbose"]).stdout.text.trim();
  writeFileSync(join(out, "wsl-list.txt"), list);
  requireDistro2(list);
  const wsl = (name: string, args: string[]) =>
    rawWslCommand(out, name, [
      "--distribution",
      DISTRO,
      "--user",
      "root",
      "--exec",
      ...args,
    ]).stdout.text.trim();
  const translated = wsl("wslpath-output", ["wslpath", "-a", "-u", out]);
  const script = wsl("wslpath-script", ["wslpath", "-a", "-u", fileURLToPath(import.meta.url)]);
  const nonce = randomBytes(32).toString("hex");
  writeFileSync(join(out, "windows-nonce.txt"), nonce);
  const argumentPath = join(out, "argument path with spaces");
  mkdirSync(argumentPath);
  writeFileSync(join(argumentPath, "nonce.txt"), nonce);
  const translatedArgument = wsl("wslpath-spaces", ["wslpath", "-a", "-u", argumentPath]);
  const returnedArgument = wsl("wslpath-spaces-return", [
    "wslpath",
    "-a",
    "-w",
    translatedArgument,
  ]);
  assert.equal(
    realpathSync(returnedArgument),
    realpathSync(argumentPath),
    "WSL must preserve Windows backslashes and spaces",
  );
  const drive = resolve(out).slice(0, 1);
  wsl("linux-probe", [
    "/usr/local/bin/node",
    script,
    "linux",
    translated,
    nonce,
    drive,
    translatedArgument,
  ]);
  const receipt = JSON.parse(readFileSync(join(out, "linux.json"), "utf8")) as {
    sources: Record<string, string>;
    linuxNonceSha256: string;
    windowsNonceSha256: string;
  };
  requireCustody(custody, receipt.sources);
  requireRoundTrip(sha(nonce), receipt.windowsNonceSha256);
  requireRoundTrip(
    receipt.linuxNonceSha256,
    sha(readFileSync(join(out, "mounted-project", "linux-nonce.txt"))),
  );
  save(out, "status.json", {
    schemaVersion: 1,
    status: "CAPABILITY_PROVEN",
    source,
    performanceAcceptance: "HOLD",
    measurements: [],
    scope:
      "WSL2, actual ext4 and DrvFs project paths; Linux-local ext4 nonce read/write; two-way Windows/WSL identity on DrvFs; descendant proc CPU/RSS/PSS capability only",
  });
}

async function main() {
  const [mode, directory, nonce, drive, argumentPath] = process.argv.slice(2);
  if (mode === "probe-parent" || mode === "probe-leaf") {
    assert.equal(process.platform, "linux");
    if (mode === "probe-leaf") console.log(process.pid);
    else {
      const leaf = spawn(process.execPath, [fileURLToPath(import.meta.url), "probe-leaf"], {
        stdio: ["ignore", "pipe", "inherit"],
      });
      leaf.stdout.pipe(process.stdout);
      leaf.once("error", (error) => {
        console.error(error);
        process.exitCode = 1;
      });
    }
    setInterval(() => {}, 1000);
    setTimeout(() => process.exit(1), 30_000).unref();
    return;
  }
  assert.ok(directory, "an artifact directory is required");
  const out = resolve(directory);
  try {
    if (mode === "linux") {
      assert.ok(nonce && drive && argumentPath);
      await linux(out, nonce, drive, argumentPath);
    } else {
      assert.ok(mode === "windows" || mode === "capture");
      windows(out, mode === "capture");
    }
  } catch (error) {
    save(out, "status.json", {
      schemaVersion: 1,
      status: "UNQUALIFIED",
      source: process.env.GITHUB_SHA,
      performanceAcceptance: "HOLD",
      measurements: [],
      reason: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
