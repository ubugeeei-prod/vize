import assert from "node:assert/strict";
import { type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { startViteServer } from "../../tools/support/compat/void/vite-server.ts";

const cli = fileURLToPath(
  new URL("./programs/void-vite-server/workspace-vite.mjs", import.meta.url),
);

for (const mode of ["dev", "preview"] as const) {
  test(
    `Void ${mode} follows its own Vite listener when the requested port serves another process`,
    { timeout: 90_000 },
    async (t) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-void-listener-"));
      const foreign = http.createServer((_request, response) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ owner: "foreign" }));
      });
      let child: ChildProcess | undefined;
      try {
        foreign.listen(0, "127.0.0.1");
        await once(foreign, "listening");
        const port = (foreign.address() as AddressInfo).port;
        fs.writeFileSync(path.join(directory, "package.json"), '{"type":"module"}\n');
        fs.copyFileSync(
          new URL("./programs/void-vite-server/fixture.config.mjs", import.meta.url),
          path.join(directory, "vite.config.mjs"),
        );
        fs.mkdirSync(path.join(directory, "dist"));
        fs.writeFileSync(path.join(directory, "dist/index.html"), "<p>server probe</p>");
        const running = await startViteServer({
          name: mode,
          mode,
          port,
          cli,
          cwd: directory,
          env: process.env,
          logFile: path.join(directory, "server.log"),
        });
        child = running.server;
        const response = await fetch(`${running.origin}/api/health`);
        assert.deepEqual(await response.json(), { owner: "vite-probe" });
        assert.notEqual(new URL(running.origin).port, String(port));
      } catch (error) {
        const log = path.join(directory, "server.log");
        if (fs.existsSync(log)) t.diagnostic(fs.readFileSync(log, "utf8").slice(-4000));
        throw error;
      } finally {
        if (child && child.exitCode === null && child.signalCode === null) {
          const exited = once(child, "exit");
          child.kill("SIGTERM");
          await exited;
        }
        foreign.closeAllConnections();
        await new Promise<void>((resolve) => foreign.close(() => resolve()));
        fs.rmSync(directory, { recursive: true, force: true });
      }
    },
  );
}
