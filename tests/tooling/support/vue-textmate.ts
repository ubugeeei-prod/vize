import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { IRawGrammar } from "vscode-textmate";

import {
  onigurumaModulePath,
  onigurumaWasmPath,
  textmateDependencyVersions,
  textmateModulePath,
} from "./textmate-deps.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export type TextMateToken = {
  endIndex: number;
  line: string;
  scopes: string[];
  startIndex: number;
  text: string;
};

export type TextMateGrammar = {
  tokenizeLine(
    lineText: string,
    prevState: unknown,
    timeLimit?: number,
  ): {
    ruleStack: unknown;
    stoppedEarly?: boolean;
    tokens: Array<{ endIndex: number; scopes: string[]; startIndex: number }>;
  };
};

/** A loaded grammar, which also yields each token's language id. */
export type TextMateLanguageGrammar = TextMateGrammar & {
  /** Binary tokens: `[startIndex, metadata, …]`; the low 8 metadata bits are the language id. */
  tokenizeLine2(lineText: string, prevState: unknown): { ruleStack: unknown; tokens: Uint32Array };
};

export type TextMateGrammarEvidence = {
  configuredGrammarSha256: string;
  dependencyVersions: typeof textmateDependencyVersions;
  requestedScopes: string[];
  rootScope: string;
};

function readJson<T>(relativePath: string): T {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8")) as T;
}

/**
 * Load the exact Vue and Art Vue TextMate grammars shipped by the VS Code extension.
 * `embeddedLanguages` maps scope names to numeric language ids, as VS Code passes a
 * grammar contribution's `embeddedLanguages`; the root grammar is language 1.
 */
export async function loadVueTextMateGrammar(
  scopeName = "source.vue",
  embeddedLanguages?: Record<string, number>,
) {
  const [textmateNamespace, onigurumaNamespace] = await Promise.all([
    import(pathToFileURL(textmateModulePath).href),
    import(pathToFileURL(onigurumaModulePath).href),
  ]);
  const textmate = textmateNamespace.default as unknown as typeof import("vscode-textmate");
  const oniguruma = onigurumaNamespace.default as unknown as typeof import("vscode-oniguruma");
  const wasm = fs.readFileSync(onigurumaWasmPath);
  await oniguruma.loadWASM(new Uint8Array(wasm));
  const grammars = new Map<string, IRawGrammar>();
  grammars.set(
    "source.js.regexp",
    readJson("tests/tooling/fixtures/javascript-regexp.tmLanguage.json"),
  );
  grammars.set("source.sassdoc", readJson("tests/tooling/fixtures/sassdoc.tmLanguage.json"));
  grammars.set(
    "source.vue",
    readJson("language_tools/editors/vscode/syntaxes/vue.tmLanguage.json"),
  );
  grammars.set(
    "source.vue.pattern",
    readJson("language_tools/editors/vscode/syntaxes/vue-pattern.tmLanguage.json"),
  );
  grammars.set(
    "source.vue.script",
    readJson("language_tools/editors/vscode/syntaxes/vue-script.tmLanguage.json"),
  );
  grammars.set(
    "source.art-vue",
    readJson("language_tools/editors/vscode/syntaxes/art-vue.tmLanguage.json"),
  );
  const configuredGrammarSha256 = createHash("sha256")
    .update(
      JSON.stringify([...grammars.entries()].sort(([left], [right]) => left.localeCompare(right))),
    )
    .digest("hex");
  const requestedScopes = new Set<string>();
  if (!grammars.has(scopeName)) {
    throw new Error(`unresolved TextMate grammar scope: ${scopeName}`);
  }

  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner(patterns: Array<string | RegExp>) {
        return new oniguruma.OnigScanner(patterns.map(String));
      },
      createOnigString(value: string) {
        return new oniguruma.OnigString(value);
      },
    }),
    async loadGrammar(requestedScopeName: string) {
      requestedScopes.add(requestedScopeName);
      const loaded = grammars.get(requestedScopeName);
      return loaded ?? fallbackGrammar(requestedScopeName);
    },
  });

  let grammar: TextMateLanguageGrammar;
  try {
    const loaded = (await (embeddedLanguages == null
      ? registry.loadGrammar(scopeName)
      : registry.loadGrammarWithConfiguration(scopeName, 1, {
          embeddedLanguages,
        }))) as TextMateLanguageGrammar | null;
    assert.ok(loaded, `failed to load TextMate grammar ${scopeName}`);
    grammar = loaded;
  } catch (error) {
    registry.dispose();
    throw error;
  }
  return {
    getEvidence: (): TextMateGrammarEvidence => ({
      configuredGrammarSha256,
      dependencyVersions: textmateDependencyVersions,
      requestedScopes: [...requestedScopes].sort(),
      rootScope: scopeName,
    }),
    grammar,
    registry,
  };
}

function fallbackGrammar(scopeName: string): IRawGrammar {
  const embeddedScope = `meta.embedded.${scopeName.replaceAll(/[^a-z0-9]+/giu, "-")}`;
  return {
    repository: { $base: { patterns: [] }, $self: { patterns: [] } },
    scopeName,
    patterns: [
      { match: "[A-Za-z_$][\\w$]*", name: embeddedScope },
      { match: "\\s+", name: embeddedScope },
      {
        match: ".",
        name: embeddedScope,
      },
    ],
  };
}

export function tokenizeLines(grammar: TextMateGrammar, lines: string[]): TextMateToken[] {
  let ruleStack: unknown = null;
  const tokens: TextMateToken[] = [];

  for (const line of lines) {
    const result = grammar.tokenizeLine(line, ruleStack);
    tokens.push(
      ...result.tokens.map((token) => ({
        endIndex: token.endIndex,
        line,
        scopes: token.scopes,
        startIndex: token.startIndex,
        text: line.slice(token.startIndex, token.endIndex),
      })),
    );
    ruleStack = result.ruleStack;
  }

  return tokens;
}

/**
 * Tokenize one real SFC with strict range and per-line time-limit checks.
 * TextMate may include a one-character newline sentinel at the end of a line,
 * so the terminal bound accepts either the authored length or length + 1.
 */
export function auditTextMateSource(
  grammar: TextMateGrammar,
  source: string,
  rootScope: string,
  label: string,
): { lineCount: number; sha256: string; tokenCount: number } {
  const lines = source.split("\n");
  let ruleStack: unknown = null;
  let tokenCount = 0;
  let nonRootTokenCount = 0;
  const digest = createHash("sha256");

  for (const [lineIndex, line] of lines.entries()) {
    const result = grammar.tokenizeLine(line, ruleStack, 250);
    if (result.stoppedEarly) {
      throw new Error(`${label}:${lineIndex + 1}: TextMate tokenization exceeded 250ms`);
    }
    if (result.tokens.length === 0) {
      throw new Error(`${label}:${lineIndex + 1}: TextMate returned no tokens`);
    }

    let end = 0;
    for (const [tokenIndex, token] of result.tokens.entries()) {
      if (!Number.isSafeInteger(token.startIndex) || !Number.isSafeInteger(token.endIndex)) {
        throw new Error(`${label}:${lineIndex + 1}: token ${tokenIndex} has non-integer bounds`);
      }
      if (token.startIndex !== end || token.endIndex <= token.startIndex) {
        throw new Error(
          `${label}:${lineIndex + 1}: token ${tokenIndex} is not a contiguous positive span (${token.startIndex}..${token.endIndex}, expected ${end})`,
        );
      }
      if (token.endIndex > line.length + 1) {
        throw new Error(
          `${label}:${lineIndex + 1}: token ${tokenIndex} exceeds the line (${token.endIndex} > ${line.length + 1})`,
        );
      }
      if (token.scopes[0] !== rootScope) {
        throw new Error(
          `${label}:${lineIndex + 1}: token ${tokenIndex} lost root scope ${rootScope}`,
        );
      }
      if (token.scopes.some((scope) => scope !== rootScope)) nonRootTokenCount += 1;
      digest.update(
        `${JSON.stringify([lineIndex, token.startIndex, token.endIndex, token.scopes])}\n`,
      );
      end = token.endIndex;
      tokenCount += 1;
    }
    if (end !== line.length && end !== line.length + 1) {
      throw new Error(`${label}:${lineIndex + 1}: TextMate stopped at ${end}/${line.length}`);
    }
    ruleStack = result.ruleStack;
  }

  if (source.trim().length > 0 && nonRootTokenCount === 0) {
    throw new Error(`${label}: non-empty Vue source produced only the root scope`);
  }
  return { lineCount: lines.length, sha256: digest.digest("hex"), tokenCount };
}
