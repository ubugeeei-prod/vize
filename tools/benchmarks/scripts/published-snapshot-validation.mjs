import { VITE_DEV_STEPS } from "./compare-tools-vite-dev.ts";
import { rerenderData } from "./render-results.mjs";

const REQUIRED_SURFACES = [
  "compile",
  "large-compile",
  "large-check",
  "lint",
  "fmt",
  "check",
  "vite",
  ...VITE_DEV_STEPS.map((step) => step.id),
  "nuxt",
];
const HASH = /^[a-f0-9]{64}$/u;
const PLANTS = ["script", "templateProp", "templateEvent", "componentProp"];

function requireValue(condition, message) {
  if (!condition) throw new Error(`benchmark publication: ${message}`);
}

function median(runs) {
  const sorted = [...runs].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Number(
    (sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2).toFixed(3),
  );
}

/** Validate recorded work and provenance without manufacturing replacement measurements. */
/** Smaller type-check sizes, smallest first, ending at the published size. */
function validateTypecheckScaling(input) {
  const scaling = input.typecheckScaling;
  if (scaling === undefined) return;
  requireValue(Array.isArray(scaling) && scaling.length >= 2, "invalid type-check scaling series");
  scaling.forEach((point, index) => {
    requireValue(
      point?.id === "check" &&
        Number.isInteger(point.files) &&
        point.files > 0 &&
        (index === 0 || point.files > scaling[index - 1].files),
      "invalid type-check scaling size order",
    );
    for (const variant of point.variants ?? [])
      requireValue(
        Array.isArray(variant.runs) &&
          variant.runs.length === input.settings?.runs &&
          variant.runs.every((ms) => Number.isFinite(ms) && ms > 0) &&
          variant.medianMs === median(variant.runs),
        `invalid type-check scaling ${point.files}/${variant.id} samples`,
      );
  });
  requireValue(
    scaling.at(-1).files === input.surfaces?.find((surface) => surface.id === "check")?.files,
    "type-check scaling does not end at the published size",
  );
}

export function validatePublishedSnapshot(
  input,
  { requireDev = input?.surfaces?.some((s) => s.id.startsWith("vite-dev-")) } = {},
) {
  requireValue(
    input?.schemaVersion === 1 && input.kind === "tool-comparison",
    "unsupported artifact",
  );
  requireValue(Number.isFinite(Date.parse(input.generatedAt)), "missing measurement date");
  requireValue(/^[a-f0-9]{40}$/u.test(input.commit?.sha ?? ""), "missing commit SHA");
  requireValue(input.commit?.repository === "ubugeeei-prod/vize", "unexpected source repository");
  requireValue(
    /^https:\/\/github\.com\/ubugeeei-prod\/vize\/actions\/runs\/\d+$/u.test(
      input.commit?.runUrl ?? "",
    ),
    "missing Actions provenance",
  );
  requireValue(
    input.runner?.platform === "linux" &&
      ["blacksmith-32vcpu-ubuntu-2404", "ubuntu-24.04"].includes(input.runner?.label),
    "not a reference-runner measurement",
  );
  requireValue(
    input.backend?.ready === true && input.backend.engine === "tsgo-native",
    "native backend was not ready",
  );
  for (const binary of ["vize", "tsgo", "vueTsc", "verterTsc", "typescriptMapperHost", "tsrs"]) {
    requireValue(
      typeof input.versions?.[binary] === "string" && input.versions[binary].trim(),
      `missing ${binary} version`,
    );
    requireValue(HASH.test(input.binaries?.[binary] ?? ""), `missing ${binary} binary hash`);
  }
  requireValue(
    typeof input.versions?.vueContentMapper === "string" && input.versions.vueContentMapper.trim(),
    "missing vueContentMapper version",
  );
  requireValue(
    Number.isInteger(input.settings?.runs) && input.settings.runs >= 3,
    "at least three measured runs are required",
  );
  requireValue(
    Number.isInteger(input.settings?.warmups) && input.settings.warmups >= 1,
    "missing warmup",
  );
  requireValue(Array.isArray(input.surfaces), "missing surfaces");
  requireValue(
    new Set(input.surfaces.map((s) => s.id)).size === input.surfaces.length,
    "duplicate surface",
  );
  if (requireDev)
    requireValue(
      input.surfaces.some((s) => s.id === "musea"),
      "missing musea surface",
    );
  for (const id of REQUIRED_SURFACES.filter((id) => requireDev || !id.startsWith("vite-dev-")))
    requireValue(
      input.surfaces.some((s) => s.id === id),
      `missing ${id} surface`,
    );
  const outputs = input.surfaces.find((s) => s.id === "vite-dev-type-edit")?.outputsCarryingEdit;
  for (const id of requireDev ? ["vite-plugin-vue", "vize-vite-plugin"] : []) {
    const counts = outputs?.[id];
    requireValue(
      Number.isInteger(counts?.outputs) &&
        counts.outputs > 0 &&
        [counts.client, counts.ssr].every((n) => n === counts.outputs),
      `missing vite-dev-type-edit/${id} outputs carrying the edit`,
    );
  }
  validateTypecheckScaling(input);
  const data = rerenderData(input);
  for (const surface of data.surfaces) {
    requireValue(
      Number.isInteger(surface.files) && surface.files > 0,
      `invalid ${surface.id} corpus size`,
    );
    requireValue(
      new Set(surface.variants.map((v) => v.id)).size === surface.variants.length,
      `duplicate ${surface.id} variant`,
    );
    requireValue(
      surface.variants.some((v) => v.id === surface.vizeMaxId),
      `missing ${surface.id} Vize lane`,
    );
    for (const rejected of surface.rejectedVariants ?? [])
      if (rejected.didNotFinish)
        requireValue(
          ["out-of-memory", "time-limit", "crashed"].includes(rejected.didNotFinish.kind) &&
            rejected.didNotFinish.elapsedMs > 0 &&
            rejected.didNotFinish.limitMs > 0,
          `invalid ${surface.id}/${rejected.id} did-not-finish record`,
        );
    // A baseline that ran out of memory or time is a published result, not a
    // missing one: its elapsed time bounds the comparison from below.
    const baselineUnfinished = (surface.rejectedVariants ?? []).some(
      (rejected) => rejected.id === surface.baselineId && rejected.didNotFinish,
    );
    if (REQUIRED_SURFACES.includes(surface.id) && !surface.id.endsWith("-hook")) {
      requireValue(
        baselineUnfinished ||
          (surface.primarySpeedup > 0 && Number.isFinite(surface.primarySpeedup)),
        `missing ${surface.id} measured baseline`,
      );
    }
    for (const variant of surface.variants) {
      requireValue(
        Array.isArray(variant.runs) &&
          variant.runs.length === data.settings.runs &&
          variant.runs.every(
            (ms) => Number.isFinite(ms) && (ms > 0 || (ms === 0 && surface.id.endsWith("-hook"))),
          ),
        `invalid ${surface.id}/${variant.id} samples`,
      );
      requireValue(
        variant.medianMs === median(variant.runs),
        `inconsistent ${surface.id}/${variant.id} median`,
      );
      if (!["check", "large-check"].includes(surface.id)) continue;
      requireValue(
        Array.isArray(variant.cpuRuns) &&
          variant.cpuRuns.length === variant.runs.length &&
          variant.cpuRuns.every((ms) => Number.isFinite(ms) && ms >= 0) &&
          variant.cpuMedianMs === median(variant.cpuRuns),
        `invalid ${surface.id}/${variant.id} CPU samples`,
      );
      requireValue(
        Array.isArray(variant.rssRuns) &&
          variant.rssRuns.length === variant.runs.length &&
          variant.rssRuns.every((kb) => Number.isInteger(kb) && kb > 0) &&
          variant.rssMedianKb === median(variant.rssRuns),
        `invalid ${surface.id}/${variant.id} peak RSS samples`,
      );
      requireValue(
        typeof variant.tool === "string" && variant.tool && typeof variant.setting === "string",
        `missing ${surface.id}/${variant.id} tool setting`,
      );
      requireValue(
        Number.isFinite(variant.coldMs) && variant.coldMs > 0,
        `missing ${surface.id}/${variant.id} cold run`,
      );
      const proof = variant.correctness;
      requireValue(
        proof?.corpusPlant === true &&
          proof.strictTemplates === true &&
          JSON.stringify(proof.minimalPlants) === JSON.stringify(PLANTS),
        `unverified ${surface.id}/${variant.id} diagnostic work`,
      );
      requireValue(
        HASH.test(proof.diagnosticFingerprint ?? "") &&
          HASH.test(proof.corpusBaselineFingerprint ?? ""),
        `missing ${surface.id}/${variant.id} diagnostic identity`,
      );
      requireValue(
        [0, 1, 2].includes(proof.status) &&
          Number.isInteger(proof.diagnosticCount) &&
          proof.diagnosticCount >= 0,
        `invalid ${surface.id}/${variant.id} diagnostic result`,
      );
    }
  }
  return data;
}

/** Freshness applies to imports, not to reproducible rendering of a historical snapshot. */
export function assertFreshSnapshot(data, previous, now = Date.now()) {
  const measuredAt = Date.parse(data.generatedAt);
  requireValue(
    now - measuredAt <= 7 * 24 * 60 * 60 * 1000 && measuredAt <= now + 60_000,
    "import requires a measurement from the last seven days",
  );
  requireValue(
    !previous || measuredAt >= Date.parse(previous.generatedAt),
    "refusing an older measurement than the published snapshot",
  );
}
