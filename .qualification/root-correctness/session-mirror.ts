import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { record, save, sha } from "./common.ts";
import type { Lifetime } from "./deadline.ts";

// Observe the frozen client's actual ChildProcess. No command, argument, frame,
// source client method or writable transport is replaced. Prepending passive
// byte listeners retains even a chunk whose later original parser throws.
export function sessionMirror(
  client: unknown,
  directory: string,
  owner: Lifetime,
  // Observer-only injection lets host controls exercise real short writes.
  write: (fd: number, bytes: Buffer) => number = (fd, bytes) => fs.writeSync(fd, bytes),
  observeStdout?: (chunk: Buffer) => void,
) {
  record(client);
  const child: unknown = Reflect.get(client, "process");
  assert.ok(child instanceof ChildProcess && child.stdout && child.stderr && child.pid);
  const native = child;
  const stdout = child.stdout;
  const stderr = child.stderr;
  const pid = child.pid;
  fs.mkdirSync(directory, { recursive: true });
  const fds = {
    stdout: fs.openSync(path.join(directory, "stdout.bin"), "w"),
    stderr: fs.openSync(path.join(directory, "stderr.bin"), "w"),
  };
  const observed = { stdout: 0, stderr: 0 };
  const retained = { stdout: 0, stderr: 0 };
  const errors: string[] = [];
  let closed = false;
  let sealed = false;
  const receive = (name: "stdout" | "stderr", chunk: Buffer) => {
    assert.ok(Buffer.isBuffer(chunk));
    observed[name] += chunk.length;
    if (sealed) {
      errors.push("bytes after mirror seal");
      return;
    }
    const count = Math.min(chunk.length, 32 * 1024 * 1024 - retained[name]);
    try {
      let offset = 0;
      while (offset < count) {
        const written = write(fds[name], chunk.subarray(offset, count));
        assert.ok(
          Number.isSafeInteger(written) && written > 0 && written <= count - offset,
          "mirror write must make bounded progress",
        );
        offset += written;
        retained[name] += written;
      }
    } catch (error) {
      errors.push(`${name} mirror write: ${String(error)}`);
      void owner.terminate("native session mirror write failure");
    }
    if (count !== chunk.length) {
      errors.push(`${name} mirror limit exceeded`);
      void owner.terminate("native session mirror limit");
    }
  };
  const out = (chunk: Buffer) => {
    receive("stdout", chunk);
    try {
      observeStdout?.(chunk);
    } catch (error) {
      errors.push(`passive causal observer: ${String(error)}`);
      void owner.terminate("native causal observer failure");
    }
  };
  const err = (chunk: Buffer) => receive("stderr", chunk);
  stdout.prependListener("data", out);
  stderr.prependListener("data", err);
  const close = new Promise<void>((resolve) =>
    child.once("close", () => {
      closed = true;
      resolve();
    }),
  );
  save(path.join(directory, "started.json"), {
    pid,
    observation: "passive byte listeners without transport replacement",
    streams: ["stdout", "stderr"],
    state: "awaiting-actual-close",
  });
  let finishing: Promise<{ stdout: Buffer; stderr: Buffer }> | undefined;
  async function finish(): Promise<{ stdout: Buffer; stderr: Buffer }> {
    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        close,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error("actual native stream close did not arrive")),
            5000,
          );
        }),
      ]);
    } catch (error) {
      errors.push(String(error));
    } finally {
      clearTimeout(timeout);
      if (!sealed) {
        sealed = true;
        stdout.removeListener("data", out);
        stderr.removeListener("data", err);
        for (const fd of Object.values(fds)) {
          try {
            fs.fsyncSync(fd);
          } catch (error) {
            errors.push(String(error));
          }
          try {
            fs.closeSync(fd);
          } catch (error) {
            errors.push(String(error));
          }
        }
      }
    }
    const bytes = {
      stdout: fs.readFileSync(path.join(directory, "stdout.bin")),
      stderr: fs.readFileSync(path.join(directory, "stderr.bin")),
    };
    const fileLengthsAgree = {
      stdout: bytes.stdout.length === retained.stdout,
      stderr: bytes.stderr.length === retained.stderr,
    };
    save(path.join(directory, "terminal.json"), {
      pid,
      closed,
      exitStatus: native.exitCode,
      signal: native.signalCode,
      observed,
      retained,
      fileLengthsAgree,
      errors,
      streams: {
        stdout: { bytes: bytes.stdout.length, sha256: sha(bytes.stdout) },
        stderr: { bytes: bytes.stderr.length, sha256: sha(bytes.stderr) },
      },
    });
    assert.equal(closed, true);
    assert.deepEqual(errors, []);
    assert.deepEqual(fileLengthsAgree, { stdout: true, stderr: true });
    assert.deepEqual(observed, retained);
    return bytes;
  }
  return {
    pid,
    finish(): Promise<{ stdout: Buffer; stderr: Buffer }> {
      finishing ??= finish();
      return finishing;
    },
  };
}
