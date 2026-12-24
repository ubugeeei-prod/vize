// Committed form of the croquis consumption matrix: an index that depends only
// on `vize_croquis` itself (method + product set) and one shard per consuming
// crate holding resolved consumption and non-product imports. Raw grep counts
// also change when unrelated native symbols are added in the same crate; keep
// those diagnostics in the mandatory --check report and the --summary view.

import { repoRoot } from "./paths.ts";
import { formatTable } from "./markdown.ts";
import { byKey } from "./ordering.ts";
import type { Analysis } from "./croquis-analysis.ts";
import type { Products } from "./croquis-products.ts";
import { SUMMARY_COMMAND, groupByCrate, methodLines, productIdsOf } from "./croquis-render.ts";
import type { CrateGroup, ProductId } from "./croquis-render.ts";
import type { GeneratedFile } from "./artifact-set.ts";
import { ARTIFACT_REL, REGEN_COMMAND, SHARD_DIR_REL } from "./paths.ts";
import { rustPackageDirectory } from "../../../repository-layout.ts";

const CHECK_COMMAND = "node tools/support/compat/davinci/croquis-consumers.ts --check";

function header(extra: readonly string[] = []): string[] {
  const lines = [
    "<!-- GENERATED FILE — do not edit by hand.",
    `     Regenerate: ${REGEN_COMMAND}`,
    `     Verify:     ${CHECK_COMMAND}`,
    ...extra,
  ];
  lines[lines.length - 1] += " -->";
  return lines;
}

function tableOrNone(
  headers: readonly string[],
  aligns: readonly ("left" | "right")[],
  rows: readonly (readonly string[])[],
): string {
  return rows.length === 0 ? "_None._" : formatTable(headers, aligns, rows).trimEnd();
}

function renderIndex(
  products: Products,
  analysis: Analysis,
  productIds: readonly ProductId[],
): string {
  const lines = header([
    `     Totals:     ${SUMMARY_COMMAND}`,
    "     Generator:  tools/support/compat/davinci/croquis-consumers.ts",
  ]);
  lines.push("");
  lines.push("# Croquis consumption matrix");
  lines.push("");
  lines.push(
    "Which workspace crates consume the public analysis products of" +
      " `crates/vize_croquis`. Mechanizes the 2026-08-13 hand audit in" +
      " [semantic-engine.md](../semantic-engine.md#the-problem-measured) (Davinci P0-7).",
  );
  lines.push("");
  lines.push("## Layout");
  lines.push("");
  lines.push(
    "This page holds only what depends on `vize_croquis` itself: the resolution" +
      " method and the product set. Consumption facts are sharded one file per" +
      " consuming crate: that crate's resolved product sites and its non-product" +
      " `vize_croquis` imports. A crate with neither has no shard. Shards record" +
      " line-level facts, so they are not committed: each run writes them under" +
      " `artifacts/davinci-ledgers/croquis-consumption/<crate>.md`, CI uploads them" +
      ` in the \`davinci-generated-ledgers\` artifact, and a shard committed under` +
      ` \`${SHARD_DIR_REL}/\` is stale.`,
  );
  lines.push("");
  lines.push(
    "Cross-crate aggregates — per-product totals, the products with no external" +
      " consumer — and raw naive-grep disagreements are deliberately **not committed**:" +
      " unrelated same-named native symbols otherwise conflict on the same count." +
      " Every `--check` prints the fresh source-qualified summary, including exact" +
      " per-crate resolved/grep disagreements; print it separately with" +
      ` \`${SUMMARY_COMMAND}\`.` +
      " The staleness check (TS-12) byte-compares this page, every shard, and the" +
      " shard set itself (a leftover shard is stale).",
  );
  lines.push("");
  lines.push(...methodLines(products, analysis));
  lines.push("");
  lines.push("## Product set");
  lines.push("");
  lines.push(
    tableOrNone(
      ["product", "kind", "module"],
      ["left", "left", "left"],
      productIds.map((p) => [`\`${p.id}\``, p.kind, `\`${p.module}\``]),
    ),
  );
  lines.push("");
  return lines.join("\n");
}

function renderShard(crate: string, group: CrateGroup, productIds: readonly ProductId[]): string {
  const directory = rustPackageDirectory(repoRoot, crate);
  if (directory === undefined) throw new Error(`no Rust package is named ${crate}`);
  const lines = header();
  lines.push("");
  lines.push(`# Croquis consumption: \`${crate}\``);
  lines.push("");
  lines.push(
    `One shard of the [Croquis consumption matrix](../${ARTIFACT_REL.split("/").pop()}):` +
      ` resolved consumption and non-product imports in \`${directory}/src\`.` +
      " The method and product set live on that page; fresh naive-grep diagnostics" +
      " are printed by `--check` and `--summary`.",
  );
  lines.push("");
  lines.push("## Resolved product sites");
  lines.push("");
  lines.push(
    tableOrNone(
      ["product", "kind", "module", "files", "sites"],
      ["left", "left", "left", "right", "right"],
      productIds
        .filter((p) => group.resolved.has(p.id))
        .map((p) => {
          const row = group.resolved.get(p.id)!;
          return [
            `\`${p.id}\``,
            p.kind,
            `\`${p.module}\``,
            String(row.files.size),
            String(row.sites),
          ];
        }),
    ),
  );
  lines.push("");
  lines.push("## Non-product `vize_croquis` imports");
  lines.push("");
  lines.push(
    tableOrNone(
      ["item", "files", "sites"],
      ["left", "right", "right"],
      [...group.nonProduct.keys()].sort(byKey).map((item) => {
        const row = group.nonProduct.get(item)!;
        return [`\`${item}\``, String(row.files.size), String(row.sites)];
      }),
    ),
  );
  lines.push("");
  return lines.join("\n");
}

/** Every committed file of the matrix: the index plus one shard per consuming crate. */
export function renderCroquisArtifacts(products: Products, analysis: Analysis): GeneratedFile[] {
  const productIds = productIdsOf(products);
  const files = [{ relPath: ARTIFACT_REL, text: renderIndex(products, analysis, productIds) }];
  const byCrate = groupByCrate(analysis);
  for (const crate of [...byCrate.keys()].sort(byKey)) {
    const group = byCrate.get(crate)!;
    const hasFacts = group.resolved.size > 0 || group.nonProduct.size > 0;
    if (!hasFacts) continue;
    files.push({
      relPath: `${SHARD_DIR_REL}/${crate}.md`,
      text: renderShard(crate, group, productIds),
    });
  }
  return files;
}
