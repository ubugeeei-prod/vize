/** Extract complete, named modules from authored Markdown without replacing their contents. */
import assert from "node:assert/strict";

/** Exact displayed source and its authored location. */
export interface MarkdownRecipe {
  /** Module basename copied to the isolated consumer. */
  readonly filename: string;
  /** Original one-based Markdown line of the first source line. */
  readonly line: number;
  /** Complete displayed TypeScript module bytes. */
  readonly source: string;
}

/** Every TypeScript fence must name one unique, traversal-free module. */
export function markdownRecipes(markdown: string): readonly MarkdownRecipe[] {
  const recipes: MarkdownRecipe[] = [];
  const names = new Set<string>();
  for (const match of markdown.matchAll(/^```(ts|typescript)([^\n]*)\n([\s\S]*?)^```[ \t]*$/gmu)) {
    const metadata = /^\s+filename="([a-z0-9][a-z0-9.-]*\.ts)"\s*$/u.exec(match[2]!);
    assert.ok(metadata, "Every TypeScript recipe must declare a complete filename");
    const filename = metadata[1]!;
    assert.ok(
      !filename.includes("..") && !names.has(filename),
      `Invalid or duplicate recipe: ${filename}`,
    );
    names.add(filename);
    assert.ok(match[3]!.trim(), `Empty recipe: ${filename}`);
    recipes.push({
      filename,
      line: markdown.slice(0, match.index).split("\n").length + 1,
      source: match[3]!,
    });
  }
  const starts = [...markdown.matchAll(/^[ \t]*(?:`{3,}|~{3,})(?:ts|typescript)(?:[ \t]|$)/gmu)];
  assert.equal(
    recipes.length,
    starts.length,
    "Every displayed TypeScript fence must use the admitted complete-module shape",
  );
  assert.ok(recipes.length, "At least one complete TypeScript recipe is required");
  return recipes;
}
