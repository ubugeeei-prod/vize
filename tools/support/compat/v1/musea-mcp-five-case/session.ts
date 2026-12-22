import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { isEntrypoint } from "../../../command-runtime.ts";

/** What a tool answers: the JSON of its text, or the protocol's error. */
export type McpAnswer = { result: unknown } | { error: { code: number; message: string } };
export interface McpAnswers {
  list: McpAnswer;
  variant: McpAnswer;
  stories: McpAnswer;
  docs: McpAnswer;
  analysis: McpAnswer;
  palette: McpAnswer;
  /** The art file that the server would write for the component itself. */
  generated: McpAnswer;
}
export interface McpPhase {
  answers: McpAnswers;
  /** The server's own lines on stderr since the phase before, each once. */
  log: string[];
}
export interface McpRun {
  status: number | null;
  /** The authored art; in a live session also the broken and the repaired one. */
  phases: McpPhase[];
}

interface Reply {
  id: number;
  result?: { content?: { type: string; text: string }[] };
  error?: { code: number; message: string };
}

/** The server keeps its list of art files for five seconds. */
const LIST_AGE = 5_100;

/** One server over stdio, asked as an assistant asks it; `malformed` breaks and repairs the art. */
export async function runMcpSession(
  cli: string,
  project: string,
  file: string,
  art: string,
  variant: string,
  component: string,
  malformed: string | null,
): Promise<McpRun> {
  const server = spawn(process.execPath, [cli, project], { stdio: "pipe" });
  const closed = new Promise<number | null>((resolve) => server.once("close", resolve));
  const log: string[] = [];
  createInterface({ input: server.stderr }).on("line", (line) => log.push(line));
  const waiting = new Map<number, (reply: Reply) => void>();
  createInterface({ input: server.stdout }).on("line", (line) => {
    const reply = JSON.parse(line) as Reply;
    waiting.get(reply.id)?.(reply);
  });
  const send = (message: object) =>
    server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  let last = 0;
  const request = (method: string, params: object) =>
    new Promise<Reply>((resolve, reject) => {
      const id = ++last;
      const timer = setTimeout(() => reject(new Error(`no reply: ${log.join("\n")}`)), 30_000);
      waiting.set(id, (reply) => {
        clearTimeout(timer);
        resolve(reply);
      });
      send({ id, method, params });
    });
  const tool = async (name: string, args: object = {}): Promise<McpAnswer> => {
    const { result, error } = await request("tools/call", { name, arguments: args });
    if (error) return { error: { code: error.code, message: error.message } };
    const [content, ...more] = result!.content!;
    assert.deepEqual(more, [], name);
    return { result: JSON.parse(content!.text) };
  };
  const ask = async (): Promise<McpAnswers> => ({
    list: await tool("list_components"),
    variant: await tool("get_variant", { path: art, variant }),
    stories: await tool("generate_csf", { path: art }),
    docs: await tool("generate_docs", { path: art }),
    analysis: await tool("analyze_component", { path: art }),
    palette: await tool("get_palette", { path: art }),
    generated: await tool("generate_variants", { componentPath: component }),
  });
  try {
    await request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "v1", version: "1" },
    });
    send({ method: "notifications/initialized" });
    const said = () => {
      const own = log.splice(0).filter((line) => /^(?:\[musea-mcp\]|Failed to parse) /u.test(line));
      return [...new Set(own)];
    };
    const phases: McpPhase[] = [];
    let answers = await ask();
    if (malformed !== null) {
      const authored = readFileSync(file, "utf8");
      for (const text of [malformed, authored]) {
        writeFileSync(file, text);
        // By then the lines of the phase before have arrived too.
        await new Promise((resolve) => setTimeout(resolve, LIST_AGE));
        phases.push({ answers, log: said() });
        answers = await ask();
      }
    }
    // A client that hangs up ends the server.
    server.stdin.end();
    const status = await Promise.race([
      closed,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("the server outlives its client")), 10_000).unref(),
      ),
    ]);
    phases.push({ answers, log: said() });
    return { status, phases };
  } finally {
    server.kill("SIGKILL");
  }
}

if (isEntrypoint(import.meta.url)) {
  const [cli, project, file, art, variant, component, output, malformed] = process.argv.slice(2);
  assert.ok(cli && project && file && art && variant && component && output);
  const edit = malformed ? readFileSync(malformed, "utf8") : null;
  const run = await runMcpSession(cli, project, file, art, variant, component, edit);
  writeFileSync(output, JSON.stringify(run), { flag: "wx" });
}
