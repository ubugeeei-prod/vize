import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";

// Source-only custody against frozen43b, not Rust/native/runtime qualification.
const root = new URL("../../", import.meta.url);
const read = (path: string) => fs.readFileSync(new URL(path, root));
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
function once(text: string, before: string, after = "") {
  assert.equal(text.split(before).length, 2, `exact reviewed addition: ${before}`);
  return text.replace(before, after);
}

test("removing only the reviewed target policy recovers every changed original owner byte", () => {
  let jsx = read("davinci/vize_l1_to_l2/src/framework/vue/jsx.rs").toString("utf8");
  jsx = once(jsx, "mod callback_scope;\n#[cfg(test)]\nmod callback_scope_tests;\n");
  jsx = once(jsx, "pub mod native_client_vdom;\n");
  jsx = once(
    jsx,
    "    in_render_expr: bool,\n    retain_callback_owner: bool,\n",
    "    in_render_expr: bool,\n",
  );
  jsx = once(jsx, "        retain_callback_owner,\n");
  jsx = once(
    jsx,
    `fn lower_component_with_sink<'a, S: syntax::SyntaxSink>(
    allocator: &'a Allocator,
    file: &JsxL2Ir<'a, '_>,
    dialect: &JsxDialect,
    component: JsxComponent<'a>,
    root: JsxRoot<'_, '_>,
    syntax: S,
) -> Result<ComponentDef<'a>, JsxRefusal> {
    lower_component_with_policy(allocator, file, dialect, component, root, syntax, false)
}

`,
  );
  jsx = once(jsx, "fn lower_component_with_policy<", "fn lower_component_with_sink<");
  jsx = once(jsx, "    retain_callback_owner: bool,\n");
  assert.equal(hash(jsx), "79fa8d8da29d517a24ca7bf71a0273a5234f39e187ea719927b33885eaaf316c");

  let control = read("davinci/vize_l1_to_l2/src/framework/vue/jsx/control_flow.rs").toString(
    "utf8",
  );
  control = once(
    control,
    `        Expression::CallExpression(call) => {
            if cx.retain_callback_owner
                && super::callback_scope::requires_owner(call, cx.file.scoping)
                && !vize_l2::op::render_expr::contains_typescript(expression)
            {
                return super::render_expr::lower_as(
                    cx,
                    expression,
                    at,
                    super::render_expr::HostUse::Child,
                )
                .map(Some);
            }
            map_call(cx, call, at).map(Some)
        }
`,
    "        Expression::CallExpression(call) => map_call(cx, call, at).map(Some),\n",
  );
  assert.equal(hash(control), "84e81621448904c2ed156370cf6a6adc15df6590ceaba6a6c42241ba54d44fe2");

  const l2 = once(
    read("crates/vize_atelier_jsx/src/l2.rs").toString("utf8"),
    `    use vize_l1_to_l2::framework::vue::jsx::{
        JsxDialect, JsxL2Ir, native_client_vdom::lower_component,
    };`,
    "    use vize_l1_to_l2::framework::vue::jsx::{JsxDialect, JsxL2Ir, lower_component};",
  );
  assert.equal(hash(l2), "ce57dd4ece4e1407efee9fd6e2397b9507343b9265f65f929adee1a61113172e");
  const syntax = once(
    read("crates/vize_atelier_jsx/src/syntax.rs").toString("utf8"),
    "native_client_vdom::lower_component_with_syntax",
    "lower_component_with_syntax",
  );
  assert.equal(hash(syntax), "2c71c154c94a99bec61ee577cba333eba8eae16ed8dbceda3c22ae329a192f49");
  const tests = once(
    read("crates/vize_atelier_jsx/src/syntax/tests.rs").toString("utf8"),
    "\nmod callback_ownership;\n",
  );
  assert.equal(hash(tests), "e54f45d5d8838eb79a7de208be897aca556829ba8d4752ff95cc940ba9b16ba1");
});

test("ordinary fixed emitter imports and scope-allocation fast paths remain byte-identical", () => {
  for (const [path, expected] of [
    ["compile.rs", "63175bc786d658e4a6c70c6bb69a219c74c39edf2464da7005ceb5a4e725ce1b"],
    ["vdom.rs", "8dcc47d535dd4dd676045d69dcec7eabf5f40c4a070bf632d72441b82bd92d32"],
    ["runtime_aliases.rs", "32f035837d59be61385fc2042666f9816c7bcef8a0940ab22ce853f53a166711"],
    [
      "runtime_aliases/source.rs",
      "6ef642aab8f472e63d2e47e9a06469534a2c511e6d3863289798182c7fbd7d50",
    ],
    ["runtime_imports.rs", "461b7747f6757d0d6ab4b2e09f9e83c15186b4313d832a0f12584f4a50c37090"],
    ["vdom/l2_emit.rs", "d00210bdd677db9dd4b644276604a06979a27359f50dbbb8e4479da4728e1cb7"],
    [
      "vdom/l2_emit/render_expr.rs",
      "624c2aff25d84134c3a877e660264b3840a60a6df9162afc9ef5ef9284b61d1c",
    ],
    ["source.rs", "67d934f95356de9a8a546a6c0d0bb2e212640f4153093284dcaac511afa2aead"],
    ["finder.rs", "89749c6b38a80cd6a0d9550cbe67aec9271b2bf01a8bb841ca94f6a623dcc23e"],
  ] as const)
    assert.equal(hash(read(`crates/vize_atelier_jsx/src/${path}`)), expected, path);
  const predicate = read("davinci/vize_l1_to_l2/src/framework/vue/jsx/callback_scope.rs").toString(
    "utf8",
  );
  assert(
    !/\b(?:Vec|HashMap|HashSet|Box|String)::|\.collect\(/u.test(predicate),
    "no new local heap collection",
  );
});

test("all nine original corpus packets and two additive successors preserve exact bytes", () => {
  for (const [path, expected] of [
    [
      "jsx-map-callback-list-body-12477/modules.expected.json",
      "d8fc0a8dbe744a9f9bb6d33ab49381a8cd0486c0ff6f4054f7ea1b9f6a5066a6",
    ],
    [
      "jsx-v-model-array-shapes-13167/modules.expected.json",
      "6bd5f5389c1e627bc9e9fa7f635a0c4acc62d649b2b192272c7196627451e91f",
    ],
    [
      "jsx-v-model-optional-chain/modules.expected.json",
      "edd19b1ac7b7f56935d3dfa2ffe8e4a5e61f894b7ff4bfdd82af752e78735c5c",
    ],
    [
      "jsx-underscore-modifiers/modules.expected.json",
      "d8ea6463656f1e40a5bc47d074f04c25d06621fd82b11680a985578b0bb6effb",
    ],
    [
      "jsx-underscore-values/modules.expected.json",
      "e5e653b4bcde3e87bd4d57cecd60a770298d457b2d04b5a7a4fe1e6c9cd05b43",
    ],
    [
      "jsx-embedded-controls-11714/modules.expected.json",
      "512f450f12f76fe839f2cddd57f96ca8cca2c89103014fcddcac14bd6e35d91d",
    ],
    [
      "jsx-v-once/modules.expected.json",
      "fafdd0e1077288193b023c8e2e6844afd7aab3abf6f0f7094c1ac086d1abe22e",
    ],
    [
      "jsx-babel-block-child-values/modules.expected.json",
      "a7ce9a7b1c49bd2d1e6f35c464412821866337170c4f91011a0550eea6fa045d",
    ],
    [
      "jsx-mixed-child-values-12322/modules.expected.json",
      "df75e17e9e72e7ed8d6327b03117f4a64fd6af17ab30c310d788111789561db6",
    ],
    [
      "jsx-map-callback-list-body-12477/modules.render-expressions-v1.expected.json",
      "98e9484effa52bfdf5b9eac1acf49c997d0ef0a13977481e2e8cd4955ab50c5a",
    ],
    [
      "jsx-embedded-controls-11714/modules.render-expressions-v1.expected.json",
      "6436c766eea9655755efff84717922edc34d0eadbc61746c8adb655334848607",
    ],
  ] as const)
    assert.equal(hash(read(`tests/_fixtures/differential/compiler/${path}`)), expected, path);
  assert.equal(
    hash(read("tests/_fixtures/differential/compiler/manifest.json")),
    "4829187194d7ff96c45c52bde280196007ffd36ecd098461b70aac7543f52ffa",
  );
  assert.equal(
    hash(
      read("tests/_fixtures/differential/jsx/original-admission-baseline-20261203/packets.json"),
    ),
    "057e880d3fdca6d8026cd0032f0d1699c088611a5afea13424ccae8056ac120a",
  );
});

test("all six older original references and the sixteen-case owner packet stay frozen", () => {
  for (const [path, expected] of [
    [
      "component-reference-value-reference-20261203.json",
      "3e4aa4909da11811564e3f8dc344a9d1de0f2ef90f9e34e42147ab8b629dbb21",
    ],
    [
      "component-child-policy-reference-20261203.json",
      "5f2be60fa18262d494f9cbc578e3cd0470f326351db4ef22c63effafc356f28a",
    ],
    [
      "component-child-policy-scope-reference-20261203.json",
      "92b54d792762dc0f946a81e5dc9322122a24fcbdc92dfccbcc94282cb21d480c",
    ],
    [
      "retained-slot-values-reference-20261203.json",
      "713ae3f233bb872d4feaca0bd3e8951c90018c69ed21bc7aaed7cc3d9e9263bf",
    ],
    [
      "resolved-asset-runtime-reference-20261203.json",
      "e8c77b318c5d4adff25dd81d70db1a83c50b486c08a7d9e1db6bb0d08faef971",
    ],
    [
      "original-linebreak-reference-20261203.json",
      "7de1196393a2b471d44a7b9b1e3f5fd83d72ed295071234c96a42401e238d244",
    ],
    [
      "classic-map-scope-reference-20261203.json",
      "c560d1869def906a9395d55017b6cc262a48e6bc2104fd191b8ec0c84d8d8e90",
    ],
  ] as const)
    assert.equal(hash(read(`tests/_fixtures/differential/jsx/${path}`)), expected, path);
});
