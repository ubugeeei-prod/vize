import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const pins: unknown = JSON.parse(fs.readFileSync(new URL("./pins.json", import.meta.url), "utf8"));
assert(record(pins) && record(pins.sourceFiles) && record(pins.originalSuite));
assert(typeof pins.source === "string" && typeof pins.tree === "string");
assert(Array.isArray(pins.tests) && pins.tests.every((test) => typeof test === "string"));
const tests: string[] = pins.tests;
const outputPath = process.env.QA_NATIVE_RAW_OUTPUT;
assert(outputPath);
const output: string = outputPath;
fs.mkdirSync(output, { recursive: true });
const write = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n");
const hash = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const git = (...args: string[]) => execFileSync("git", ["--no-replace-objects", ...args], { encoding: "utf8" }).trim();
const tool = (command: string, args: string[]) => execFileSync(command, args, { encoding: "utf8" }).trim();
const inventoryArgs = ["nextest", "list", "--locked", "--workspace", "--cargo-profile", "ci", "--profile", "full", "--run-ignored", "all", "--message-format", "json"];
const filter = tests.map((name) => `test(${name})`).join(" | ");
const runArgs = ["nextest", "run", "--locked", "--workspace", "--cargo-profile", "ci", "--profile", "full", "-E", filter];
const environment = Object.fromEntries([
  "VIZE_TEST_REQUIRE_TSGO", "VIZE_TEST_DISABLE_TSGO", "RUST_TEST_THREADS", "CARGO_BUILD_JOBS",
  "RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_TARGET_DIR",
  "VIZE_TEST_PROJECTION_CONTENT_MAPPER_TSGO", "VIZE_TEST_MEMO_CONTENT_MAPPER_TSGO", "VIZE_TEST_RECOVERED_ATTRIBUTE_CONTENT_MAPPER_TSGO",
].map((name) => [name, process.env[name] ?? null]));
write("preflight.json", {
  source: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}"), driver: process.env.QA_DRIVER_SHA,
  actualWorkflowSha: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, node: process.version,
  rustc: tool("rustc", ["--version", "--verbose"]), cargo: tool("cargo", ["--version", "--verbose"]),
  nextest: tool("cargo", ["nextest", "--version"]), environment, inventoryArgs, runArgs, pins,
});
assert.equal(git("rev-parse", "HEAD"), pins.source);
assert.equal(git("rev-parse", "HEAD^{tree}"), pins.tree);
assert.equal(git("status", "--porcelain"), "");
assert.match(tool("rustc", ["--version"]), /^rustc 1\.100\.0 /u);
assert.match(tool("cargo", ["--version"]), /^cargo 1\.100\.0 /u);
assert.match(tool("cargo", ["nextest", "--version"]), /^cargo-nextest 0\.9\.146(?:\s|$)/u);
for (const [file, expected] of Object.entries(pins.sourceFiles)) assert.equal(hash(file), expected, file);
const provider = process.env.CORSA_PATH;
assert(provider);
assert.equal(hash(provider), pins.providerSha256);
assert.equal(tool(provider, ["--version"]), "Version 7.0.2");
for (const name of ["RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_TARGET_DIR"])
  assert.equal(process.env[name], undefined, name);
function cargo(args: string[], name: string, env: NodeJS.ProcessEnv) {
  console.log(JSON.stringify({ phase: name, args }));
  const stdout = fs.openSync(path.join(output, name + ".stdout"), "w");
  const stderr = fs.openSync(path.join(output, name + ".stderr"), "w");
  try {
    const result = spawnSync("cargo", args, { env, stdio: ["ignore", stdout, stderr], timeout: 1_200_000 });
    write(name + ".process.json", { status: result.status, signal: result.signal, error: result.error?.message ?? null });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    return result.status;
  } finally { fs.closeSync(stdout); fs.closeSync(stderr); }
}
// The unfiltered original Full inventory builds every workspace target first.
assert.equal(cargo(inventoryArgs, "full-inventory", process.env), 0);
const inventory: unknown = JSON.parse(fs.readFileSync(path.join(output, "full-inventory.stdout"), "utf8"));
assert(record(inventory) && record(inventory["rust-suites"]));
const suites = Object.values(inventory["rust-suites"]).filter((suite) => record(suite) && suite["package-name"] === "vize_maestro" && suite.kind === "lib");
assert.equal(suites.length, 1);
const suite = suites[0];
assert(record(suite) && record(suite.testcases));
for (const [key, value] of Object.entries(pins.originalSuite)) assert.deepEqual(suite[key], value, key);
assert.equal(Object.keys(suite.testcases).length, pins.testCount);
for (const test of tests) assert(Object.hasOwn(suite.testcases, test));
write("original-full-graph-match.json", { suite: Object.fromEntries(Object.keys(pins.originalSuite).map((key) => [key, suite[key]])), cases: Object.keys(suite.testcases).length });
const root = process.cwd();
const rustBinary = String(suite["binary-path"]);
const rustBinarySha256 = hash(rustBinary);
const staging = await import(pathToFileURL(path.join(root, "tests/differential/lsp-completion-native-program.ts")).href);
const wire = path.join(output, "native-wire");
fs.mkdirSync(wire);
const staged: unknown = staging.stageCompletionNativePrograms(wire);
assert(record(staged) && typeof staged.proxy === "string");
assert.equal(hash(staged.proxy), hash(path.join(root, "tests/differential/lsp-completion-native-proxy.cjs")));
const status = cargo(runArgs, "original-two", {
  ...process.env, VIZE_TEST_TSGO_PATH: staged.proxy, VIZE_TEST_REQUIRE_TSGO: "1",
  VIZE_COMPLETION_NATIVE_REAL: provider, VIZE_COMPLETION_NATIVE_WIRE: wire,
});
const parser = await import(pathToFileURL(path.join(root, "tests/differential/lsp-wire.ts")).href);
const summary: unknown[] = [];
const sameNamed: Record<string, unknown>[] = [];
const controls: unknown[] = [];
for (const entry of fs.readdirSync(wire, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
  const directory = path.join(wire, entry.name);
  const launch: unknown = JSON.parse(fs.readFileSync(path.join(directory, "process.json"), "utf8"));
  assert(record(launch)); assert.equal(launch.sha256, pins.providerSha256);
  assert.equal(launch.parentSha256, rustBinarySha256);
  assert(Array.isArray(launch.args));
  if (!launch.args.includes("--lsp")) { controls.push(launch); continue; }
  const messages: { stdin: unknown[]; stdout: unknown[] } = { stdin: [], stdout: [] };
  for (const side of ["stdin", "stdout"] as const) {
    const decoded: unknown = parser.decodeFrames(fs.readFileSync(path.join(directory, side + ".bin")));
    assert(record(decoded) && Array.isArray(decoded.messages));
    messages[side] = decoded.messages;
    fs.writeFileSync(path.join(directory, side + ".messages.json"), JSON.stringify(decoded.messages, null, 2) + "\n");
  }
  const selected: unknown[] = [];
  const visit = (value: unknown) => {
    if (record(value)) {
      if (value.label === "__vizeFunctionalSlots" || value.label === "__vizeForeignGlobal") selected.push(value);
      if (value.label === "__vizeFunctionalSlots") sameNamed.push(value);
      for (const field of Object.values(value)) visit(field);
    } else if (Array.isArray(value)) for (const item of value) visit(item);
  };
  visit(messages.stdout);
  assert(messages.stdin.some((message) => record(message) && message.method === "textDocument/didOpen"), "actual opened native document required");
  assert(messages.stdin.some((message) => record(message) && message.method === "textDocument/completion"), "actual native completion request required");
  summary.push({ launch, client: messages.stdin.filter((message) => record(message) && ["initialize", "textDocument/didOpen", "textDocument/completion"].includes(String(message.method))), selected });
}
write("native-project-request-items.json", summary);
write("control-processes.json", controls);
assert(summary.length >= 2, "both original tests must produce actual native LSP sessions");
const junit = path.join(root, "target/nextest/full/junit.xml");
if (fs.existsSync(junit)) fs.copyFileSync(junit, path.join(output, "original-two.junit.xml"));
write("diagnostic-result.json", { status, productQualified: false, rustBinary, rustBinarySha256, sourceUnmodified: git("status", "--porcelain") === "", providerUnchanged: hash(provider) === pins.providerSha256, source: pins.source, originalAssertionsUnmodified: true });
assert.equal(status, 100, "new foreign-origin assertions must actually fail on unchanged main production");
const text = fs.readFileSync(path.join(output, "original-two.stderr"), "utf8").replace(/\x1b\[[0-9;]*m/gu, "");
assert.match(text, /2 tests run: 0 passed, 2 failed,/u);
for (const test of tests) assert(text.includes(test), test);
const xml = fs.readFileSync(junit, "utf8");
assert.equal([...xml.matchAll(/<testcase\s/gu)].length, 2);
assert.equal([...xml.matchAll(/<failure\s/gu)].length, 2);
assert(!/<(?:error|skipped)(?:\s|>)/u.test(xml));
assert(sameNamed.some((item) => record(item.data) && item.data.source === "vize:virtual-ts"), "native must issue the distinct owned module item");
assert(sameNamed.some((item) => item.kind === 6 && record(item.data) && item.data.source === undefined), "native must issue the foreign ambient constant");
assert(sameNamed.some((item) => record(item.data) && typeof item.data.source === "string" && item.data.source !== "vize:virtual-ts" && record(item.data.autoImport) && item.data.autoImport.name === "__vizeFunctionalSlots" && typeof item.data.autoImport.moduleSpecifier === "string" && /(?:^|\/)foreign(?:\.ts)?$/u.test(item.data.autoImport.moduleSpecifier)), "native must issue the unimported foreign module item");
assert.equal(hash(provider), pins.providerSha256);
assert.equal(hash(rustBinary), rustBinarySha256);
assert.equal(hash(staged.proxy), hash(path.join(root, "tests/differential/lsp-completion-native-proxy.cjs")));
assert.equal(git("status", "--porcelain"), "");
