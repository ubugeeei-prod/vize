import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import { Runtime } from "./vite-source-pair-runtime.ts";
import { hash, write, type Row } from "./vite-source-pair-data.ts";

export const BASE = "65a280aca9684d4577ad04ef75da8da05ad235ff";
export const HEAD = "b0d8e9a104bdfa8954766824728a34b902d9200d";
export class Preparation {
  readonly runtime: Runtime;
  readonly commands: Row[] = [];
  readonly output: string;
  readonly workspace: string;
  constructor(output: string, workspace: string) {
    this.output = output;
    this.workspace = workspace;
    this.runtime = new Runtime(path.join(output, "prepare-processes"), 75, 45 * 60_000);
    this.save(false);
  }
  save(complete: boolean): void {
    write(path.join(this.output, "prepare-status.json"), {
      base: BASE,
      head: HEAD,
      complete,
      commands: this.commands,
      processes: this.runtime.rows,
    });
  }
  async run(
    program: string,
    args: string[],
    cwd: string,
    name: string,
    extra: NodeJS.ProcessEnv = {},
  ): Promise<string> {
    const tag = String(this.commands.length).padStart(4, "0") + "-" + name;
    const command: Row = { program, args, cwd, name: tag, startedUTC: new Date().toISOString() };
    this.commands.push(command);
    this.save(false);
    try {
      const result = await this.runtime.run([program, ...args], cwd, tag, extra, false);
      command.status = result.metrics.exitCode;
      return result.stdout.trim();
    } catch (error: unknown) {
      command.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      command.finishedUTC = new Date().toISOString();
      this.save(false);
    }
  }
  async git(args: string[], cwd = this.workspace): Promise<string> {
    return this.run(
      "git",
      args,
      cwd,
      "git-" + createHash("sha256").update(args.join("\0")).digest("hex").slice(0, 12),
    );
  }
}
export function environment(name: string): string {
  const value = process.env[name];
  assert.ok(value, "missing environment: " + name);
  return value;
}
export async function hmrOracleOwners(
  preparation: Preparation,
  headRoot: string,
): Promise<Record<string, string>> {
  const owners = [
    "npm/builder/vite/src/compile-targets.ts",
    "npm/builder/vite/src/plugin/hmr.ts",
    "npm/builder/vite/src/plugin/sfc-module.ts",
    "npm/builder/vite/src/utils/index.ts",
    "npm/builder/vite/src/hmr.ts",
    "crates/vize_atelier_sfc/src/vite_plugin/hmr.rs",
  ];
  assert.equal(
    await preparation.git(["diff", "--name-only", BASE, HEAD, "--", ...owners]),
    "",
    "phase oracle owners must remain identical across product refs",
  );
  return Object.fromEntries(owners.map((file) => [file, hash(path.join(headRoot, file))]));
}
