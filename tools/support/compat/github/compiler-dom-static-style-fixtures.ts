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
      afterSha256: "2801cd3ac76aad95c8fa6f1f8df60a44fa04e02759a9026e34509116c7428163",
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
    afterSha256: "94056c9c7df6a48ce28abae507171f53bf558510784e5866a616ed0e58076496",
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
