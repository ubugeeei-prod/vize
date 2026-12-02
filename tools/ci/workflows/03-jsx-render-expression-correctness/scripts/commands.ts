import fs from "node:fs";
import path from "node:path";
import { captureProcess, type CaptureResult } from "./capture-process.ts";
import { hash, write } from "./contract.ts";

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
  workDeadlineNs: string;
  launchRefused: boolean;
  finalized: boolean;
  process: CaptureResult | null;
  raw: Record<string, { bytes: number; sha256: string }>;
}
export class Commands {
  readonly rows: CommandResult[] = [];
  readonly evidence: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly deadline: () => bigint;
  readonly snapshot?: (id: string, phase: "before" | "after") => void;
  constructor(
    evidence: string,
    environment: NodeJS.ProcessEnv,
    deadline: () => bigint,
    snapshot?: (id: string, phase: "before" | "after") => void,
  ) {
    this.evidence = evidence;
    this.environment = environment;
    this.deadline = deadline;
    this.snapshot = snapshot;
  }
  async run(id: string, argv: string[], cwd: string, environment: Record<string, string> = {}) {
    const directory = path.join(this.evidence, "commands", id);
    fs.mkdirSync(directory, { recursive: true });
    const stdout = path.join(directory, "stdout.bin"),
      stderr = path.join(directory, "stderr.bin");
    const deadline = this.deadline();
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
      workDeadlineNs: deadline.toString(),
      launchRefused: false,
      finalized: false,
      process: null,
      raw: {},
    };
    write(path.join(directory, "command.json"), row);
    this.snapshot?.(id, "before");
    console.log(`${id}: ${JSON.stringify(argv)}`);
    const remainingMs = Math.floor(Number(deadline - process.hrtime.bigint()) / 1_000_000);
    if (remainingMs < 20) {
      row.launchRefused = true;
      row.error = "shared work deadline expired before launch";
      fs.writeFileSync(stdout, Buffer.alloc(0), { flag: "wx" });
      fs.writeFileSync(stderr, Buffer.alloc(0), { flag: "wx" });
    } else {
      try {
        row.process = await captureProcess(argv[0]!, argv.slice(1), {
          cwd,
          env: { ...this.environment, ...environment },
          timeout: remainingMs,
          stdout,
          stderr,
        });
        row.status = row.process.status;
        row.signal = row.process.signal;
        row.error = row.process.error;
      } catch (error) {
        row.error = String(error);
      }
    }
    row.finalized = true;
    for (const [stream, file] of Object.entries({ stdout, stderr })) {
      if (!fs.existsSync(file)) continue;
      const bytes = fs.readFileSync(file);
      row.raw[stream] = { bytes: bytes.length, sha256: hash(bytes) };
    }
    this.rows.push(row);
    write(path.join(directory, "command.json"), row);
    write(path.join(this.evidence, "commands.json"), this.rows);
    this.snapshot?.(id, "after");
    console.log(`${id}: status=${row.status} signal=${row.signal} error=${row.error}`);
    return row;
  }
}
