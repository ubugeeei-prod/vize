//! `<script setup>` binding metadata pinned to Vue's `walkDeclaration`.

#![expect(
    clippy::disallowed_macros,
    reason = "`insta::assert_snapshot!` expands to `format!`"
)]

use std::collections::BTreeMap;

use serde::Deserialize;
use vize_atelier_core::{
    CodegenOptions, TemplateSyntaxMode,
    options::{BindingType, CustomElementMatcher},
};
use vize_carton::{String, ToCompactString};
use vize_compiler_sfc::{
    ScriptCompileOptions, SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode,
    TemplateCompileOptions, compile_sfc_for_adapter, parse_sfc,
};
use vize_compiler_vdom::DomCompilerOptions;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReferencePack {
    fixtures: Vec<ReferenceFixture>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReferenceFixture {
    id: String,
    #[serde(default)]
    hoist_static: Option<bool>,
    source: String,
    reference_bindings: BTreeMap<String, String>,
}

fn binding_name(kind: BindingType) -> &'static str {
    match kind {
        BindingType::SetupConst => "setup-const",
        BindingType::SetupLet => "setup-let",
        BindingType::SetupRef => "setup-ref",
        BindingType::SetupMaybeRef => "setup-maybe-ref",
        BindingType::SetupReactiveConst => "setup-reactive-const",
        BindingType::LiteralConst => "literal-const",
        BindingType::Props => "props",
        BindingType::PropsAliased => "props-aliased",
        _ => "other",
    }
}

#[test]
fn compiler_bindings_and_inline_reads_match_vue_3_5_35() {
    let pack: ReferencePack =
        serde_json::from_str(include_str!("fixtures/setup_binding_kinds_vue_3_5_35.json"))
            .expect("valid Vue reference pack");

    for fixture in pack.fixtures {
        let descriptor = parse_sfc(
            &fixture.source,
            SfcParseOptions {
                filename: fixture.id.clone(),
                ..Default::default()
            },
        )
        .expect("parse reference SFC");
        let result = compile_sfc_for_adapter(
            &descriptor,
            SfcCompileOptions {
                script: ScriptCompileOptions {
                    inline_template: true,
                    ..Default::default()
                },
                template: TemplateCompileOptions {
                    compiler_options: fixture.hoist_static.map(|hoist_static| DomCompilerOptions {
                        hoist_static,
                        ..Default::default()
                    }),
                    ..Default::default()
                },
                ..Default::default()
            },
            TemplateSyntaxMode::Standard,
            CustomElementMatcher::default(),
            CodegenOptions::default(),
            SfcScriptOutputMode::InlineTemplate,
        )
        .expect("compile reference SFC");
        let actual = result
            .bindings
            .expect("script setup compilation returns bindings")
            .bindings
            .into_iter()
            .map(|(name, kind)| (name, binding_name(kind).to_compact_string()))
            .collect::<BTreeMap<_, _>>();

        assert_eq!(actual, fixture.reference_bindings, "{}", fixture.id);
        // The outer TS assertion is still a real macro. Its runtime props were
        // previously missing despite the already-correct binding metadata.
        // Keep the old full snapshot archived and compare the complete successor.
        let snapshot = if fixture.id == "vue-walk-declaration-rules" {
            "vue-walk-declaration-rules-props-wrapper"
        } else {
            fixture.id.as_str()
        };
        insta::assert_snapshot!(snapshot, result.code.as_str());
    }
}
