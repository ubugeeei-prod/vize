import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspect } from "node:util";

assert.equal(process.platform, "win32", "original report qualification requires real Windows");
const version = process.env.VIZE_CONSUMER_VERSION ?? "0.857.0";
assert.match(version, /^\d+\.\d+\.\d+$/);
const expectedRefusal = process.env.VIZE_EXPECT_REFUSAL === "true";
const out = path.join(process.env.RUNNER_TEMP!, "native-project-handles-windows");
const root = path.join(out, "repro");
fs.mkdirSync(out, { recursive: true });
const reporterHead = "b5e22cdd27c252ad6e7ec941206e783bac0a67f7";
function command(executable: string, args: string[], cwd = out): string {
  const result = spawnSync(executable, args, { cwd, encoding: "utf8", env: process.env });
  fs.appendFileSync(
    path.join(out, "install.log"),
    `${executable} ${args.join(" ")}\n${result.stdout ?? ""}${result.stderr ?? ""}\n`,
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
command("git", [
  "-c",
  "core.hooksPath=/dev/null",
  "clone",
  "--no-checkout",
  "https://github.com/btfash-believer-1976/vize-repro-1",
  root,
]);
command("git", ["-c", "core.hooksPath=/dev/null", "checkout", "--detach", reporterHead], root);
assert.equal(command("git", ["rev-parse", "HEAD"], root), reporterHead);
command("bun", ["install", "--frozen-lockfile"], root);
if (version !== "0.857.0") command("bun", ["add", "--exact", `vize@${version}`], root);
const packagePath = path.join(root, "node_modules/vize/package.json");
assert.equal(JSON.parse(fs.readFileSync(packagePath, "utf8")).version, version);
assert.equal(
  JSON.parse(fs.readFileSync(path.join(root, "node_modules/typescript/package.json"), "utf8"))
    .version,
  "7.1.1-rc",
);
const sourcePath = path.join(root, "components/CounterButton.vue");
const text = fs.readFileSync(sourcePath, "utf8");
const uri = pathToFileURL(sourcePath).href;
type Message = {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
};
type Published = { uri: string; version: number; diagnostics: { code?: number | string }[] };
const messages: Message[] = [];
const sent: object[] = [];
let stderr = "";
let buffer = Buffer.alloc(0);
const server = spawn(process.execPath, [path.join(root, "node_modules/vize/bin/vize"), "lsp"], {
  cwd: root,
  stdio: ["pipe", "pipe", "pipe"],
});
server.stderr.on("data", (data: Buffer) => {
  stderr += data.toString();
});
function send(message: object) {
  const body = JSON.stringify({ jsonrpc: "2.0", ...message });
  sent.push(message);
  server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}
server.stdout.on("data", (chunk: Buffer) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const header = buffer.indexOf("\r\n\r\n");
    if (header < 0) return;
    const size = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, header).toString())?.[1]);
    if (buffer.length < header + 4 + size) return;
    const message: Message = JSON.parse(buffer.subarray(header + 4, header + 4 + size).toString());
    buffer = buffer.subarray(header + 4 + size);
    messages.push(message);
    if (message.method && message.id !== undefined) {
      const params = message.params as { items?: unknown[] } | undefined;
      send({
        id: message.id,
        result:
          message.method === "workspace/configuration"
            ? (params?.items ?? []).map(() => ({}))
            : null,
      });
    }
  }
});
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(accept: () => boolean, label: string) {
  const deadline = performance.now() + 90_000;
  while (!accept()) {
    assert.equal(server.exitCode, null, `server exited while waiting for ${label}`);
    assert.ok(performance.now() < deadline, `${label} timed out: ${stderr.slice(-3000)}`);
    await sleep(25);
  }
}
function diagnostics(documentVersion: number): Published | undefined {
  for (const message of messages.toReversed()) {
    if (message.method !== "textDocument/publishDiagnostics") continue;
    const params = message.params as Partial<Published> | undefined;
    if (
      params?.version === documentVersion &&
      typeof params.uri === "string" &&
      Array.isArray(params.diagnostics) &&
      path.resolve(fileURLToPath(params.uri)).toLowerCase() === sourcePath.toLowerCase()
    )
      return params as Published;
  }
  return undefined;
}
const refusal = () =>
  /failed to unmarshal \*api\.GetSourceFileParams: json: (?:cannot|unable to) unmarshal JSON string into Go project\.Handle/.test(
    stderr,
  );
let failure: unknown;
try {
  send({
    id: 1,
    method: "initialize",
    params: {
      processId: process.pid,
      rootUri: pathToFileURL(root).href,
      capabilities: {},
      workspaceFolders: [{ uri: pathToFileURL(root).href, name: "reporter-repro" }],
      initializationOptions: {
        lint: false,
        typecheck: true,
        editor: true,
        ecosystem: false,
        typecheckTimeoutMs: 150000,
      },
    },
  });
  await wait(
    () => messages.some((message) => message.id === 1 && message.result != null),
    "initialize",
  );
  send({ method: "initialized", params: {} });
  send({
    method: "textDocument/didOpen",
    params: { textDocument: { uri, languageId: "vue", version: 1, text } },
  });
  if (expectedRefusal) {
    await wait(refusal, "original public project.Handle refusal");
  } else {
    await wait(() => diagnostics(1) !== undefined, "original file diagnostics");
    assert.ok(!refusal(), "fixed public consumer must not repeat the native project-handle error");
    const changed = text.replace(
      "</script>",
      "const issue14549Proof: number = 'wrong';\n</script>",
    );
    assert.notEqual(changed, text);
    send({
      method: "textDocument/didChange",
      params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: changed }] },
    });
    await wait(
      () => diagnostics(2)?.diagnostics.some((row) => String(row.code) === "2322") ?? false,
      "fresh script TS2322",
    );
    send({
      method: "textDocument/didChange",
      params: { textDocument: { uri, version: 3 }, contentChanges: [{ text }] },
    });
    await wait(() => diagnostics(3) !== undefined, "repaired source diagnostics");
    assert.ok(!diagnostics(3)!.diagnostics.some((row) => String(row.code) === "2322"));
    assert.ok(!refusal() && !/respawning and retrying|corsa retry failed/.test(stderr));
  }
} catch (error) {
  failure = error;
} finally {
  if (server.exitCode === null) {
    send({ id: 2, method: "shutdown", params: null });
    await Promise.race([
      wait(() => messages.some((message) => message.id === 2), "shutdown").catch(() => {}),
      sleep(5000),
    ]);
    send({ method: "exit", params: null });
    await Promise.race([new Promise((resolve) => server.once("exit", resolve)), sleep(5000)]);
    if (server.exitCode === null) server.kill();
  }
  fs.writeFileSync(path.join(out, "stderr.log"), stderr);
  fs.writeFileSync(path.join(out, "lsp.json"), JSON.stringify({ sent, messages }, null, 2));
  fs.writeFileSync(
    path.join(out, "result.json"),
    JSON.stringify(
      {
        version,
        expectedRefusal,
        observedRefusal: refusal(),
        reporterHead,
        node: process.version,
        platform: process.platform,
        architecture: process.arch,
        packageSha256: createHash("sha256").update(fs.readFileSync(packagePath)).digest("hex"),
        qualification:
          "real Windows stdio LSP with reporter's original config and frozen fixture; VS Code GUI not executed",
        failure: failure ? inspect(failure, { depth: 3 }) : null,
      },
      null,
      2,
    ),
  );
}
if (failure) throw failure;
