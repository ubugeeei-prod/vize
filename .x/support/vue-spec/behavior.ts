import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { pklComment, pklName, pklString } from "../pkl-text.ts";
import {
  type BehaviorCase,
  installDom,
  loadRuntime,
  type Moment,
  type Target,
} from "./behavior-run.ts";
import { SOURCE_NOTE } from "./files.ts";
import { RELEASES } from "./releases.ts";

const TARGETS: readonly Target[] = ["vapor", "vdom", "ssr"];

interface Topic {
  readonly cases: readonly BehaviorCase[];
}

interface Result {
  /** The answer that Vapor and the virtual DOM share, or one answer for each. */
  readonly moments?: readonly Moment[];
  readonly vapor?: readonly Moment[];
  readonly vdom?: readonly Moment[];
  /** The HTML of the server, when the browser does not show that at the start. */
  readonly ssr?: string;
}

function toResult({ vapor, vdom, ssr }: Partial<Record<Target, Moment[]>>): Result {
  const browsers = [vapor, vdom].filter((moments) => moments !== undefined);
  const agree = new Set(browsers.map((moments) => JSON.stringify(moments))).size < 2;
  const html = ssr?.[0]!.html;
  const known = browsers.every(([start]) => start!.html === html);
  return {
    ...(agree ? { moments: browsers[0]! } : { vapor, vdom }),
    ...(html === undefined || known ? {} : { ssr: html }),
  };
}

function writeText(name: string, value: string, indent: number): string {
  const pad = " ".repeat(indent);
  const literal = pklString(value, indent + 2);
  return literal.includes("\n")
    ? `${pad}${name} =\n${pad}  ${literal}`
    : `${pad}${name} = ${literal}`;
}

function writeResult(id: string, item: BehaviorCase, result: Result, replace: boolean): string[] {
  const lines = [`  ${id} ${replace ? "= new Dynamic " : ""}{`];
  for (const name of ["moments", "vapor", "vdom"] as const) {
    if (!result[name]) continue;
    lines.push(`    ${name} {`);
    for (const [index, { html, log, warnings }] of result[name].entries()) {
      lines.push("      new {");
      if (index > 0) lines.push(writeText("after", item.steps![index - 1]!, 8));
      lines.push(writeText("html", html, 8));
      for (const [key, values] of Object.entries({ log, warnings })) {
        if (values.length === 0) continue;
        const written = values.map((value) => `          ${pklString(value, 10)}`);
        lines.push(`        ${key} {`, ...written, "        }");
      }
      lines.push("      }");
    }
    lines.push("    }");
  }
  if (result.ssr !== undefined) lines.push(writeText("ssr", result.ssr, 4));
  return [...lines, "  }"];
}

/** Every results file of the behavior spec and its content, by path. */
export async function behaviorResults(
  root: string,
  topics: Record<string, Topic>,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vue-behavior-"));
  let before: { readonly line: string; readonly results: Map<string, Result> } | undefined;
  installDom(root);
  try {
    for (const release of RELEASES) {
      const vue = await loadRuntime(root, release);
      const home = path.join(directory, release.line);
      const results = new Map<string, Result>();
      files.set(
        `vue-${release.line}/release.pkl`,
        `${SOURCE_NOTE}/// The exact release the results of Vue ${release.line} come from.\nvue = ${pklString(vue.version, 0)}\n`,
      );
      for (const [file, { cases }] of Object.entries(topics)) {
        const blocks: string[] = [];
        for (const item of cases) {
          const answers: Partial<Record<Target, Moment[]>> = {};
          for (const target of item.targets ?? TARGETS) {
            if (target === "vapor" && !release.vapor) continue;
            answers[target] = await vue.run(target, item, home);
          }
          const result = toResult(answers);
          results.set(item.id, result);
          const known = before?.results.get(item.id);
          if (JSON.stringify(result) === JSON.stringify(known)) continue;
          blocks.push(
            [
              ...pklComment(item.name, 2),
              ...writeResult(pklName(item.id), item, result, known !== undefined),
            ].join("\n"),
          );
        }
        const head = before
          ? `amends "../../vue-${before.line}/${file}"\n`
          : `amends "../../Results.pkl"\n\ntopic = import("../../cases/${file}")\n`;
        const body = blocks.length > 0 ? `\nresults {\n${blocks.join("\n\n")}\n}\n` : "";
        files.set(`vue-${release.line}/${file}`, `${SOURCE_NOTE}${head}${body}`);
      }
      before = { line: release.line, results };
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
  return files;
}
