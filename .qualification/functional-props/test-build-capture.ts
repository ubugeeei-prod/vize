/** Process/JSON controls only; no Cargo compiler or product executable runs. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureBuild, mainCompilerInvocation } from "./build-capture.ts";
import { object, readJson, sha } from "./protocol.ts";

function fixture(run: (root: string, prefix: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "functional-build-capture-"));
  try {
    run(root, path.join(root, "build"));
  } finally {
    fs.rmSync(root, { recursive: true });
  }
}
const nodeCommand = (source: string): [string, ...string[]] => [process.execPath, "-e", source];
test("actual main compiler provenance requires one complete command with exact features and profile", () => {
  for (const profile of ["ci-opt", "release"] as const) {
    const command = `     Running \`/toolchain/bin/rustc --crate-name vize --edition=2024 crates/vize/src/main.rs --crate-type bin -C opt-level=3 -C lto=${profile === "release" ? "fat" : "thin"} -C codegen-units=${profile === "release" ? 1 : 16} --cfg 'feature="default"' --cfg 'feature="glyph"' --cfg 'feature="maestro"' --emit=link\``;
    assert.equal(mainCompilerInvocation(command + "\n", profile), command);
    for (const flag of ["opt-level=0", "lto=off", "codegen-units=64", "opt-level=3"])
      for (const spelling of [`-C ${flag}`, `-C${flag}`, `--codegen ${flag}`, `--codegen=${flag}`])
        assert.throws(() =>
          mainCompilerInvocation(command.slice(0, -1) + " " + spelling + "`", profile),
        );
    for (const changed of [
      "",
      command + "\n" + command,
      command.replace(" --cfg 'feature=\"glyph\"'", ""),
      command.replace(" -C opt-level=3 ", " -C opt-level=0 "),
      command.replace(" --emit=link", " -C instrument-coverage --emit=link"),
    ])
      assert.throws(() => mainCompilerInvocation(changed, profile));
  }
});
test("complete Cargo JSON records and process bytes survive before admission", () =>
  fixture((root, prefix) => {
    const stdout =
      '{"reason":"compiler-artifact","executable":"normal-vize"}\n{"reason":"build-finished","success":true}\n';
    const stderr = "Running rustc --crate-name normal -C opt-level=3\n";
    const command = nodeCommand(
      `process.stdout.write(${JSON.stringify(stdout)});process.stderr.write(${JSON.stringify(stderr)});`,
    );
    assert.deepEqual(captureBuild(command, root, process.env, prefix), [
      { reason: "compiler-artifact", executable: "normal-vize" },
      { reason: "build-finished", success: true },
    ]);
    assert.equal(fs.readFileSync(prefix + ".jsonl", "utf8"), stdout);
    assert.equal(fs.readFileSync(prefix + ".stderr", "utf8"), stderr);
    assert.deepEqual(readJson(prefix + ".process.json"), {
      command,
      cwd: root,
      status: 0,
      signal: null,
      error: null,
      stdout: { path: prefix + ".jsonl", bytes: Buffer.byteLength(stdout), sha256: sha(stdout) },
      stderr: { path: prefix + ".stderr", bytes: Buffer.byteLength(stderr), sha256: sha(stderr) },
    });
  }));
test("Cargo -vv text remains a refusal with raw bytes and successful status retained", () =>
  fixture((root, prefix) => {
    const stdout =
      '[quote 1.0.47] cargo:rerun-if-changed=build.rs\n{"reason":"build-finished","success":true}\n';
    const command = nodeCommand(`process.stdout.write(${JSON.stringify(stdout)});`);
    assert.throws(() => captureBuild(command, root, process.env, prefix));
    assert.equal(fs.readFileSync(prefix + ".jsonl", "utf8"), stdout);
    assert.equal(object(readJson(prefix + ".process.json")).status, 0);
    assert.deepEqual(object(readJson(prefix + ".process.json")).command, command);
  }));
test("failed, signalled and missing build processes retain their exact outcomes", () => {
  for (const [command, status, signal, code] of [
    [nodeCommand('process.stdout.write("retained");process.exit(17);'), 17, null, null],
    [nodeCommand('process.kill(process.pid,"SIGTERM");'), null, "SIGTERM", null],
    [["/missing-functional-build-capture-executable"], null, null, "ENOENT"],
  ] as const)
    fixture((root, prefix) => {
      assert.throws(() => captureBuild([...command], root, process.env, prefix));
      const receipt = object(readJson(prefix + ".process.json"));
      assert.deepEqual(
        [
          receipt.status,
          receipt.signal,
          receipt.error === null ? null : object(receipt.error).code,
        ],
        [status, signal, code],
      );
      assert.deepEqual(receipt.command, command);
      assert.ok(fs.existsSync(prefix + ".jsonl") && fs.existsSync(prefix + ".stderr"));
    });
});
test("malformed UTF-8 is refused after raw bytes and status are retained", () =>
  fixture((root, prefix) => {
    assert.throws(() =>
      captureBuild(
        nodeCommand("process.stdout.write(Buffer.from([0xff]));"),
        root,
        process.env,
        prefix,
      ),
    );
    assert.deepEqual(fs.readFileSync(prefix + ".jsonl"), Buffer.from([0xff]));
    assert.equal(object(readJson(prefix + ".process.json")).status, 0);
  }));
