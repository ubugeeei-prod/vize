import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startupSession } from "../../tools/benchmarks/scripts/content-mapper-startup-session.ts";
import { toolingProgram } from "./support/program-path.ts";

for (const reply of [false, true]) {
  test(
    `deadline reaps the actual mapper (${reply ? "reply then hang at EOF" : "no reply"})`,
    { skip: process.platform === "win32", timeout: 10_000 },
    async (t) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-startup-deadline-"));
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      const pidFile = path.join(root, "mapper.pid");
      const mapper = toolingProgram("commands/content-mapper-startup-session/hanging-mapper.cjs");
      const started = Date.now();
      await assert.rejects(
        startupSession(process.execPath, [mapper, pidFile, reply ? "reply" : "silent"], "hang", {
          workspace: root,
          output: root,
          requests: [{ jsonrpc: "2.0", id: 1, method: "initialize" }],
          timeoutMs: 2000,
        }),
        /session deadline expired/,
      );
      assert.ok(Date.now() - started < 8000);
      const pid = Number(fs.readFileSync(pidFile, "utf8"));
      assert.ok(Number.isInteger(pid) && pid > 1);
      let alive = true;
      for (let attempt = 0; attempt < 100 && alive; attempt++) {
        try {
          process.kill(pid, 0);
          if (process.platform === "linux") {
            const state = fs
              .readFileSync(`/proc/${pid}/stat`, "utf8")
              .split(") ")[1]
              ?.split(" ")[0];
            if (state === "Z") alive = false;
          }
        } catch (error) {
          if (["ESRCH", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? ""))
            alive = false;
          else throw error;
        }
        if (alive) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (alive) process.kill(pid, "SIGKILL");
      assert.equal(alive, false, "the measured mapper must not outlive its deadline");
      const packets = JSON.parse(fs.readFileSync(path.join(root, "hang.packets.json"), "utf8"));
      assert.equal(packets.length, reply ? 1 : 0);
      const status = JSON.parse(fs.readFileSync(path.join(root, "hang.status.json"), "utf8"));
      assert.match(status.failure, /session deadline expired/);
      assert.equal(status.closed, true);
      assert.equal(status.groupError, undefined, JSON.stringify(status));
      assert.equal(status.terminal.signal, "SIGKILL");
    },
  );
}
