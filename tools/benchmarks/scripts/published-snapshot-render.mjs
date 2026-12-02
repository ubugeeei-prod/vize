import {
  diagnosticMismatch,
  diagnosticMismatchNote,
  mismatchCell,
  publishedRatio,
} from "./benchmark-comparability.ts";
import { formatMs, renderDocument } from "./compare-tools.mjs";
import { formatSpeedup, getVariant, renderEngineClassSections } from "./compare-tools-report.mjs";
import { SNAPSHOT_LOCALES, SURFACE_ORDER, surfaceLabel } from "./published-snapshot-locales.mjs";
import { diagnosticText } from "./published-snapshot-diagnostics.mjs";
import { renderProvenanceLines } from "./benchmark-provenance.mjs";
import { ENGINE_CLASS_LABELS } from "./typecheck-mapper-hosts.ts";
import { VITE_DEV_STEPS } from "./compare-tools-vite-dev.ts";

export const RESULT_PATH = "tools/benchmarks/results/tool-benchmark-latest.json";
const REPOSITORY = "https://github.com/ubugeeei-prod/vize";

export function table(headers, rows) {
  return [headers, headers.map(() => "---"), ...rows]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");
}

export function provenance(data, locale) {
  const t = SNAPSHOT_LOCALES[locale];
  return [
    t.source,
    table(
      [t.metadata[0], t.metadata[1], t.metadata[2], t.metadata[3]],
      [
        [
          `\`${data.runner.label}\` (${data.runner.cpuCount} CPU)`,
          data.generatedAt,
          data.settings.runs,
          data.settings.warmups,
        ],
      ],
    ),
    `[Actions](${data.commit.runUrl}) · [${data.commit.sha.slice(0, 12)}](${REPOSITORY}/commit/${data.commit.sha}) · [JSON](${REPOSITORY}/blob/main/${RESULT_PATH})`,
  ].join("\n\n");
}

export const provenanceDetails = (data, locale) => renderProvenanceLines(data, locale).join("\n");

export function summaryTable(data, locale, ids = SURFACE_ORDER) {
  return [
    table(
      SNAPSHOT_LOCALES[locale].columns,
      ids.flatMap((id) => {
        const s = data.surfaces.find((surface) => surface.id === id);
        if (!s) return [];
        const baseline = getVariant(s, s.speedupBaselineId ?? s.baselineId);
        const single = getVariant(s, s.vizeSingleId);
        const max = getVariant(s, s.vizeMaxId);
        return [
          [
            surfaceLabel(s, locale),
            s.files.toLocaleString("en-US"),
            baseline?.label ?? "n/a",
            formatMs(baseline?.medianMs),
            single ? formatMs(single.medianMs) : "n/a",
            formatMs(max.medianMs),
            diagnosticMismatch(s)
              ? mismatchCell(s, locale)
              : publishedRatio(s) == null
                ? "n/a"
                : `**${formatSpeedup(publishedRatio(s))}**`,
          ],
        ];
      }),
    ),
    ...data.surfaces
      .filter((s) => ids.includes(s.id) && diagnosticMismatch(s))
      .map((s) => diagnosticMismatchNote(s, locale)),
  ].join("\n\n");
}

const formatKb = (kb) =>
  Number.isFinite(kb) ? `${Math.round(kb / 1024).toLocaleString("en-US")} MB` : "n/a";

/** The fastest gated setting of each type-check tool, named, with cold, CPU and peak RSS beside it. */
export function typecheckTable(surface) {
  const baseline = getVariant(surface, surface.baselineId);
  const best = new Map();
  for (const variant of surface.variants) {
    const tool = variant.tool ?? variant.label;
    if (!best.has(tool) || variant.medianMs < best.get(tool).medianMs) best.set(tool, variant);
  }
  const rows = [...best].map(([tool, variant]) => [
    tool,
    variant.setting ?? "n/a",
    ENGINE_CLASS_LABELS[surface.engineClasses?.[variant.id]] ?? "n/a",
    formatMs(variant.coldMs),
    formatMs(variant.medianMs),
    formatMs(variant.cpuMedianMs),
    formatKb(variant.rssMedianKb),
    diagnosticMismatch(surface)
      ? `${variant.correctness.diagnosticCount} / ${variant.correctness.status}`
      : baseline
        ? formatSpeedup(baseline.medianMs / variant.medianMs).replace("x", "×")
        : "n/a",
  ]);
  return [
    `Type-check rows on the ${surface.files.toLocaleString("en-US")}-SFC corpus: each tool at its fastest measured setting (the full checker-count matrix is in the snapshot). Each row reports every planted diagnostic before it is timed. Warm is the median of the measured runs, Cold is the row's first timed run, CPU is user+sys time of the whole process tree (mapper processes included), and Peak RSS is the largest single process.`,
    diagnosticMismatchNote(surface),
    table(
      [
        "Checker",
        "Setting",
        "Engine",
        "Cold",
        "Warm",
        "CPU",
        "Peak RSS",
        diagnosticMismatch(surface) ? "Diagnostics / exit status" : "vs vue-tsc",
      ],
      rows,
    ),
  ].join("\n\n");
}

const VITE_DEV_IDS = VITE_DEV_STEPS.map((step) => step.id);

function versusBaseline(ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0) return "n/a";
  const factor = (ratio >= 1 ? ratio : 1 / ratio).toFixed(1);
  if (factor === "1.0") return "about even";
  return ratio >= 1 ? `${factor}× faster` : `${factor}× slower`;
}

/** Every dev-server step with both sides, including the steps where Vize is slower. */
export function viteDevTable(data) {
  const surfaces = VITE_DEV_IDS.map((id) => data.surfaces.find((surface) => surface.id === id));
  if (surfaces.every((s) => !s)) return "";
  const rows = surfaces.map((s) => [
    s.label.replace(/^Vite dev: (.)/u, (_, first) => first.toUpperCase()),
    formatMs(getVariant(s, s.baselineId).medianMs),
    formatMs(getVariant(s, s.vizeMaxId).medianMs),
    versusBaseline(s.primarySpeedup),
  ]);
  const typeEdit = surfaces.at(-1);
  const carrying = (id) => {
    const counts = typeEdit.outputsCarryingEdit[id];
    return `${getVariant(typeEdit, id).label} ${counts.client.toLocaleString("en-US")} / ${counts.ssr.toLocaleString("en-US")}`;
  };
  const outputs = typeEdit.outputsCarryingEdit[typeEdit.vizeMaxId].outputs.toLocaleString("en-US");
  return [
    `Vite dev server rows: ${data.input.viteDevComponentCount.toLocaleString("en-US")} components, each importing its props type from a module that extends a type re-exported by a ${data.input.viteDevBarrelModules.toLocaleString("en-US")}-module star barrel, with \`client\`, \`ssr\` and a component-free \`worker\` environment. Every run starts a fresh dev server per compiler in its own process with empty caches. First load requests every module in \`client\`, then in \`ssr\`. An edit's hot-update hooks are the compiler plugin's \`hotUpdate\`/\`handleHotUpdate\` time over all environments; "served" requests every affected module again in both environments.`,
    table(["Step", "@vitejs/plugin-vue", "Vize", "Vize vs plugin-vue"], rows),
    `Outputs carrying the shared type edit, \`client\` / \`ssr\` of ${outputs} (fewest over the measured runs): ${carrying(typeEdit.baselineId)}; ${carrying(typeEdit.vizeMaxId)}.`,
  ].join("\n\n");
}

export function readmeSection(data) {
  const nuxt = data.surfaces.find((surface) => surface.id === "nuxt");
  const tools = {
    compile: "@vue/compiler-sfc",
    lint: "eslint-plugin-vue",
    fmt: "Prettier",
    check: "vue-tsc",
    vite: "@vitejs/plugin-vue",
    nuxt: "Nuxt compiler",
  };
  const rows = Object.entries(tools).map(([id, tool]) => {
    const s = data.surfaces.find((surface) => surface.id === id);
    return [
      surfaceLabel(s, "en"),
      s.files.toLocaleString("en-US"),
      tool,
      formatMs(getVariant(s, s.speedupBaselineId).medianMs),
      formatMs(getVariant(s, s.vizeMaxId).medianMs),
      diagnosticMismatch(s)
        ? mismatchCell(s)
        : `**${formatSpeedup(publishedRatio(s)).replace("x", "×")}**`,
    ];
  });
  return [
    "## Benchmarks",
    provenance(data, "en"),
    table(["Surface", "Files", "Existing tool", "Existing", "Vize", "Speedup"], rows),
    ...(data.surfaces.some((s) => s.id === "vite-dev-start") ? [viteDevTable(data)] : []),
    typecheckTable(data.surfaces.find((surface) => surface.id === "check")),
    SNAPSHOT_LOCALES.en.note,
    `Nuxt measures the entire build pipeline, not isolated SFC compilation. Most build work is shared by both variants. Its ratio is ${formatSpeedup(nuxt.primarySpeedup)}; a ratio below 1 means Vize was slower in this run.`,
    "See the [Blacksmith benchmark snapshot](https://vizejs.dev/architecture/performance-blacksmith) for per-variant timings, diagnostic counts, rejected measurements and methodology.",
    provenanceDetails(data, "en"),
  ].join("\n\n");
}

export function snapshotPage(data, locale) {
  const t = SNAPSHOT_LOCALES[locale];
  if (locale === "en") {
    // Keep the detailed benchmark report's provenance, methods and raw samples.
    return renderDocument(data).replace("## Latest Result", `${t.note}\n\n## Latest Result`);
  }
  const lines = [
    "---",
    `title: ${t.title}`,
    "---",
    "",
    ...(locale === "ja"
      ? [
          "<!-- Reviewed translation; source: architecture/performance-blacksmith.md; scope: complete document -->",
          "",
        ]
      : []),
    `# ${t.title}`,
    "",
    "<!-- Generated by tools/benchmarks/scripts/publish-snapshot.mjs. -->",
    "",
    provenance(data, locale),
    "",
    summaryTable(data, locale),
    "",
    t.note,
    "",
    `[${t.full}](/architecture/performance-blacksmith)`,
    "",
    provenanceDetails(data, locale),
    "",
    `## ${t.diagnostics}`,
    "",
    ...renderEngineClassSections(data.surfaces, formatMs, diagnosticText(locale)),
    `## ${t.details}`,
    "",
  ];
  for (const surface of data.surfaces) {
    lines.push(
      `### ${surfaceLabel(surface, locale)}`,
      "",
      table(
        diagnosticText(locale).sampleColumns,
        surface.variants.map((variant) => [
          variant.label,
          variant.medianMs,
          variant.runs.join(", "),
        ]),
      ),
      "",
    );
  }
  return `${lines.join("\n")}\n`;
}

export function environmentSection(data, locale) {
  const t = SNAPSHOT_LOCALES[locale];
  const s = data.surfaces.find((surface) => surface.id === "compile");
  const pairs = [
    ["1T", s.baselineId, s.vizeSingleId],
    ["workers / max", "vue-compiler-sfc-workers", s.vizeMaxId],
    ["1T / max", s.baselineId, s.vizeMaxId],
  ];
  const rows = pairs.map(([label, baseline, vize]) => {
    const a = getVariant(s, baseline).medianMs;
    const b = getVariant(s, vize).medianMs;
    return [label, formatMs(a), formatMs(b), `**${(a / b).toFixed(1)}x**`];
  });
  return [
    `## ${t.environment}`,
    provenance(data, locale),
    t.history,
    `## ${t.compile}`,
    `${t.columns[1]}: **${s.files.toLocaleString("en-US")}** (${s.bytes.toLocaleString("en-US")} bytes).`,
    table(["", "@vue/compiler-sfc", "Vize", t.columns[6]], rows),
    `[${t.full}](./performance-blacksmith.md)`,
    provenanceDetails(data, locale),
  ].join("\n\n");
}

export function typecheckSection(data, locale) {
  const t = SNAPSHOT_LOCALES[locale];
  return [
    `## ${t.typecheck}`,
    provenance(data, locale),
    summaryTable(data, locale, ["check", "large-check"]),
    t.note,
    `[${t.full}](./performance-blacksmith.md)`,
    t.profile,
  ].join("\n\n");
}

export function viteSection(data, locale) {
  const t = SNAPSHOT_LOCALES[locale];
  const s = data.surfaces.find((surface) => surface.id === "vite");
  return [
    `## ${t.vite}`,
    provenance(data, locale),
    `${t.columns[1]}: **${s.files.toLocaleString("en-US")}**.`,
    table(
      ["", "@vitejs/plugin-vue", "@vizejs/vite-plugin", t.columns[6]],
      [
        [
          surfaceLabel(s, locale),
          formatMs(getVariant(s, s.baselineId).medianMs),
          formatMs(getVariant(s, s.vizeMaxId).medianMs),
          `**${s.primarySpeedup.toFixed(1)}x**`,
        ],
        // Dev-server steps, each ranked the same way; below 1 means Vize was slower.
        ...VITE_DEV_IDS.filter((id) => data.surfaces.some((surface) => surface.id === id)).map(
          (id) => {
            const dev = data.surfaces.find((surface) => surface.id === id);
            return [
              surfaceLabel(dev, locale),
              formatMs(getVariant(dev, dev.baselineId).medianMs),
              formatMs(getVariant(dev, dev.vizeMaxId).medianMs),
              formatSpeedup(dev.primarySpeedup),
            ];
          },
        ),
      ],
    ),
    `[${t.full}](./performance-blacksmith.md)`,
  ].join("\n\n");
}
