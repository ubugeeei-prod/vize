import { spawn } from "node:child_process";
import fs from "node:fs";
import { stripVTControlCharacters } from "node:util";

interface ViteServerOptions {
  readonly name: string;
  readonly mode: "dev" | "preview";
  readonly port: number;
  readonly cli: string;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly logFile: string;
}

export async function startViteServer(options: ViteServerOptions) {
  const { name, mode, port, cli, cwd, env, logFile } = options;
  const log = fs.openSync(logFile, "w");
  const server = spawn(
    process.execPath,
    [cli, mode, "--host", "127.0.0.1", "--port", String(port)],
    { cwd, env: { ...env, NO_COLOR: "1" }, stdio: ["ignore", log, log] },
  );
  fs.closeSync(log);
  let spawnError: Error | undefined;
  server.once("error", (error) => {
    spawnError = error;
  });
  let ready = false;
  try {
    for (let attempt = 0; attempt < 300; attempt++) {
      // The CLI may choose another port after our availability probe. Only its
      // own advertised loopback listener can identify the process to verify.
      const output = stripVTControlCharacters(fs.readFileSync(logFile, "utf8"));
      const address = /^\s*(?:➜\s*)?Local:\s+(http:\/\/127\.0\.0\.1:(\d+))\/\s*$/mu.exec(output);
      const boundPort = Number(address?.[2]);
      const origin = address && boundPort > 0 && boundPort <= 65535 ? address[1] : undefined;
      if (origin) {
        try {
          const response = await fetch(`${origin}/api/health`, {
            signal: AbortSignal.timeout(1000),
          });
          if (response.ok && server.exitCode === null && server.signalCode === null) {
            ready = true;
            return { origin, server };
          }
        } catch {}
      }
      if (spawnError || server.exitCode !== null || server.signalCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`${name} server never answered; see ${logFile}`, { cause: spawnError });
  } finally {
    if (!ready) server.kill();
  }
}
