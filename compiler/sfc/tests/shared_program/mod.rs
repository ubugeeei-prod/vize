//! Complete original public call; expected packets are frozen from predecessor0af.
use serde_json::{Value, json};
use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_compiler_sfc::{
    PropsDestructure, ScriptCompileOptions, SfcCompileExperimentalOptions, SfcCompileOptions,
    SfcParseOptions, SfcScriptOutputMode, StyleCompileOptions, TemplateCompileOptions,
    compile_sfc_for_adapter, compile_sfc_for_adapter_with_nuxt_page_meta, parse_sfc,
};

pub fn capture(case: &Value, filename: &str, target: &str, source_map: bool) -> Value {
    let source = case["source"].as_str().expect("case source");
    let nuxt_page_meta = case["nuxtPageMeta"].as_bool().expect("nuxtPageMeta");
    let parse = SfcParseOptions {
        filename: filename.into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone());
    let is_ts = case["outputTypeScript"].as_bool().unwrap_or_else(|| {
        descriptor.as_ref().is_ok_and(|descriptor| {
            descriptor
                .script
                .iter()
                .chain(descriptor.script_setup.iter())
                .any(|script| matches!(script.lang.as_deref(), Some("ts" | "tsx")))
        })
    });
    let options = SfcCompileOptions {
        parse: parse.clone(),
        script: ScriptCompileOptions {
            id: Some(filename.into()),
            is_ts,
            // The frozen predecessor call used False; Vue3.5 now defaults to True.
            props_destructure: PropsDestructure::False,
            ..Default::default()
        },
        template: TemplateCompileOptions {
            id: Some(filename.into()),
            ssr: target == "ssr",
            is_ts,
            ..Default::default()
        },
        style: StyleCompileOptions {
            id: filename.into(),
            source_map,
            ..Default::default()
        },
        vapor: target == "vapor",
        scope_id: None,
    };
    let codegen_options = CodegenOptions {
        source_map,
        ..Default::default()
    };
    let template_syntax = TemplateSyntaxMode::Standard;
    let custom_elements = CustomElementMatcher::default();
    let script_output = SfcScriptOutputMode::SeparateTemplate;
    let experimental_options = SfcCompileExperimentalOptions::default();
    let entrypoint = if nuxt_page_meta {
        "compile_sfc_for_adapter_with_nuxt_page_meta"
    } else {
        "compile_sfc_for_adapter"
    };
    let mut row = json!({
        "id": case["id"], "target": target, "sourceMap": source_map,
        "entrypoint": entrypoint,
        "publicOptions": {
            "parseOptionsDebug": format!("{parse:?}"),
            "sfcCompileOptionsDebug": format!("{options:?}"),
            "codegenOptionsDebug": format!("{codegen_options:?}"),
            "templateSyntaxDebug": format!("{template_syntax:?}"),
            "customElementsDebug": format!("{custom_elements:?}"),
            "scriptOutputDebug": format!("{script_output:?}"),
            "experimentalOptionsDebug": nuxt_page_meta.then(|| format!("{experimental_options:?}")),
        },
    });
    match descriptor {
        Ok(descriptor) => {
            row["parseResult"] = json!({"Ok": null});
            let result = if nuxt_page_meta {
                compile_sfc_for_adapter_with_nuxt_page_meta(
                    &descriptor,
                    options,
                    template_syntax,
                    custom_elements,
                    codegen_options,
                    script_output,
                    experimental_options,
                )
            } else {
                compile_sfc_for_adapter(
                    &descriptor,
                    options,
                    template_syntax,
                    custom_elements,
                    codegen_options,
                    script_output,
                )
            };
            row["result"] = serde_json::to_value(result).expect("complete public Result JSON");
        }
        Err(error) => {
            row["parseResult"] = json!({"Err": error});
        }
    }
    row
}
