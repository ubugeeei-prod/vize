import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { write } from "./contract.ts";

export interface CommandResult {
  id: string;
  argv: string[];
  cwd: string;
  environment: Record<string, string>;
  status: number | null;
  signal: string | null;
  error: string | null;
  stdout: string;
  stderr: string;
}
export class Commands {
  readonly rows: CommandResult[] = [];
  readonly evidence: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly snapshot?: (id: string, phase: "before" | "after") => void;
  constructor(
    evidence: string,
    environment: NodeJS.ProcessEnv,
    snapshot?: (id: string, phase: "before" | "after") => void,
  ) {
    this.evidence = evidence;
    this.environment = environment;
    this.snapshot = snapshot;
  }
  async run(id: string, argv: string[], cwd: string, environment: Record<string, string> = {}) {
    const directory = path.join(this.evidence, "commands", id);
    fs.mkdirSync(directory, { recursive: true });
    const stdout = path.join(directory, "stdout.bin"),
      stderr = path.join(directory, "stderr.bin");
    const out = fs.createWriteStream(stdout),
      err = fs.createWriteStream(stderr);
    const row: CommandResult = {
      id,
      argv,
      cwd,
      environment,
      status: null,
      signal: null,
      error: null,
      stdout,
      stderr,
    };
    write(path.join(directory, "command.json"), row);
    this.snapshot?.(id, "before");
    console.log(`${id}: ${JSON.stringify(argv)}`);
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd,
      env: { ...this.environment, ...environment },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.pipe(out);
    child.stderr.pipe(err);
    child.on("error", (error) => {
      row.error = error.message;
    });
    await new Promise<void>((resolve) =>
      child.on("close", (status, signal) => {
        row.status = status;
        row.signal = signal;
        resolve();
      }),
    );
    await Promise.all(
      [out, err].map(
        (stream) =>
          new Promise<void>((resolve, reject) => {
            if (stream.writableFinished) resolve();
            else {
              stream.on("finish", resolve);
              stream.on("error", reject);
            }
          }),
      ),
    );
    this.rows.push(row);
    write(path.join(directory, "command.json"), row);
    write(path.join(this.evidence, "commands.json"), this.rows);
    this.snapshot?.(id, "after");
    console.log(`${id}: status=${row.status} signal=${row.signal} error=${row.error}`);
    return row;
  }
}
