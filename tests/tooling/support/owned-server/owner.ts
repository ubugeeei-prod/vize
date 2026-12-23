// Owns one server that never ends by itself, and names both processes.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ownServer } from "../../../../tools/support/compat/v1/owned-server.ts";

const server = spawn(process.execPath, [fileURLToPath(new URL("idle.ts", import.meta.url))], {
  stdio: "ignore",
});
ownServer(server, () => "idle");
process.stdout.write(`${process.pid} ${server.pid}\n`);
setInterval(() => {}, 60_000);
