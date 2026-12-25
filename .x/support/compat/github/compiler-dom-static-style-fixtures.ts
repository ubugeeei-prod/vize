// Closed original constant-style Rust/API admission; no generic compiler bypass.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
type ReadFile = (side: "base" | "head", path: string) => Buffer | null;
export const COMPILER_DOM_STATIC_STYLE_REGISTRATION = {
  id: "compiler/dom/constant-style-hoist-14738",
  state: "active",
  adapter: "compiler-dom-constant-style-rust-api-v1",
  targets: ["dom"],
  scope:
    "Original reported template, complete function preamble/render bytes and both hoist settings through the Rust API. Registration is not CLI, SSR, mounted-runtime or native whole-product qualification credit.",
  sources: [
    {
      path: "crates/vize_atelier_core/src/codegen/props/directives.rs",
      beforeSha256: "dcf20da079dd502b9a255980ffda8c63e1aebe051c5a841ef0af5182a03d60b4",
      afterSha256: "4294cdeee21514e86726412d04361ec6088398b639000a43e4a8380201b557cf",
    },
    {
      path: "crates/vize_atelier_core/src/steps/hoist_static/props.rs",
      beforeSha256: "a9bb98ff71af19a653823eba709e934d50b932cb32a2415ad6ae600a6ad0c3b8",
      afterSha256: "fefdf87b74f1d5e98e62639381a503b2e5f4c6ecc4df35b2acde6e45580bc4da",
    },
    {
      path: "crates/vize_atelier_core/src/steps/hoist_static.rs",
      beforeSha256: "2c70e0dc6202af73bb7c67b476f34ea5d2318cf816e87ceb3b6128ac5e35d274",
      afterSha256: "10ece345e14699b397151511021955264c4beb6ea7c7fa7448a80dede9ee90a4",
    },
    {
      path: "crates/vize_atelier_core/src/steps/hoist_static/static_type.rs",
      beforeSha256: "a4bd14cfd50d3efde513c4d88e7703ad4744d2698f58d730bc016adfef3f1cf5",
      afterSha256: "eaf0322c1cf27ae612843cfa3b0af40f246e9a4545aab58aee24d9a823178036",
    },
    {
      path: "crates/vize_atelier_core/src/codegen/props/scan.rs",
      beforeSha256: "b2cb8ea79769be383778972d468adf6c87fc27a99c8a9b51b832e84dc3eca99d",
      afterSha256: "d33bfe2323d911188686942ffc2d699ded3cd7868eb84c0084833b2053341955",
    },
    {
      path: "crates/vize_atelier_core/src/codegen/props/static_merge.rs",
      beforeSha256: "a941e36590b88be1817db18d03e5c7bf12e028943752b80c00ffb09366fb410f",
      afterSha256: "07f796e375d7bcaaa6df9c06a768fa302cd46a6897a79f81b0e3a82f25a95252",
    },
  ],
  input: {
    path: "tests/_fixtures/differential/compiler/constant-style-hoist-14738/original.template.html",
    sha256: "6d97d8532ff40f92564eec31c3859c3fe56d28b4bed4d27a89dcf4caef68883e",
  },
  reference: {
    path: "tests/_fixtures/differential/compiler/constant-style-hoist-14738/render.expected.json",
    sha256: "03570c8394b429c6af0ac10416461ab82484105bf9d5d5e5bbe0c1a58c2561a8",
  },
  witness: {
    path: "crates/vize_atelier_core/src/steps/hoist_static/tests.rs",
    beforeSha256: "6e937dd62c81cac77f52e096d2354bde7799bcf6cd7ad658cd2dbad9b857f655",
    afterSha256: "7ba94e58b870691c8669d1014a93616313f630af8147e777a0691c838660ba47",
    package: "vize_atelier_core",
    target: "lib",
    selector: "steps::hoist_static::tests::static_style_merged_with_constant_bind_is_not_hoisted",
  },
} as const;
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function pinned(read: ReadFile, side: "base" | "head", path: string, expected: string) {
  const bytes = read(side, path);
  assert(
    bytes !== null && digest(bytes) === expected,
    `missing/stale constant-style authority: ${path}`,
  );
}
export function newCompilerDomStaticStyleCases(
  previous: unknown,
  current: unknown,
  read: ReadFile,
) {
  const result = { ids: [] as string[], sources: new Set<string>() };
  const approved = COMPILER_DOM_STATIC_STYLE_REGISTRATION;
  if (previous !== undefined) {
    assert.deepEqual(previous, [approved], "unregistered historical constant-style family");
    assert.deepEqual(current, previous, "historical constant-style authority stays immutable");
    return result;
  }
  if (current === undefined) return result;
  assert.deepEqual(
    current,
    [approved],
    "one closed original constant-style registration is required",
  );
  for (const source of approved.sources) {
    pinned(read, "base", source.path, source.beforeSha256);
    pinned(read, "head", source.path, source.afterSha256);
    result.sources.add(source.path);
  }
  pinned(read, "head", approved.input.path, approved.input.sha256);
  pinned(read, "head", approved.reference.path, approved.reference.sha256);
  pinned(read, "base", approved.witness.path, approved.witness.beforeSha256);
  pinned(read, "head", approved.witness.path, approved.witness.afterSha256);
  result.sources.add(approved.witness.path);
  result.ids.push(approved.id);
  return result;
}
