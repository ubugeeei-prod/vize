//! #14745: original template calls use raw setup state without changing lexical/member calls.
#![expect(
    clippy::expect_used,
    clippy::disallowed_macros,
    reason = "fixture failures stop the exact module comparison"
)]

use serde::Deserialize;
use std::collections::BTreeMap;
use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_compiler_sfc::{
    ScriptCompileOptions, SfcCompileOptions, SfcCompileResult, SfcParseOptions,
    SfcScriptOutputMode, StyleCompileOptions, TemplateCompileOptions, compile_sfc_for_adapter,
    parse_sfc,
};
use vize_shared_lib::String;

const INPUTS: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/vapor-template-calls-14745/inputs.json"
);
const EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/vapor-template-calls-14745/modules.expected.json"
);
const BEFORE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/vapor-template-calls-14745/modules.predecessor.json"
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Inputs {
    issue: u32,
    reported: usize,
    controls: usize,
    fixtures: Vec<Fixture>,
    malformed: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Fixture {
    id: String,
    filename: String,
    source: String,
    reported: bool,
    changed: bool,
    sha256: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Modules {
    dev: String,
    prod: String,
}

fn options(filename: &str, prod: bool) -> SfcCompileOptions {
    SfcCompileOptions {
        parse: SfcParseOptions {
            filename: filename.into(),
            ..Default::default()
        },
        script: ScriptCompileOptions {
            id: Some(filename.into()),
            ..Default::default()
        },
        template: TemplateCompileOptions {
            id: Some(filename.into()),
            vapor: true,
            is_prod: prod,
            ..Default::default()
        },
        style: StyleCompileOptions {
            id: filename.into(),
            ..Default::default()
        },
        vapor: true,
        ..Default::default()
    }
}

fn compile(source: &str, filename: &str, prod: bool) -> SfcCompileResult {
    let options = options(filename, prod);
    let descriptor = parse_sfc(source, options.parse.clone()).expect("parse reporter input");
    let result = compile_sfc_for_adapter(
        &descriptor,
        options,
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        CodegenOptions::default(),
        if prod {
            SfcScriptOutputMode::InlineTemplate
        } else {
            SfcScriptOutputMode::SeparateTemplate
        },
    )
    .expect("compile reporter input");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    result
}

#[test]
fn template_calls_use_the_raw_setup_receiver_in_every_reported_position() {
    let inputs: Inputs = serde_json::from_str(INPUTS).expect("closed reporter inputs");
    let expected: BTreeMap<String, Modules> =
        serde_json::from_str(EXPECTED).expect("whole module book");
    assert_eq!(
        (
            inputs.issue,
            inputs.reported,
            inputs.controls,
            inputs.fixtures.len()
        ),
        (14745, 9, 4, 13)
    );
    assert_eq!(
        inputs.fixtures.iter().filter(|case| case.reported).count(),
        inputs.reported
    );
    assert_eq!(expected.len(), inputs.fixtures.len());
    let mut packets = Vec::new();
    for case in &inputs.fixtures {
        let oracle = expected
            .get(&case.id)
            .expect("every original fixture has a whole oracle");
        let dev = compile(&case.source, &case.filename, false);
        let prod = compile(&case.source, &case.filename, true);
        assert_eq!(dev.code, oracle.dev, "{} development", case.id);
        assert_eq!(prod.code, oracle.prod, "{} production", case.id);
        assert_eq!(
            compile(&case.source, &case.filename, false).code,
            dev.code,
            "{} restored development",
            case.id
        );
        assert_eq!(
            compile(&case.source, &case.filename, true).code,
            prod.code,
            "{} restored production",
            case.id
        );
        packets.push(serde_json::json!({"id":case.id,"filename":case.filename,"source":case.source,"sha256":case.sha256,"reported":case.reported,"dev":dev.code,"prod":prod.code}));
    }
    let malformed_options = options("broken.vue", false);
    let malformed_errors: Vec<String> =
        match parse_sfc(&inputs.malformed, malformed_options.parse.clone()) {
            Err(error) => vec![error.message],
            Ok(descriptor) => match compile_sfc_for_adapter(
                &descriptor,
                malformed_options,
                TemplateSyntaxMode::Standard,
                CustomElementMatcher::default(),
                CodegenOptions::default(),
                SfcScriptOutputMode::SeparateTemplate,
            ) {
                Err(error) => vec![error.message],
                Ok(result) => result
                    .errors
                    .into_iter()
                    .map(|error| error.message)
                    .collect(),
            },
        };
    assert!(
        !malformed_errors.is_empty(),
        "the malformed source must reach the real compiler"
    );
    if let Some(output) = std::env::var_os("VIZE_NATIVE_VAPOR_TEMPLATE_CALL_CAPTURE") {
        let head = std::process::Command::new("git")
            .args(["rev-parse", "HEAD"])
            .output()
            .expect("capture actual source head");
        assert!(head.status.success());
        let packet = serde_json::json!({"kind":"source-rust-sfc-adapter","sourceHead":std::str::from_utf8(&head.stdout).expect("git identity").trim(),"fixtures":packets,"malformed":{"source":inputs.malformed,"errors":malformed_errors}});
        std::fs::write(
            output,
            serde_json::to_vec_pretty(&packet).expect("capture complete modules"),
        )
        .expect("retain source capture");
    }
}

#[test]
fn successors_change_only_seven_call_receivers_and_preserve_every_other_module_byte() {
    let inputs: Inputs = serde_json::from_str(INPUTS).expect("inputs");
    let before: BTreeMap<String, Modules> =
        serde_json::from_str(BEFORE).expect("original public modules");
    let expected: BTreeMap<String, Modules> =
        serde_json::from_str(EXPECTED).expect("closed successors");
    assert_eq!(
        before.keys().collect::<Vec<_>>(),
        expected.keys().collect::<Vec<_>>()
    );
    assert_eq!(
        inputs.fixtures.iter().filter(|case| case.changed).count(),
        7
    );
    for case in inputs.fixtures {
        let original = before.get(&case.id).expect("before");
        let successor = expected.get(&case.id).expect("successor");
        assert_eq!(
            original.prod, successor.prod,
            "{} production is unchanged",
            case.id
        );
        if case.changed {
            let old = "function render(_ctx, $props, $emit, $attrs, $slots) {";
            let new = "function render(_ctx, $props, $emit, $attrs, $slots, $setup = _ctx) {";
            assert_eq!(original.dev.matches(old).count(), 1);
            assert_eq!(original.dev.matches("_ctx.probe").count(), 1);
            assert_eq!(successor.dev.matches(new).count(), 1);
            assert_eq!(successor.dev.matches("$setup.probe").count(), 1);
            assert_eq!(
                successor.dev,
                original
                    .dev
                    .replace(old, new)
                    .replace("_ctx.probe", "$setup.probe")
            );
            assert_eq!(
                original.dev,
                successor
                    .dev
                    .replace(new, old)
                    .replace("$setup.probe", "_ctx.probe")
            );
        } else {
            assert_eq!(
                original.dev, successor.dev,
                "{} control is unchanged",
                case.id
            );
        }
    }
}

#[test]
fn collision_safe_setup_receivers_keep_named_template_map_tokens() {
    use oxc_sourcemap::SourceMap;
    fn position(text: &str, offset: usize) -> (u32, u32) {
        let head = text.get(..offset).expect("position boundary");
        (
            head.matches('\n').count() as u32,
            (offset - head.rfind('\n').map_or(0, |at| at + 1)) as u32,
        )
    }
    use vize_atelier_core::options::{BindingMetadata, BindingType};
    use vize_compiler_vapor::{
        VaporCompilerExperimentalOptions, VaporCompilerOptions,
        compile_vapor_with_experimental_options,
    };
    let source = "<div :title=\"probe(label)\" />";
    for (shadows, receiver) in [
        (&[][..], "$setup"),
        (&["$setup"][..], "$setup_"),
        (&["$setup", "$setup_"][..], "$setup__"),
    ] {
        let run = |maps| {
            let bindings = shadows
                .iter()
                .map(|name| (*name, BindingType::SetupConst))
                .chain([
                    ("probe", BindingType::SetupConst),
                    ("label", BindingType::SetupLet),
                ])
                .map(|(name, kind)| (name.into(), kind))
                .collect();
            let allocator = vize_carton::Allocator::new();
            let result = compile_vapor_with_experimental_options(
                &allocator,
                source,
                VaporCompilerOptions {
                    binding_metadata: Some(BindingMetadata {
                        bindings,
                        props_aliases: Default::default(),
                        is_script_setup: true,
                    }),
                    ..Default::default()
                },
                VaporCompilerExperimentalOptions {
                    setup_handler_receiver: true,
                    source_map: maps,
                    source_map_filename: Some("ReceiverMap.vue".into()),
                    ..Default::default()
                },
            );
            assert_eq!(
                result.error_messages.len(),
                0,
                "{:?}",
                result.error_messages
            );
            result
        };
        let (plain, mapped) = (run(false), run(true));
        assert_eq!(plain.code, mapped.code, "maps are additive for {receiver}");
        let call = format!("{receiver}.probe(_ctx.label)");
        let generated = mapped.code.find(&call).expect("actual selected receiver");
        let authored = source.find("probe(label)").expect("authored call");
        let json = mapped.map.clone().expect("Vapor source map");
        let map = SourceMap::from_json_string(&json).expect("decoded source map");
        let begin = position(mapped.code.as_str(), generated);
        let end = position(mapped.code.as_str(), generated + call.len());
        let tokens: Vec<_> = map
            .get_source_view_tokens()
            .filter_map(|token| {
                let dst = (token.get_dst_line(), token.get_dst_col());
                (begin <= dst && dst < end)
                    .then(|| {
                        token.get_name().map(|name| {
                            (
                                name.to_owned(),
                                (token.get_src_line(), token.get_src_col()),
                                dst,
                            )
                        })
                    })
                    .flatten()
            })
            .collect();
        assert_eq!(
            tokens,
            vec![
                ("probe".to_owned(), position(source, authored), begin),
                (
                    "label".to_owned(),
                    position(source, authored + 6),
                    position(mapped.code.as_str(), generated + receiver.len() + 7)
                ),
            ],
            "complete named call map for {receiver}"
        );
    }
}
