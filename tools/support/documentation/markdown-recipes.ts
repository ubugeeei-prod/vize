/** Extract complete, named modules from authored Markdown without replacing their contents. */
import assert from "node:assert/strict";

/** Exact displayed source and its authored location. */
export interface MarkdownRecipe {
  /** Module basename copied to the isolated consumer. */
  readonly filename: string;
  /** Original one-based Markdown line of the first source line. */
  readonly line: number;
  /** Complete displayed source bytes. */
  readonly source: string;
}

function fencedModules(markdown: string, language: "ts" | "vue"): readonly MarkdownRecipe[] {
  const recipes: MarkdownRecipe[] = [];
  const names = new Set<string>();
  const fenceLanguage = language === "ts" ? "(?:ts|typescript)" : "vue";
  const fence = new RegExp(`^\`\`\`${fenceLanguage}([^\\n]*)\\n([\\s\\S]*?)^\`\`\`[ \\t]*$`, "gmu");
  for (const match of markdown.matchAll(fence)) {
    const metadata = new RegExp(
      `^\\s+filename="([a-z0-9][a-z0-9.-]*\\.${language})"\\s*$`,
      "u",
    ).exec(match[1]!);
    assert.ok(metadata, "Every recipe must declare a complete filename");
    const filename = metadata[1]!;
    assert.ok(
      !filename.includes("..") && !names.has(filename),
      `Invalid or duplicate recipe: ${filename}`,
    );
    names.add(filename);
    assert.ok(match[2]!.trim(), `Empty recipe: ${filename}`);
    recipes.push({
      filename,
      line: markdown.slice(0, match.index).split("\n").length + 1,
      source: match[2]!,
    });
  }
  const starts = [
    ...markdown.matchAll(new RegExp(`^[ \\t]*(?:\`{3,}|~{3,})${fenceLanguage}(?:[ \\t]|$)`, "gmu")),
  ];
  assert.equal(
    recipes.length,
    starts.length,
    "Every displayed source fence must use the admitted complete-module shape",
  );
  assert.ok(recipes.length, "At least one complete source recipe is required");
  return recipes;
}

/** Every TypeScript fence must name one unique, traversal-free module. */
export function markdownRecipes(markdown: string): readonly MarkdownRecipe[] {
  return fencedModules(markdown, "ts");
}

/** Every Vue fence must name one unique, traversal-free real SFC. */
export function markdownVueRecipes(markdown: string): readonly MarkdownRecipe[] {
  return fencedModules(markdown, "vue");
}
