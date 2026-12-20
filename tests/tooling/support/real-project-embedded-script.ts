import assert from "node:assert/strict";
import {
  semanticLineTimeoutMs,
  sha256,
  tokenizeSemanticSource,
} from "./syntax-semantic-divergence.ts";
import type { TextMateGrammar } from "./vue-textmate.ts";

// Vize contributes the Vue shell, not a standalone JS/TS grammar. Seed only
// the opening tag so line offsets, token counts and hashes cover raw input.
export function auditEmbeddedScript(
  grammar: TextMateGrammar,
  file: string,
  source: string,
  checkDeadline: () => void,
) {
  assert.match(file, /\.(?:js|ts)$/u);
  assert.ok(source.trim().length > 0, file + " is empty");
  const lang = file.endsWith(".ts") ? "ts" : "js";
  const scope = "meta.embedded.block." + (lang === "ts" ? "typescript" : "javascript");
  checkDeadline();
  const opening = grammar.tokenizeLine('<script lang="' + lang + '">', null, semanticLineTimeoutMs);
  checkDeadline();
  assert.ok(!opening.stoppedEarly && opening.ruleStack != null, file + " failed to open script");
  const embedded: TextMateGrammar = {
    tokenizeLine(line, previous, limit) {
      const result = grammar.tokenizeLine(line, previous ?? opening.ruleStack, limit);
      assert.ok(result.ruleStack != null, file + " lost script grammar state");
      for (const token of result.tokens) {
        if (token.startIndex >= line.length) continue;
        assert.ok(token.scopes.includes(scope), file + " lost " + scope);
      }
      return result;
    },
  };
  const { lineCount, tokenCount, tokenSha256 } = tokenizeSemanticSource(
    embedded,
    source,
    "source.vue",
    file,
    checkDeadline,
  );
  return { file, scope, sourceSha256: sha256(source), lineCount, tokenCount, tokenSha256 };
}
