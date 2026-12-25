use crate::{CompileResult, CompilerOptions, template_syntax::resolve_template_syntax};
use vize_atelier_core::options::{BindingMetadata, CodegenMode, CustomElementMatcher};
use vize_compiler_ssr::{
    SsrCompilerExperimentalOptions, SsrCompilerOptions,
    compile_ssr_with_custom_elements_template_syntax_and_experimental_options,
};
use vize_compiler_vapor::{
    VaporCompilerExperimentalOptions, VaporCompilerOptions,
    compile_vapor_with_custom_elements_template_syntax_and_experimental_options,
};
use vize_compiler_vdom::{
    DomCompilerOptions,
    compile_template_with_custom_elements_template_syntax_codegen_and_experimental_options,
};
use vize_shared_lib::Allocator;

use super::{compiler_codegen_experimental_options, compiler_codegen_options, self_component_name};
use crate::wasm::ast::build_ast_json;
use crate::wasm::experimentals::{experimental_dom_options, experimental_flags};

pub(in crate::wasm) fn compile_internal(
    template: &str,
    opts: &CompilerOptions,
    vapor: bool,
    binding_metadata: Option<BindingMetadata>,
) -> Result<CompileResult, String> {
    let whitespace = crate::whitespace::resolve_whitespace(opts.whitespace.as_deref())?;
    whitespace.apply(|| compile_internal_scoped(template, opts, vapor, binding_metadata))
}

fn compile_internal_scoped(
    template: &str,
    opts: &CompilerOptions,
    vapor: bool,
    binding_metadata: Option<BindingMetadata>,
) -> Result<CompileResult, String> {
    let allocator = Allocator::new();
    let template_syntax = resolve_template_syntax(opts.template_syntax.as_deref())?;
    let (
        experimental_in_tag_comments,
        experimental_patterned_template,
        experimental_self_component,
    ) = experimental_flags(opts);

    if opts.ssr.unwrap_or(false) && !vapor && binding_metadata.is_none() {
        let ssr_opts = SsrCompilerOptions {
            is_ts: opts.is_ts.unwrap_or(false),
            custom_renderer: opts.custom_renderer.unwrap_or(false),
            experimental_in_tag_comments,
            experimental_patterned_template,
            component_name: self_component_name(opts).map(Into::into),
            ..Default::default()
        };
        let ssr_experimental_opts = SsrCompilerExperimentalOptions {
            component_name: self_component_name(opts).map(Into::into),
            self_component: experimental_self_component,
            source_map: opts.source_map.unwrap_or(false),
            source_map_filename: opts.filename.clone().map(Into::into),
        };
        let (root, errors, result) =
            compile_ssr_with_custom_elements_template_syntax_and_experimental_options(
                &allocator,
                template,
                ssr_opts,
                template_syntax,
                custom_elements(opts),
                ssr_experimental_opts,
            );
        let fatal: Vec<_> = errors
            .iter()
            .filter(|error| !error.is_recoverable())
            .collect();
        if !fatal.is_empty() {
            return Err(format!("SSR compile errors: {:?}", fatal));
        }
        return Ok(CompileResult {
            code: result.code.to_string(),
            preamble: result.preamble.to_string(),
            ast: build_ast_json(&root),
            map: parse_codegen_map(result.map)?,
            helpers: root.helpers.iter().map(|h| h.name().to_string()).collect(),
            templates: None,
            warnings: None,
        });
    }

    if vapor {
        let vapor_opts = VaporCompilerOptions {
            prefix_identifiers: opts.prefix_identifiers.unwrap_or(false),
            ssr: opts.ssr.unwrap_or(false),
            custom_renderer: opts.custom_renderer.unwrap_or(false),
            experimental_in_tag_comments,
            experimental_patterned_template,
            binding_metadata,
            is_ts: opts.is_ts.unwrap_or(false),
            ..Default::default()
        };
        let vapor_experimental_opts = VaporCompilerExperimentalOptions {
            component_name: self_component_name(opts).map(Into::into),
            self_component: experimental_self_component,
            source_map: opts.source_map.unwrap_or(false),
            source_map_filename: opts.filename.clone().map(Into::into),
            ..VaporCompilerExperimentalOptions::default()
        };
        let result = compile_vapor_with_custom_elements_template_syntax_and_experimental_options(
            &allocator,
            template,
            vapor_opts,
            template_syntax,
            custom_elements(opts),
            vapor_experimental_opts,
        );
        if !result.error_messages.is_empty() {
            return Err(result
                .error_messages
                .iter()
                .map(|s| s.as_str())
                .collect::<Vec<_>>()
                .join("\n"));
        }
        return Ok(CompileResult {
            code: result.code.to_string(),
            preamble: String::new(),
            ast: serde_json::json!({}),
            map: parse_codegen_map(result.map)?,
            helpers: vec![],
            templates: Some(
                result
                    .templates
                    .into_iter()
                    .map(|t| t.to_string())
                    .collect(),
            ),
            warnings: Some(
                result
                    .warning_messages
                    .into_iter()
                    .map(|w| w.to_string())
                    .collect(),
            ),
        });
    }

    let has_binding_metadata = binding_metadata.is_some();
    let dom_opts = DomCompilerOptions {
        mode: match opts.mode.as_deref() {
            Some("module") => CodegenMode::Module,
            _ => CodegenMode::Function,
        },
        prefix_identifiers: opts.prefix_identifiers.unwrap_or(has_binding_metadata),
        hoist_static: opts.hoist_static.unwrap_or(has_binding_metadata),
        cache_handlers: opts.cache_handlers.unwrap_or(has_binding_metadata),
        scope_id: opts.scope_id.clone().map(|s| s.into()),
        ssr: opts.ssr.unwrap_or(false),
        source_map: opts.source_map.unwrap_or(false),
        is_ts: opts.is_ts.unwrap_or(false),
        custom_renderer: opts.custom_renderer.unwrap_or(false),
        component_name: self_component_name(opts).map(Into::into),
        binding_metadata,
        inline: has_binding_metadata,
        ..experimental_dom_options(opts)
    };

    let (root, errors, result) =
        compile_template_with_custom_elements_template_syntax_codegen_and_experimental_options(
            &allocator,
            template,
            dom_opts,
            template_syntax,
            custom_elements(opts),
            compiler_codegen_options(opts, "template.vue"),
            compiler_codegen_experimental_options(opts),
        );
    let fatal: Vec<_> = errors
        .iter()
        .filter(|error| !error.is_recoverable())
        .collect();
    if !fatal.is_empty() {
        return Err(format!("Compile errors: {:?}", fatal));
    }
    let map = result
        .map
        .map(|map| serde_json::from_str(map.as_str()))
        .transpose()
        .map_err(|error| format!("Codegen emitted an invalid source map: {error}"))?;

    Ok(CompileResult {
        code: result.code.to_string(),
        preamble: result.preamble.to_string(),
        ast: build_ast_json(&root),
        map,
        helpers: root.helpers.iter().map(|h| h.name().to_string()).collect(),
        templates: None,
        warnings: None,
    })
}

fn parse_codegen_map<T: AsRef<str>>(map: Option<T>) -> Result<Option<serde_json::Value>, String> {
    map.map(|map| serde_json::from_str(map.as_ref()))
        .transpose()
        .map_err(|error| format!("Codegen emitted an invalid source map: {error}"))
}

fn custom_elements(opts: &CompilerOptions) -> CustomElementMatcher {
    CustomElementMatcher::from_patterns(crate::types::custom_element_patterns(
        opts.custom_elements.as_deref(),
    ))
}
