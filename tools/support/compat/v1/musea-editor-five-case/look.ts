import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ViteEdit } from "../vite-five-case/plan.ts";

/** Text and the scope that the art grammar gives it; neighbours with one scope are joined. */
export type ArtToken = [text: string, scope: string];
export interface EditorLook {
  text: string;
  language: string;
  diagnostics: string[];
  tokens: ArtToken[];
}

/**
 * The art grammar hands the inside of a script, style or expression to VS Code's
 * own grammars, so only the scope of that whole block is this extension's.
 */
export function artTokens(tokens: readonly ArtToken[]): ArtToken[] {
  const own: ArtToken[] = [];
  for (const [text, scopes] of tokens) {
    const names = scopes.split(" ");
    assert.equal(names.shift(), "source.art.vue", text);
    const embedded = names.findIndex((name) => name.startsWith("meta.embedded."));
    const scope = (embedded < 0 ? names : names.slice(0, embedded + 1)).join(" ");
    const last = own.at(-1);
    if (last?.[1] === scope) last[0] += text;
    else own.push([text, scope]);
  }
  return own.filter(([text, scope]) => scope !== "" || text.trim() !== "");
}

/** One VS Code window with an empty profile and only this extension; one list of looks per file. */
export async function lookThroughEditor(
  extension: string,
  workspace: string,
  files: { file: string; edits: ViteEdit[] }[],
): Promise<{ status: number; looks: EditorLook[][] }> {
  const code = process.env.CODE_EXE;
  assert.ok(code, "CODE_EXE names the VS Code to run");
  // VS Code's socket is in its profile, and its path must be short.
  const profile = mkdtempSync(path.join(tmpdir(), "vsc-"));
  try {
    const { publisher, name } = JSON.parse(
      readFileSync(path.join(extension, "package.json"), "utf8"),
    ) as { publisher: string; name: string };
    const plan = path.join(profile, "plan.json");
    const output = path.join(profile, "looks.json");
    writeFileSync(plan, JSON.stringify({ extension: `${publisher}.${name}`, files, output }));
    const args = [
      "--no-sandbox",
      "--disable-gpu-sandbox",
      "--disable-updates",
      "--disable-workspace-trust",
      "--skip-welcome",
      "--skip-release-notes",
      `--user-data-dir=${path.join(profile, "user")}`,
      `--extensions-dir=${path.join(profile, "extensions")}`,
      `--extensionDevelopmentPath=${extension}`,
      `--extensionTestsPath=${path.join(import.meta.dirname, "suite.cjs")}`,
      workspace,
    ];
    const env = { ...process.env, V1_MUSEA_EDITOR_PLAN: plan };
    delete (env as NodeJS.ProcessEnv).NODE_OPTIONS;
    delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
    const headless = process.platform === "linux" && !process.env.DISPLAY;
    const child = spawn(
      headless ? "xvfb-run" : code,
      headless ? ["--auto-servernum", code, ...args] : args,
      { env, stdio: ["ignore", "pipe", "pipe"], timeout: 180_000 },
    );
    const said: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => said.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => said.push(chunk));
    const status = await new Promise<number | null>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });
    assert.equal(status, 0, Buffer.concat(said).toString("utf8"));
    const report = JSON.parse(readFileSync(output, "utf8")) as {
      active: boolean;
      looks: EditorLook[][];
    };
    assert.equal(report.active, true);
    const looks = report.looks.map((seen) =>
      seen.map((look) => ({ ...look, tokens: artTokens(look.tokens) })),
    );
    return { status, looks };
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
