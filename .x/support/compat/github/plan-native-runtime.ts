import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { changedPaths, planSourceChecks } from "./plan-source-checks.ts";
import { nativeSetupCaptureRequired } from "./native-setup-capture.mjs";
import { nativeSsrCaptureRequired } from "./native-ssr-capture.ts";
import { nativeScopedCaptureRequired } from "./native-scoped-capture.ts";
import { nativeVaporCaptureRequired } from "./native-vapor-capture.mjs";
import { nativeAttributeValues7502CaptureRequired } from "./native-attribute-values-7502-capture.mjs";

export const nativeCanonGroups = [
  "snapshots",
  "vue-projects",
  "cli-diagnostics",
  "beta-editor",
] as const;

export function planNativeRuntime(
  paths: readonly string[],
  rust?: { packages: readonly string[] },
) {
  const source = planSourceChecks(paths);
  // Source and test changes in either native producer (including transitive
  // Cargo dependencies such as L0 derive) qualify all of its runtime outputs.
  const nativeProducer =
    rust?.packages.some((pkg) => pkg === "vize_compiler_emitter" || pkg === "vize_compiler_sfc") ??
    false;
  const broad =
    paths.length === 0 ||
    nativeProducer ||
    (source.rust && source.tooling && source.playground) ||
    paths.some((path) =>
      /^\.x\/support\/compat\/github\/(?:(?:(?:job|rust|js)-test-cases|test-cases|test-case-reporter)\.ts|reporters\/(?:job|js)\.sh)$/.test(
        path,
      ),
    ) ||
    paths.some((path) =>
      /^(?:Cargo\.(?:toml|lock)|rust-toolchain\.toml|package\.json|pnpm-(?:lock|workspace)\.yaml|\.cargo\/|\.github\/(?:workflows\/(?:pr-source-checks|pr-rust-checks|check)\.yml|actions\/setup-)|\.x\/support\/compat\/github\/plan-native-runtime\.ts)/.test(
        path,
      ),
    );
  const dom = nativeSetupCaptureRequired(paths);
  const typechecker =
    rust?.packages.includes("vize_typechecker") ||
    paths.some((path) =>
      /^(?:content_mapper\/typechecker\/|typechecker\/(?:client|config|generator|projector|session|typechecker)\/|\.github\/actions\/test-native-canon\/)/.test(
        path,
      ),
    );
  const formatter = paths.some(
    (path) =>
      /^tests\/tooling\/(?:formatter-(?:expression-width-semantics|continuation-prefix-width)\.test\.mjs|support\/(?:formatter-(?:expression-width|continuation)-semantics\.mjs|sfc-equivalence(?:\.ts|\/blocks\.ts)|babel-expression-signature\.ts|sfc-opening-tag\.ts))$/.test(
        path,
      ) ||
      /^tests\/_fixtures\/differential\/formatter-regressions\/(?:expression-print-width-7876|continuation-prefix-width-7876)\//.test(
        path,
      ),
  );
  const lsp =
    formatter ||
    rust?.packages.some((pkg) => pkg === "vize" || pkg === "vize_language_server") ||
    paths.some((path) =>
      /^(?:cli\/vize\/|language_tools\/server\/|tests\/tooling\/(?:lsp-|support\/(?:lsp\/|editor-jsconfig|package-private-imports|project-navigation|typecheck-dependency))|tests\/differential\/|tests\/_fixtures\/differential\/lsp\/|\.github\/actions\/test-native-lsp\/)/.test(
        path,
      ),
    );
  const lanes = [
    ["canon", typechecker],
    ["lsp", lsp],
    ["ssr", nativeSsrCaptureRequired(paths) || nativeScopedCaptureRequired(paths)],
    [
      "scoped-css",
      nativeSsrCaptureRequired(paths) ||
        nativeScopedCaptureRequired(paths) ||
        paths.some((path) =>
          /^(?:compiler\/sfc\/src\/native\/(?:scoped|class_list)|compiler\/template\/ssr\/|tests\/tooling\/(?:native-sfc-scoped|ssr-fragment-css-vars))/.test(
            path,
          ),
        ),
    ],
    ["setup", dom],
    ["vapor", nativeVaporCaptureRequired(paths)],
    ["attributes", nativeAttributeValues7502CaptureRequired(paths)],
    [
      "selected-template",
      dom ||
        paths.some((path) =>
          /^(?:compiler\/template\/parser\/src\/parser\/whitespace(?:\.rs|_tests\.rs|\/)|compiler\/template\/vdom\/tests\/(?:dev_root_fragment\.rs|fixtures\/dev_root_fragment\.json)$|tests\/tooling\/dev-root-fragment-runtime\.test\.ts$)/.test(
            path,
          ),
        ) ||
        paths.some((path) =>
          /^(?:(?:next\/[^/]+|shared\/lib)\/src\/|\.x\/support\/compat\/next\/selected-template|\.github\/actions\/test-native-selected-template)/.test(
            path,
          ),
        ),
    ],
  ] as const;
  const selected = lanes.filter(([, required]) => broad || required).map(([lane]) => lane);
  const active = selected.length ? selected : ["none"];
  // Without Canon, keep the original one-dimensional matrix; the workflow defaults group to all.
  if (!active.includes("canon")) return { run: selected.length > 0, matrix: { lane: active } };
  // Keep lane selection intact. Canon runs every part; other lanes retain one whole-suite job.
  const group = ["all", ...nativeCanonGroups];
  const exclude = active.flatMap((lane) =>
    group
      .filter((part) => (lane === "canon" ? part === "all" : part !== "all"))
      .map((part) => ({ lane, group: part })),
  );
  return { run: selected.length > 0, matrix: { lane: active, group, exclude } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [base, head, rustFile] = process.argv.slice(2);
  if (![base, head].every((sha) => /^[0-9a-f]{40}$/.test(sha ?? "")))
    throw new Error("expected full base and head commit SHAs");
  const rust = rustFile ? JSON.parse(readFileSync(rustFile, "utf8")) : undefined;
  const plan = planNativeRuntime(/^0+$/.test(base) ? [] : changedPaths(base, head), rust);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `native-runtime=${plan.run}\nnative-runtime-matrix=${JSON.stringify(plan.matrix)}\n`,
    );
  process.stdout.write(`${JSON.stringify(plan)}\n`);
}
