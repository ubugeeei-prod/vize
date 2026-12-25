use super::{VALIDATION, vite_runtime};
use sha2::{Digest, Sha256};

mod before_vue_4;

const CONTROLS: &str = include_str!(
    "../../../../../../../tests/_fixtures/differential/linter/attribute-hyphenation-ignore-6097/runtime-controls.original.json"
);
/// The product runtime before the `vue/no-bare-strings-in-template` target
/// options, frozen with the custody procedure.
const HISTORICAL_RUNTIME: &str = include_str!(
    "../../../../../../../tests/_fixtures/byte-custody/crates/vize_carton/src/config/loader/vite-runtime.mjs"
);

// These historical runtime bodies were assembled with this exact registry.
// Adding a current fact group must not silently rewrite their old postimages.
const HISTORICAL_REGISTRY: &str = include_str!(
    "../../../../../../../tests/_fixtures/differential/linter/no-bare-strings-target-options-14662/plugin-registry.before-initializers.json"
);
const BEFORE_INITIALIZER_RUNTIME: &str = include_str!(
    "../../../../../../../tests/_fixtures/differential/linter/no-bare-strings-target-options-14662/vite-runtime.before-initializers.mjs.txt"
);
/// The plugin capability schemas before `lint.rule` options. Every historical
/// runtime above and below was assembled with these exact bytes.
const BEFORE_RULE_OPTIONS_CAPABILITIES: &str = include_str!(
    "../../../../../../../tests/_fixtures/byte-custody/crates/vize_carton/src/config/loader/plugin-capabilities.before-rule-options.js.txt"
);
/// The plugin registry before `script.call` and `sfc.custom-block` records.
/// Every runtime predecessor below that was frozen against the then-current
/// registry was assembled with these exact bytes.
const BEFORE_SCRIPT_RECORDS_REGISTRY: &str = include_str!(
    "../../../../../../../tests/_fixtures/byte-custody/crates/vize_carton/src/config/loader/plugin-registry.before-script-records.json.txt"
);
/// The plugin capability schemas before `script.call` and `sfc.custom-block`
/// records.
const BEFORE_SCRIPT_RECORDS_CAPABILITIES: &str = include_str!(
    "../../../../../../../tests/_fixtures/byte-custody/crates/vize_carton/src/config/loader/plugin-capabilities.before-script-records.js.txt"
);
/// The product runtime before the `vue/next-tick-style` option.
const BEFORE_NEXT_TICK_STYLE_RUNTIME: &str = include_str!(
    "../../../../../../../tests/_fixtures/differential/linter/next-tick-style-resolution/vite-runtime.before-next-tick-style.mjs.txt"
);

/// A historical runtime assembled with the plugin modules it was frozen with.
fn historical(runtime: &str, registry: &str) -> Result<vize_shared_lib::String, &'static str> {
    super::assemble_with(runtime, false, registry, BEFORE_RULE_OPTIONS_CAPABILITIES)
}

fn digest(bytes: &[u8]) -> vize_shared_lib::String {
    let mut hex = vize_shared_lib::String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        hex.push_str(crate::cstr!("{byte:02x}").as_str());
    }
    hex
}

#[test]
fn complete_product_sources_and_native_assembly_keep_their_exact_postimages() {
    assert_eq!(
        digest(VALIDATION.as_bytes()),
        "866f0e42210ce4264432883dcff21f855af86a04577945ef1a0167b0b57462c9"
    );
    assert_eq!(
        digest(super::super::VITE_RUNTIME.as_bytes()),
        "fae0a63848ee154c46668ae514af1dca7bdacdf468695efe0ec77e4b7b9c79ca"
    );
    assert_eq!(
        digest(vite_runtime().unwrap().as_bytes()),
        "df1d05962ef7201f91aeaa4e0e7bdba01fd7f69f6a37dfaff33d96cd968588be"
    );
}

#[test]
fn historical_product_runtime_keeps_its_frozen_source_and_assembly() {
    assert_eq!(
        digest(HISTORICAL_RUNTIME.as_bytes()),
        "43a8b2e0a13a77fe35f3821a26e7aea1665806077ef0d3c718aac26c147b35fb"
    );
    assert_eq!(
        digest(
            historical(HISTORICAL_RUNTIME, HISTORICAL_REGISTRY)
                .unwrap()
                .as_bytes()
        ),
        "54533f26e396fac7fd90db0fe22ffffcde13a35189d94b2a117a42c4199ae720"
    );
}

#[test]
fn private_native_module_executes_the_same_sixteen_complete_original_controls() {
    let controls: serde_json::Value = serde_json::from_str(CONTROLS).unwrap();
    assert_eq!(controls["rows"].as_array().unwrap().len(), 16);
    let mut script = vite_runtime().unwrap();
    script.push_str("\nconst controls = ");
    script.push_str(CONTROLS);
    script.push_str(r#";
const rows = [];
for (const row of controls.rows) {
  let outcome;
  try { outcome = {kind: "returned", value: await projectViteConfigSource(structuredClone(row.input))}; }
  catch (error) { outcome = {kind: "threw", error: {name: error.name, message: error.message}}; }
  rows.push({...row, outcome});
}

process.stdout.write(JSON.stringify(rows));
"#);
    let project = tempfile::tempdir().unwrap();
    let runtime = super::super::runtime_file::NodeRuntimeFile::new(&script).unwrap();
    let output = runtime
        .command(&project.path().join("vite.config.mjs"))
        .output()
        .unwrap();
    assert_eq!(
        output.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(output.stderr, Vec::<u8>::new());
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&output.stdout).unwrap(),
        controls["rows"]
    );
}

#[test]
fn owned_modules_share_one_scope_and_plugin_modules_load_lazily() {
    let config = vite_runtime().unwrap();
    let tools = super::vite_tools_runtime().unwrap();
    let lazy = "import(\"data:text/javascript;charset=utf-8,\" + encodeURIComponent(";
    for runtime in [&config, &tools] {
        assert_eq!(runtime.matches(" from \"./").count(), 0);
        assert_eq!(runtime.matches("import(\"./").count(), 0);
    }
    assert_eq!(config.matches(lazy).count(), 1);
    assert_eq!(config.matches(super::TOOLS_UNAVAILABLE).count(), 1);
    assert_eq!(tools.matches(lazy).count(), 2);
    assert_eq!(
        super::assemble(
            "import { x } from \"./unowned.js\";\nexport const y = x;\n",
            false
        ),
        Err("unowned relative import in the product runtime")
    );
    assert_eq!(
        super::assemble(
            "import { x } from \"./vite-runtime-validation.js\"\n",
            false
        ),
        Err("unterminated import in the product runtime")
    );
    let builtin = "import { resolve } from \"node:path\";\nexport { resolve };\n";
    assert_eq!(
        super::assemble(builtin, false).unwrap(),
        crate::cstr!("{}{builtin}", super::assemble("", false).unwrap())
    );
}

#[test]
fn windows_crlf_product_runtime_assembles_like_the_lf_source() {
    let lf = super::super::VITE_RUNTIME;
    let crlf = lf.replace('\n', "\r\n");
    assert_eq!(
        super::assemble(&crlf, false).unwrap().replace("\r\n", "\n"),
        super::assemble(lf, false).unwrap()
    );
}

fn run(script: &str) -> serde_json::Value {
    let project = tempfile::tempdir().unwrap();
    let runtime = super::super::runtime_file::NodeRuntimeFile::new(script).unwrap();
    let output = runtime
        .command(&project.path().join("vite.config.mjs"))
        .output()
        .unwrap();
    assert_eq!(
        output.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn lazy_plugin_modules_resolve_and_inspect_inside_the_private_modules() {
    let mut config = vite_runtime().unwrap();
    config.push_str(
        r#"
const rows = [];
try { await projectViteConfigSource({ vue: { plugins: [{ name: "x", version: "1" }] } }); }
catch (error) { rows.push(error.message); }
rows.push(JSON.stringify(await projectViteConfigSource({ vue: { plugins: [false, null] } })));
try { await inspectViteConfigPlugins({ vue: {} }); } catch (error) { rows.push(error.message); }
process.stdout.write(JSON.stringify(rows));
"#,
    );
    assert_eq!(
        run(&config),
        serde_json::json!([
            "[plugin/entry-invalid] vue.plugins[0]: expected a defineVizePlugin entry or a v1 definePlugin rule plugin; other v1 hooks keep their native APIs",
            "{\"typeChecker\":{\"jsxTypecheck\":true}}",
            "plugin tools are not part of the config runtime"
        ])
    );
    let mut tools = super::vite_tools_runtime().unwrap();
    tools.push_str(
        r#"
const inspection = await inspectViteConfigPlugins({ vue: {} });
process.stdout.write(JSON.stringify([inspection.order.length, inspection.digest.length, inspection.admission.lint.status]));
"#,
    );
    assert_eq!(run(&tools), serde_json::json!([0, 64, "unused"]));
}

#[test]
fn compiler_script_modes_reach_the_actual_private_config_runtime() {
    let mut source = vite_runtime().unwrap();
    source.push_str(
        r#"
const modes = [];
for (const propsDestructure of [false, true, "error"]) {
  const result = await projectViteConfigSource({vue: {compiler: {script: {propsDestructure}}}});
  modes.push(result.compiler.script.propsDestructure);
}
process.stdout.write(JSON.stringify(modes));
"#,
    );
    assert_eq!(run(&source), serde_json::json!([false, true, "error"]));
}

#[test]
fn bare_string_target_options_reach_the_actual_private_config_runtime() {
    let mut source = vite_runtime().unwrap();
    source.push_str(
        r#"
const rows = [];
const project = (options) => projectViteConfigSource({
  vue: {linter: {ruleOptions: {"vue/no-bare-strings-in-template": options}}},
});
const authored = {
  allowlist: ["OK"],
  attributes: {"/.+/": ["title"], input: ["placeholder"]},
  directives: ["v-text", "v-if"],
};
rows.push((await project(authored)).linter.ruleOptions["vue/no-bare-strings-in-template"]);
rows.push((await project({attributes: {}, directives: []})).linter.ruleOptions["vue/no-bare-strings-in-template"]);
for (const invalid of [{attributes: {img: "alt"}}, {directives: "v-text"}, {elements: []}]) {
  try { await project(invalid); rows.push("accepted"); }
  catch (error) { rows.push(error.message); }
}
process.stdout.write(JSON.stringify(rows));
"#,
    );
    assert_eq!(
        run(&source),
        serde_json::json!([
            {
                "allowlist": ["OK"],
                "attributes": {"/.+/": ["title"], "input": ["placeholder"]},
                "directives": ["v-text", "v-if"]
            },
            {"attributes": {}, "directives": []},
            "vue.linter.ruleOptions.vue/no-bare-strings-in-template.attributes.img: must be array",
            "vue.linter.ruleOptions.vue/no-bare-strings-in-template.directives: must be array",
            "vue.linter.ruleOptions.vue/no-bare-strings-in-template: unknown option \"elements\""
        ])
    );
}

#[test]
fn next_tick_style_reaches_the_actual_private_config_runtime() {
    let mut source = vite_runtime().unwrap();
    source.push_str(
        r#"
const rows = [];
const project = (style) => projectViteConfigSource({
  vue: {linter: {ruleOptions: {"vue/next-tick-style": style}}},
});
for (const style of ["promise", "callback"]) {
  rows.push((await project(style)).linter.ruleOptions["vue/next-tick-style"]);
}
for (const invalid of ["sometimes", {style: "callback"}, ["callback"], null]) {
  try { await project(invalid); rows.push("accepted"); }
  catch (error) { rows.push(error.message); }
}
process.stdout.write(JSON.stringify(rows));
"#,
    );
    assert_eq!(
        run(&source),
        serde_json::json!([
            "promise",
            "callback",
            "vue.linter.ruleOptions.vue/next-tick-style: unsupported native option value",
            "vue.linter.ruleOptions.vue/next-tick-style: unsupported native option value",
            "vue.linter.ruleOptions.vue/next-tick-style: unsupported native option value",
            "vue.linter.ruleOptions.vue/next-tick-style: unsupported native option value"
        ])
    );
}

#[test]
fn restricted_static_options_reach_the_actual_private_runtime() {
    const ORIGINAL: &str = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/restricted-static-value-14655/vite-runtime.original.mjs.txt"
    ));
    assert_eq!(
        digest(ORIGINAL.as_bytes()),
        "43a8b2e0a13a77fe35f3821a26e7aea1665806077ef0d3c718aac26c147b35fb"
    );
    let mut script = vite_runtime().unwrap();
    script.push_str(r#"
const policy = [{key:"type",value:"/^(date|month)$/",message:"Use a date picker component."},{key:"disabled",value:true,element:"input"}];
const input = {vue:{linter:{ruleOptions:{"vue/no-restricted-static-attribute":policy}}}};
const result = await projectViteConfigSource(input);
process.stdout.write(JSON.stringify(result));
"#);
    assert_eq!(
        run(&script),
        serde_json::json!({"typeChecker":{"jsxTypecheck":true},"linter":{"ruleOptions":{"vue/no-restricted-static-attribute":[{"key":"type","value":"/^(date|month)$/","message":"Use a date picker component."},{"key":"disabled","value":true,"element":"input"}]}}})
    );
}

#[test]
fn pre_target_static_attribute_runtime_keeps_its_whole_historical_postimage() {
    let runtime = include_str!(
        "../../../../../../../tests/_fixtures/differential/linter/no-bare-strings-target-options-14662/vite-runtime.before-targets.mjs.txt"
    );
    assert_eq!(
        digest(runtime.as_bytes()),
        "dd94de9558c58c00232750210afbfcbe40e3abfe37a6c6413a016ab09cd969f2"
    );
    assert_eq!(
        digest(historical(runtime, HISTORICAL_REGISTRY).unwrap().as_bytes()),
        "7f83d00bf32f06195f11f380e48d84f37e83471963709ab349f5e1b2d4f37485"
    );
}

#[test]
fn pre_initializer_runtime_keeps_its_whole_target_option_postimage() {
    assert_eq!(
        digest(HISTORICAL_REGISTRY.as_bytes()),
        "0a4b26703408149d6be2d8381d1ba7e3c570ba1d69c453e0a27ecf78a2e502bd"
    );
    assert_eq!(
        digest(BEFORE_INITIALIZER_RUNTIME.as_bytes()),
        "1279aea74c08a8879cdb595aecf973e67f403cd04b9445acc0782d619b7af22b"
    );
    assert_eq!(
        digest(
            historical(BEFORE_INITIALIZER_RUNTIME, HISTORICAL_REGISTRY)
                .unwrap()
                .as_bytes()
        ),
        "c4f8a06391725b6bd3009a907bd63dec823ebbc1a57a2fc3b2aeefabfd4058b0"
    );
}

#[test]
fn pre_next_tick_style_runtime_keeps_its_whole_postimage() {
    assert_eq!(
        digest(BEFORE_NEXT_TICK_STYLE_RUNTIME.as_bytes()),
        "1279aea74c08a8879cdb595aecf973e67f403cd04b9445acc0782d619b7af22b"
    );
    assert_eq!(
        digest(
            historical(
                BEFORE_NEXT_TICK_STYLE_RUNTIME,
                BEFORE_SCRIPT_RECORDS_REGISTRY
            )
            .unwrap()
            .as_bytes()
        ),
        "803398ffaf42d9513e3fe320e92ded582353b76923105e0ccd9da8e09e75e89a"
    );
}

#[test]
fn before_restricted_classes_runtime_keeps_its_complete_source_and_native_assembly() {
    const BEFORE: &str = include_str!(
        "../../../../../../../tests/_fixtures/differential/linter/tailwind-restricted-classes-14801/vite-runtime.before-restrictions.mjs.txt"
    );
    assert_eq!(
        digest(BEFORE.as_bytes()),
        "80980491a12163a07a84b8a0b3c83a8c351f991bff79e0a44db1b44634f5082f"
    );
    assert_eq!(
        digest(
            historical(BEFORE, BEFORE_SCRIPT_RECORDS_REGISTRY)
                .unwrap()
                .as_bytes()
        ),
        "135fc51066e35e81f312034f55f4fc41cbd8187515b50741612e04e1ff618b43"
    );
}

#[test]
fn before_boolean_default_policy_runtime_keeps_its_complete_source_and_native_assembly() {
    const BEFORE: &str = include_str!(
        "../../../../../../../tests/_fixtures/differential/linter/no-boolean-default-policy-14857/vite-runtime.before-boolean-default-policy.mjs.txt"
    );
    assert_eq!(
        digest(BEFORE.as_bytes()),
        "e491f44805b5600bb3e2dd191739f2c685929474a04883ad0b24c293fb3f1117"
    );
    assert_eq!(
        digest(
            historical(BEFORE, BEFORE_SCRIPT_RECORDS_REGISTRY)
                .unwrap()
                .as_bytes()
        ),
        "c5fb61cb9dce1d225ffec730f69b4e101bdffc03ec569e0f012ec1dfb3890cff"
    );
}

#[test]
fn before_attribute_order_runtime_keeps_its_complete_source_and_native_assembly() {
    const BEFORE: &str = include_str!(
        "../../../../../../../tests/_fixtures/differential/linter/attribute-order-options/vite-runtime.before-attribute-order.mjs.txt"
    );
    assert_eq!(
        digest(BEFORE.as_bytes()),
        "a1c94102e725a551fe99c23e3722ac061c89beb8ebee6095710380e10160f802"
    );
    assert_eq!(
        digest(
            historical(BEFORE, BEFORE_SCRIPT_RECORDS_REGISTRY)
                .unwrap()
                .as_bytes()
        ),
        "015577f22b7f010f445f0bee74188cb55e7a93144205ec578cba01ed3d10f52d"
    );
}

#[test]
fn in_process_hosts_import_the_exact_sidecar_plugin_tools() {
    let module = super::plugin_tools_module().unwrap();
    assert_eq!(module.matches(" from \"./").count(), 0);
    assert_eq!(
        module.matches("export function resolvePluginPlan(").count(),
        1
    );
    assert_eq!(
        module.matches("export function runPluginLintJobs(").count(),
        1
    );
    let literal = serde_json::to_string(module.as_str()).unwrap();
    assert_eq!(
        super::vite_tools_runtime()
            .unwrap()
            .matches(literal.as_str())
            .count(),
        1
    );
}

#[test]
fn before_no_unused_vars_runtime_keeps_its_complete_source_and_native_assembly() {
    const BEFORE: &str = include_str!(
        "../../../../../../../tests/_fixtures/differential/linter/no-unused-vars-options/vite-runtime.before-no-unused-vars.mjs.txt"
    );
    assert_eq!(
        digest(BEFORE.as_bytes()),
        "1c4a9d5ff31b2c8aa54cf5185f52096114f25a4dea2e84dd9768a854482e7cee"
    );
    assert_eq!(
        digest(
            super::assemble_with(
                BEFORE,
                false,
                BEFORE_SCRIPT_RECORDS_REGISTRY,
                BEFORE_SCRIPT_RECORDS_CAPABILITIES,
            )
            .unwrap()
            .as_bytes()
        ),
        "827d49eac615fbf9f031ebc5bd0f69377cdf7b89c20e91f0f20a18e7db447849"
    );
}

#[test]
fn runtime_before_restricted_bind_and_deprecated_elements_keeps_its_native_assembly() {
    const BEFORE: &str = include_str!(
        "../../../../../../../tests/_fixtures/differential/linter/restricted-bind-deprecated-element-14948/vite-runtime.before-bind.mjs.txt"
    );
    assert_eq!(
        digest(BEFORE.as_bytes()),
        "cde41c8df8265822f1d83dcb0b0003ce09a2213dc8c95d47a858dae7480fa988"
    );
    assert_eq!(
        digest(super::assemble(BEFORE, false).unwrap().as_bytes()),
        "d7e377e0a379338f91926e2497d0a99bd49d2bfd99ef2f1e9ad43616b8b9b250"
    );
}
