import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  PIN, sha, plainFile, boundEntry, validateArchive, validateMetadata,
  validateReceipts, guestEnvironment, requirePlan, jsonBytes,
} from "./common.mjs";
import { recorded } from "./commands.mjs";
import { allFinally, trackedReceipt, imageReceipt, directoryReceipt, workspaceChecks } from "./custody.mjs";
import { decodeGoRanges } from "./go_ranges.mjs";
import { validateGraphs } from "./graphs.mjs";
import { replay } from "./wire.mjs";
import { reachedInventory, reachedFinalChecks } from "./reached.mjs";

const owner = path.dirname(fileURLToPath(import.meta.url));
function write(file, value) {
  const fd = fs.openSync(file + ".pending", "w");
  try { fs.writeFileSync(fd, jsonBytes(value)); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  fs.renameSync(file + ".pending", file);
}
function errorOf(error) { return String(error.stack ?? error); }

export async function main(mode) {
  assert(["prepare", "setup", "collect", "finalize"].includes(mode));
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1", "no replay reruns");
  assert.equal(process.env.HEAD_SOURCE_SHA, PIN.source.head);
  assert.equal(process.env.BASE_SOURCE_SHA, PIN.source.base);
  assert.match(process.env.DRIVER_SHA ?? "", /^[a-f0-9]{40}$/u);
  const originalRoot = fs.realpathSync(process.env.GITHUB_WORKSPACE);
  const driverRoot = fs.realpathSync(path.join(originalRoot, "counter-driver"));
  assert.equal(owner, path.join(driverRoot, "tools/benchmarks/observers/lsp_art_counters"));
  const scratch = fs.realpathSync(process.env.RUNNER_TEMP);
  const out = path.join(scratch, "lsp-art-counter-forensics");
  let manifest;
  if (mode === "prepare") {
    assert(!fs.existsSync(out), "fresh first-attempt evidence directory");
    fs.mkdirSync(out);
    manifest = {
      schema: 1, purpose: "two retained-image whole-process art instruction diagnoses",
      scope: "not the original 512-request latency window; no qualification or exclusive-guard credit",
      original_negative_qualification: { run: PIN.artifact.run_id, status: "still held; not replaced" },
      driver: process.env.DRIVER_SHA, source: PIN.source, plan: PIN.plan,
      phase: "preparing", attempts: [], errors: [], qualified: false,
      dependency_limit: "original 26-package transitive graph was not retained; a new common fully captured graph is diagnostic only",
    };
  } else {
    manifest = JSON.parse(fs.readFileSync(path.join(out, "manifest.json")));
    if (mode !== "finalize") assert.equal(manifest.phase, "prepared");
    assert.equal(manifest.driver, process.env.DRIVER_SHA);
    assert.deepEqual(manifest.source, PIN.source);
  }
  const save = () => write(path.join(out, "manifest.json"), manifest);
  save();
  function command(label, program, args, options = {}) {
    return recorded(out, label, program, args, {
      cwd: originalRoot, env: guestEnvironment(process.env, null),
      timeout: 300_000, ...options,
    });
  }
  const sources = () => ({
    original: trackedReceipt(originalRoot, PIN.source.driver, "counter-driver"),
    driver: trackedReceipt(driverRoot, process.env.DRIVER_SHA),
  });
  const bindings = path.join(owner, "bindings.json");
  const artifact = path.join(out, "retained");
  const archive = path.join(out, "original-artifact.zip");
  let images = manifest.images_before ?? [], graph = null, tools = manifest.tools_before ?? [];
  let dependency = manifest.common_dependency_graph_before ?? null, workspace = manifest.workspace_path ?? null;
  try {
    requirePlan(manifest.plan);
    if (mode === "prepare") {
      manifest.before = sources();
      assert.equal(manifest.before.original.tree, PIN.source.driver_tree);
      for (const [file, expected] of Object.entries(PIN.source.files))
        assert.equal(sha(plainFile(originalRoot, file)), expected, file);
      manifest.binding_sha256 = sha(fs.readFileSync(bindings));
      fs.copyFileSync(bindings, path.join(out, "bindings.json"));
      const closure = command("retained-driver-source-archive", "git", [
        "-C", driverRoot, "archive", "--format=tar.gz", process.env.DRIVER_SHA, "--",
        "tools/benchmarks/observers/lsp_art_counters", ".github/workflows/05-lsp-vs-volar.yml",
      ]);
      fs.writeFileSync(path.join(out, "counter-driver-source.tar.gz"), fs.readFileSync(path.join(out, closure.row.stdout)));
      manifest.driver_archive_sha256 = sha(fs.readFileSync(path.join(out, "counter-driver-source.tar.gz")));
      manifest.phase = "prepared";
      save();
      return;
    }
    assert.deepEqual(sources(), manifest.before);
    assert.equal(sha(fs.readFileSync(bindings)), manifest.binding_sha256);
    if (mode === "finalize") {
      if (manifest.go_table_bound) graph = decodeGoRanges(boundEntry(artifact, "binaries/native/tsc"));
      return;
    }
    if (mode === "setup") {
      command("apt-update", "sudo", ["apt-get", "update"], { timeout: 600_000 });
      command("apt-install", "sudo", ["apt-get", "install", "-y", "--no-install-recommends", "valgrind", "binutils"], { timeout: 600_000 });
      return;
    }
    manifest.phase = "collecting; no guest sessions started";
    save();
    command("node-version", process.execPath, ["--version"]);
    command("uname", "uname", ["-a"]);
    command("cpu", "lscpu", []);
    command("libc", "getconf", ["GNU_LIBC_VERSION"]);
    command("tool-packages", "dpkg-query", ["-W", "valgrind", "binutils", "libc6", "libc-bin"]);
    command("valgrind-version", "/usr/bin/valgrind", ["--version"]);
    command("valgrind-help", "/usr/bin/valgrind", ["--tool=callgrind", "--help"]);
    const toolPaths = [
      "/usr/bin/valgrind", "/usr/bin/valgrind.bin",
      "/usr/libexec/valgrind/callgrind-amd64-linux",
      "/usr/libexec/valgrind/vgpreload_core-amd64-linux.so",
      "/usr/bin/taskset", "/lib/x86_64-linux-gnu/libc.so.6", "/lib64/ld-linux-x86-64.so.2",
    ];
    tools = toolPaths.map((file) => ({ requested: file, ...imageReceipt(fs.realpathSync(file)) }));
    manifest.tools_before = tools;
    save();
    const token = process.env.GH_TOKEN;
    assert(token);
    const endpoint = "https://api.github.com/repos/" + PIN.repository + "/actions/artifacts/" + PIN.artifact.id;
    const headers = { Accept: "application/vnd.github+json", Authorization: "Bearer " + token, "X-GitHub-Api-Version": "2022-11-28" };
    write(path.join(out, "http-start.json"), { endpoint, purpose: "authenticated immutable artifact only; credentials redacted" });
    const metadata = await fetch(endpoint, { headers, signal: AbortSignal.timeout(300_000) });
    const text = await metadata.text();
    fs.writeFileSync(path.join(out, "official-artifact.json"), text);
    assert.equal(metadata.status, 200);
    validateMetadata(JSON.parse(text));
    // Fetch only the authenticated official redirect. Never forward GH credentials.
    let download = await fetch(endpoint + "/zip", { headers, redirect: "manual", signal: AbortSignal.timeout(300_000) });
    for (let redirects = 0; [301, 302, 303, 307, 308].includes(download.status); redirects++) {
      assert(redirects < 5);
      const next = new URL(download.headers.get("location"));
      assert.equal(next.protocol, "https:");
      assert.equal(next.username + next.password, "");
      download = await fetch(next, { redirect: "manual", signal: AbortSignal.timeout(300_000) });
    }
    assert.equal(download.status, 200);
    const fd = fs.openSync(archive, "wx");
    let length = 0;
    try {
      for await (const chunk of download.body) {
        length += chunk.length;
        fs.writeSync(fd, chunk);
        assert(length <= PIN.artifact.zip_bytes);
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
      manifest.download = { bytes: fs.statSync(archive).size, sha256: sha(fs.readFileSync(archive)) };
      save();
    }
    validateArchive(fs.readFileSync(archive));
    command("validate-extract-all-original-zip-members", "python3", [
      path.join(owner, "extract.py"), archive, artifact, path.join(out, "zip-inventory.json"), bindings,
    ]);
    manifest.bound_entries = [];
    for (const relative of Object.keys(PIN.entries)) {
      boundEntry(artifact, relative);
      manifest.bound_entries.push(relative);
      save();
    }
    validateReceipts(artifact);
    graph = decodeGoRanges(boundEntry(artifact, "binaries/native/tsc"));
    write(path.join(out, "native-go-ranges.json"), graph);
    manifest.go_table_bound = true;
    save();
    const modulesRoot = path.join(scratch, "virtual-warm-tools");
    assert(!fs.existsSync(modulesRoot));
    command("new-common-dependencies", "npm", [
      "install", "--prefix", modulesRoot, "--ignore-scripts", "--no-package-lock", "--no-audit", "--no-fund",
      "@typescript/typescript-linux-x64@7.0.2", "vue@3.6.0-beta.10",
    ], { timeout: 600_000 });
    const modules = path.join(modulesRoot, "node_modules");
    const nativePath = path.join(modules, "@typescript/typescript-linux-x64/lib/tsc");
    assert.equal(sha(fs.readFileSync(nativePath)), PIN.go.image_sha256, "new install cannot substitute another provider image");
    for (const row of PIN.vue.files)
      assert.equal(sha(plainFile(path.join(modules, "vue"), row.file)), row.sha256);
    fs.copyFileSync(path.join(artifact, "binaries/native/tsc"), nativePath);
    fs.chmodSync(nativePath, 0o555);
    for (const label of PIN.plan.labels) {
      const file = path.join(scratch, "virtual-warm-" + label);
      assert(!fs.existsSync(file));
      fs.copyFileSync(path.join(artifact, "binaries/" + label + "/virtual-warm-" + label), file);
      fs.chmodSync(file, 0o555);
      const image = imageReceipt(file), pin = PIN.entries["binaries/" + label + "/virtual-warm-" + label];
      assert.equal(image.sha256, pin.sha256);
      assert.equal(image.bytes, pin.bytes);
      images.push(image);
    }
    images.push(imageReceipt(nativePath));
    assert.equal(images[2].sha256, PIN.go.image_sha256);
    dependency = directoryReceipt(modules);
    manifest.common_dependency_graph_before = dependency;
    manifest.images_before = images;
    const dependencyTar = path.join(out, "new-common-node-modules.tar.gz");
    command("retain-new-common-dependency-graph", "tar", ["-czf", dependencyTar, "-C", modulesRoot, "node_modules"], { timeout: 600_000 });
    manifest.common_dependency_archive = { path: dependencyTar, sha256: sha(fs.readFileSync(dependencyTar)) };
    save();
    const frozen = await import(pathToFileURL(path.join(originalRoot, "tools/benchmarks/scripts/lsp-virtual-warm/contract.ts")));
    const { LspWire } = await import(pathToFileURL(path.join(originalRoot, "tests/differential/lsp-wire.ts")));
    const input = frozen.inputs(originalRoot).find((row) => row.name === "art");
    const config = JSON.stringify({ compilerOptions: { strict: true, target: "ESNext", module: "ESNext", moduleResolution: "bundler", noEmit: true }, include: ["./**/*"] });
    const workspacePath = path.join(scratch, "virtual-warm-input-art");
    manifest.workspace_path = workspacePath;
    manifest.workspace_expected = [
      { relative: "tsconfig.json", sha256: sha(Buffer.from(config)) },
      { relative: "Child.vue", sha256: sha(Buffer.from("<template><slot /></template>\n")) },
      ...["Warm", "Foreign"].map((name) => ({ relative: name + ".art.vue", sha256: sha(input.source) })),
    ];
    save();
    workspace = workspacePath;
    assert(!fs.existsSync(workspace));
    fs.mkdirSync(workspace);
    fs.symlinkSync(modules, path.join(workspace, "node_modules"), "dir");
    fs.writeFileSync(path.join(workspace, "tsconfig.json"), config);
    fs.writeFileSync(path.join(workspace, "Child.vue"), "<template><slot /></template>\n");
    for (const name of ["Warm", "Foreign"]) fs.writeFileSync(path.join(workspace, name + ".art.vue"), input.source);
    const workspaceBefore = ["tsconfig.json", "Child.vue", "Warm.art.vue", "Foreign.art.vue"].map((relative) => ({
      relative, sha256: sha(plainFile(workspace, relative)),
    }));
    manifest.workspace_before = workspaceBefore;
    assert.deepEqual(workspaceBefore, manifest.workspace_expected);
    const native = images[2];
    const backendSha = tools.find((row) => row.requested.endsWith("callgrind-amd64-linux")).sha256;
    const env = guestEnvironment(process.env, native.path);
    manifest.phase = "counter-sessions";
    save();
    for (const [index, label] of PIN.plan.labels.entries()) {
      assert.deepEqual(sources(), manifest.before);
      assert.deepEqual(images.map((row) => imageReceipt(row.path)), images);
      assert.equal(directoryReceipt(modules).sha256, dependency.sha256);
      assert.equal(fs.realpathSync(path.join(workspace, "node_modules")), modules);
      for (const tool of tools) assert.equal(imageReceipt(fs.realpathSync(tool.requested)).sha256, tool.sha256);
      const directory = path.join(out, label);
      (manifest.reached_sessions ??= []).push(label);
      save();
      fs.mkdirSync(directory);
      const inventory = reachedInventory(out, label);
      const attempt = await replay({
        directory, label, cli: images[index], native, backendSha, originalRoot, workspace, env, frozen, LspWire, inventory,
        save: (value) => {
          manifest.attempts[index] = value;
          write(path.join(directory, "attempt.json"), value);
          save();
        },
      });
      // A failed first session remains failed; the second fixed arm is attempted
      // only after fresh source/image/dependency custody, never as a retry.
      assert.deepEqual(images.map((row) => imageReceipt(row.path)), images);
      if (!attempt.native_termination_verified) {
        manifest.remaining_sessions = "not launched: previous guest termination was not established";
        save();
        break;
      }
      if (!attempt.processes_before || !attempt.processes_after) continue;
      const expected = attempt.processes_before.map((row) => ({
        role: row.pid === attempt.processes_before[0].pid ? "cli" : "native",
        pid: row.pid, parent_pid: row.parent_pid, image: row.guest.path,
        command: row.guest.path + (row.guest.path === images[index].path ? " lsp --stdio" : " --lsp --stdio"),
      })).map((row) => ({ ...row, role: row.image === images[index].path ? "cli" : "native" }));
      const names = fs.readdirSync(directory);
      const files = names.filter((name) => name.startsWith("callgrind.out.")).map((name) => ({ name, bytes: plainFile(directory, name) }));
      const logs = names.filter((name) => name.startsWith("valgrind.log.")).map((name) => ({ name, bytes: plainFile(directory, name) }));
      try {
        const counters = validateGraphs(files, logs, expected, graph.ranges);
        write(path.join(directory, "counter-audit.json"), counters);
        attempt.counter_complete = true;
      } catch (error) { attempt.counter_error = errorOf(error); }
      write(path.join(directory, "attempt.json"), attempt);
      manifest.attempts[index] = attempt;
      (manifest.session_files ??= {})[label] = fs.readdirSync(directory).sort().map((name) => ({
        name, bytes: plainFile(directory, name).length, sha256: sha(plainFile(directory, name)),
      }));
      save();
    }
    assert.equal(manifest.attempts.length, 2);
    assert.deepEqual(manifest.attempts.map((row) => row.label), PIN.plan.labels);
    assert(manifest.attempts.every((row) => row.wire_complete && row.counter_complete && row.native_termination_verified
      && row.reached_checkpoint_complete && !row.reached_inventory_error && !row.command_receipt_error
      && !row.client_close_error && !row.error));
    manifest.phase = "complete-counter-diagnosis-pending-final-custody";
  } catch (error) {
    manifest.errors.push(errorOf(error));
    manifest.phase = "failed; partial data retained";
    process.exitCode = 1;
  } finally {
    const checks = [
      ["original-source", () => {
        const row = trackedReceipt(originalRoot, PIN.source.driver, "counter-driver");
        if (manifest.before) assert.deepEqual(row, manifest.before.original);
        return row;
      }],
      ["driver-source", () => {
        const row = trackedReceipt(driverRoot, process.env.DRIVER_SHA);
        if (manifest.before) assert.deepEqual(row, manifest.before.driver);
        return row;
      }],
      ["bindings-and-retained-copy", () => {
        assert.equal(sha(fs.readFileSync(bindings)), manifest.binding_sha256);
        assert.equal(sha(fs.readFileSync(path.join(out, "bindings.json"))), manifest.binding_sha256);
      }],
    ];
    if (manifest.driver_archive_sha256) checks.push(["retained-driver-source-archive", () =>
      assert.equal(sha(fs.readFileSync(path.join(out, "counter-driver-source.tar.gz"))), manifest.driver_archive_sha256)]);
    if (fs.existsSync(archive)) checks.push(["original-archive", () => validateArchive(fs.readFileSync(archive))]);
    for (const relative of Object.keys(PIN.entries))
      if ((manifest.bound_entries ?? []).includes(relative) || fs.existsSync(path.join(artifact, relative)))
        checks.push(["retained-" + relative, () => boundEntry(artifact, relative)]);
    for (const image of images)
      checks.push(["guest-copy-" + image.path, () => assert.deepEqual(imageReceipt(image.path), image)]);
    for (const tool of tools)
      checks.push(["tool-" + tool.requested, () => assert.deepEqual(imageReceipt(fs.realpathSync(tool.requested)), {
        path: tool.path, bytes: tool.bytes, sha256: tool.sha256, executable: tool.executable,
      })]);
    if (dependency) checks.push(["common-dependency-graph", () => {
      const receipt = directoryReceipt(dependency.root);
      assert.deepEqual(receipt, dependency);
      return receipt;
    }]);
    if (manifest.common_dependency_archive) checks.push(["retained-common-dependency-graph", () =>
      assert.equal(sha(fs.readFileSync(manifest.common_dependency_archive.path)), manifest.common_dependency_archive.sha256)]);
    if (workspace && dependency) checks.push(["workspace-dependency-link", () =>
      assert.equal(fs.realpathSync(path.join(workspace, "node_modules")), dependency.root)]);
    if (workspace) checks.push(...workspaceChecks(workspace, manifest.workspace_expected ?? manifest.workspace_before ?? []));
    if (graph) checks.push(["native-go-table", () => {
      const current = decodeGoRanges(boundEntry(artifact, "binaries/native/tsc"));
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, "native-go-ranges.json"))), current);
    }]);
    for (const [label, rows] of Object.entries(manifest.session_files ?? {}))
      for (const row of rows)
        checks.push(["session-file-" + label + "-" + row.name, () => {
          const bytes = plainFile(path.join(out, label), row.name);
          assert.equal(bytes.length, row.bytes);
          assert.equal(sha(bytes), row.sha256);
        }]);
    checks.push(...reachedFinalChecks(out, manifest.phase.startsWith("complete-counter-diagnosis"), manifest.reached_sessions ?? []));
    manifest.final_custody = allFinally(checks);
    (manifest.custody_history ??= []).push({ mode, rows: manifest.final_custody });
    if (manifest.final_custody.some((row) => row.state !== "verified")) {
      manifest.phase = "failed final custody; partial data retained";
      process.exitCode = 1;
    } else if (manifest.phase === "complete-counter-diagnosis-pending-final-custody")
      manifest.phase = "complete-counter-diagnosis; original latency qualification still held";
    manifest.qualified = false;
    save();
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]))
  main(process.argv[2]).catch((error) => { process.stderr.write(errorOf(error) + "\n"); process.exitCode = 1; });
