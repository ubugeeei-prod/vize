import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { shellLauncher } from "../../../process-launcher.ts";
import type { Diagnostic, LspStep } from "../lsp-five-case.ts";

export const checkout = path.resolve(import.meta.dirname, "../../../../..");

export interface EditorLook {
  /** The document as the editor names it to the server. */
  uri: string;
  version: number;
  text: string;
  language: string;
  /** The server's own answer to the editor's hover on the alias import. */
  hover: string | null;
  diagnostics: Diagnostic[];
}
export interface EditorReport {
  /** The version the editor gives itself. */
  editor: string;
  files: EditorLook[][];
  failure: string | null;
}
export interface Ended {
  status: number | null;
  signal: string | null;
  output: string;
}
export interface EditorWindow extends Ended {
  report: EditorReport | null;
  /** What the server logged, and the exit code of every server process. */
  log: string;
  serverExits: (number | null)[];
}
export interface EditorFile {
  file: string;
  steps: LspStep[];
}
/** The private directory of one editor window, and the environment it runs in. */
export interface EditorSession {
  at: (name: string) => string;
  env: NodeJS.ProcessEnv;
}

export function run(
  command: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; timeout: number; cwd?: string },
): Promise<Ended> {
  const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
  const said: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => said.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => said.push(chunk));
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status, signal) =>
      resolve({ status, signal, output: Buffer.concat(said).toString("utf8") }),
    );
  });
}

/** `vize` and `vize-lsp` side by side, the server behind the TS-45 recorder. */
function installServer(directory: string, server: string) {
  mkdirSync(directory);
  const tap = path.join(checkout, "tests/editor-conformance/lsp-tap.mjs");
  const logged = ["/bin/sh", "-c", 'exec "$@" 2>>"$V1_EDITOR_LOG"', "sh"];
  const launcher = (name: string, command: string[]) =>
    writeFileSync(path.join(directory, name), shellLauncher("exec", { COMMAND: command }), {
      mode: 0o755,
    });
  launcher("vize", [path.join(path.dirname(server), "vize")]);
  launcher("vize-lsp", [...logged, process.execPath, tap, server]);
}

/** Runs one editor over the files in its own profile, and reads what it left behind. */
export async function inEditor(
  server: string,
  files: EditorFile[],
  play: (session: EditorSession) => Promise<Ended>,
): Promise<EditorWindow> {
  // An editor's socket is in its profile, and the path of a socket must be short.
  const profile = mkdtempSync(path.join(tmpdir(), "v1e-"));
  const at = (name: string) => path.join(profile, name);
  try {
    installServer(at("bin"), server);
    const plan = {
      files: files.map(({ file, steps }) => ({
        file,
        edits: steps.flatMap(({ edit }) => (edit ? [edit] : [])),
      })),
      transcript: at("transcript.jsonl"),
      log: at("server.log"),
      output: at("report.json"),
    };
    writeFileSync(at("plan.json"), JSON.stringify(plan));
    const env = { ...process.env };
    // These select another checker, change what the server logs, or turn VS Code into Node.
    for (const name of Object.keys(env))
      if (/^(?:CORSA|TSGO|TSRS|VIZE)_|^(?:RUST_LOG|NODE_OPTIONS|ELECTRON_RUN_AS_NODE)$/u.test(name))
        delete env[name];
    const ended = await play({
      at,
      env: {
        ...env,
        PATH: `${at("bin")}${path.delimiter}${env.PATH ?? ""}`,
        V1_EDITOR_PLAN: at("plan.json"),
        V1_EDITOR_LOG: plan.log,
        VIZE_CONFORMANCE_TRANSCRIPT: plan.transcript,
        VIZE_TRACE_EDITOR_PREPARATION: "1",
      },
    });
    const text = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
    const report = text(plan.output);
    return {
      ...ended,
      report: report ? (JSON.parse(report) as EditorReport) : null,
      log: text(plan.log),
      serverExits: text(plan.transcript)
        .split("\n")
        .filter((line) => line.includes('"event":"exit"'))
        .map((line) => (JSON.parse(line) as { code: number | null }).code),
    };
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
