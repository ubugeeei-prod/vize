import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { stageCompletionNativePrograms } from "../differential/lsp-completion-native-program.ts";

const producer = fileURLToPath(
  new URL("./support/lsp/completion-native-producer.cts", import.meta.url),
);
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const payload = Buffer.from([0x00, 0xff, 0xf0, 0x9f, 0x98, 0x80, 0x0a]);
const stderr = Buffer.from([0x65, 0x72, 0x72, 0x00, 0xff]);

function save(name: string, evidence: unknown) {
  const output = process.env.VIZE_COMPLETION_OBSERVER_TEST_OUTPUT;
  if (output) {
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, name + ".json"), JSON.stringify(evidence, null, 2) + "\n");
  }
}

function observe(route: "direct" | "cmd", exitCode: number) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize observer ")));
  try {
    const { proxy, executable } = stageCompletionNativePrograms(directory);
    const source = (name: string) =>
      fs.readFileSync(new URL("../differential/" + name, import.meta.url));
    assert.deepEqual(fs.readFileSync(proxy), source("lsp-completion-native-proxy.cjs"));
    assert.deepEqual(
      fs.readFileSync(path.join(directory, "lsp-completion-native-parent.ps1")),
      source("lsp-completion-native-parent.ps1"),
    );
    const nativeArgs = [producer, String(exitCode)];
    const command = route === "direct" ? process.execPath : "cmd.exe";
    const args =
      route === "direct"
        ? [proxy, ...nativeArgs]
        : ["/d", "/s", "/c", `""${executable}" "${producer}" ${exitCode}"`];
    const result = spawnSync(command, args, {
      input: payload,
      env: {
        ...process.env,
        VIZE_COMPLETION_NATIVE_REAL: process.execPath,
        VIZE_COMPLETION_NATIVE_WIRE: directory,
      },
      timeout: 30_000,
      ...(route === "cmd" ? { windowsVerbatimArguments: true } : {}),
    });
    const folders = fs
      .readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory());
    // Persist the process result and every available observer byte before
    // interpreting metadata, including startup failures before process.json.
    save(`${route}-${exitCode}-raw`, {
      status: result.status,
      signal: result.signal,
      error: result.error?.message,
      stdout: result.stdout?.toString("base64"),
      stderr: result.stderr?.toString("base64"),
      files: folders.map(({ name }) =>
        Object.fromEntries(
          ["process.json", "exit.json", "stdin.bin", "stdout.bin", "stderr.bin"].map((file) => {
            const entry = path.join(directory, name, file);
            return [file, fs.existsSync(entry) ? fs.readFileSync(entry).toString("base64") : null];
          }),
        ),
      ),
    });
    const observed = folders.map(({ name }) => {
      const base = path.join(directory, name);
      return {
        launch: JSON.parse(fs.readFileSync(path.join(base, "process.json"), "utf8")),
        exit: JSON.parse(fs.readFileSync(path.join(base, "exit.json"), "utf8")),
        input: fs.readFileSync(path.join(base, "stdin.bin")).toString("base64"),
        output: fs.readFileSync(path.join(base, "stdout.bin")).toString("base64"),
        stderr: fs.readFileSync(path.join(base, "stderr.bin")).toString("base64"),
      };
    });
    save(`${route}-${exitCode}`, {
      platform: process.platform,
      node: process.version,
      expectedParent: process.pid,
      expectedParentHash: hash(fs.readFileSync(process.execPath)),
      status: result.status,
      signal: result.signal,
      error: result.error?.message,
      stdout: result.stdout?.toString("base64"),
      stderr: result.stderr?.toString("base64"),
      observed,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, exitCode, String(result.stderr));
    assert.deepEqual(result.stdout, payload);
    assert.deepEqual(result.stderr, stderr);
    assert.equal(observed.length, 1);
    const actual = observed[0];
    assert.equal(actual.launch.parentPid, process.pid);
    assert.equal(actual.launch.parentSha256, hash(fs.readFileSync(process.execPath)));
    assert.equal(actual.launch.sha256, hash(fs.readFileSync(process.execPath)));
    assert.deepEqual(actual.launch.args, nativeArgs);
    assert.equal(actual.input, payload.toString("base64"));
    assert.equal(actual.output, payload.toString("base64"));
    assert.equal(actual.stderr, stderr.toString("base64"));
    assert.deepEqual(actual.exit, { code: exitCode, signal: null });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test("copied observer programs preserve direct parent identity and producer bytes", () => {
  observe("direct", 0);
});

test("copied observer preserves the producer's nonzero exit", () => {
  observe("direct", 23);
});

test(
  "Windows cmd wrapper authenticates the source parent rather than cmd.exe",
  {
    skip: process.platform !== "win32",
  },
  () => {
    observe("cmd", 0);
  },
);

test(
  "Windows named parent program rejects an invalid PID without a bypass",
  {
    skip: process.platform !== "win32",
  },
  () => {
    const program = fileURLToPath(
      new URL("../differential/lsp-completion-native-parent.ps1", import.meta.url),
    );
    const result = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-File", program, "invalid-pid"],
      {
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    save("invalid-pid", {
      status: result.status,
      signal: result.signal,
      error: result.error?.message,
      stdout: result.stdout,
      stderr: result.stderr,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout.trim(), "");
  },
);
