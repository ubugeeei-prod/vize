use std::borrow::Cow;
use std::path::{Path, PathBuf};

use oxc_span::SourceType;
use vize_carton::{cstr, profile};

use crate::batch::error::{CorsaError, CorsaResult};
use crate::batch::source_map::{CompositeSourceMap, SfcSourceMap};

use super::VirtualFile;
use super::build::{
    RegisteredFile, VirtualBuildContext, mirrored_source_path, retain_source_content,
};
use super::passthrough::collect_passthrough_modules;

/// Build a virtual file for a `.jsx`/`.tsx` Vize component (#1497, opt-in).
pub(super) fn build_jsx_registered_file(
    path: &Path,
    source: Cow<'_, str>,
    context: VirtualBuildContext<'_>,
) -> CorsaResult<RegisteredFile> {
    let content = source.as_ref();
    let lang = jsx_lang_for_path(path);
    let generated = profile!(
        "canon.jsx.virtual_ts",
        super::jsx_codegen::generate_jsx_virtual_ts_with_native_props(
            path,
            content,
            lang,
            // A registered JSX source participates in the shared preamble
            // only when this project hoists it. Legacy projects retain the
            // plain JSX projection instead of calling an undeclared helper.
            context.virtual_ts_check_options.check_props && context.hoist_shared_preamble,
        )
    )?;
    let super::jsx_codegen::GeneratedJsxFile {
        code,
        mappings,
        diagnostics,
        unparsed,
    } = generated;

    // A `.jsx` module stays JavaScript: TypeScript decides from the project's
    // options and the file's own pragma whether it is checked.
    let (suffix, source_type) = match lang {
        vize_compiler_jsx::JsxLang::Jsx => ("js", SourceType::unambiguous()),
        vize_compiler_jsx::JsxLang::Tsx => ("ts", SourceType::ts()),
    };
    let rewritten = profile!(
        "canon.import.rewrite.jsx",
        context
            .rewriter
            .rewrite_with_missing_vue_policy_and_alias_policy(
                &code,
                source_type,
                path.parent(),
                true,
                context.alias_rewrite_policy,
            )
    );

    let blocks = vec![crate::batch::source_map::SfcBlockRange {
        start: 0,
        end: content.len() as u32,
        block_type: crate::batch::SfcBlockType::Script,
    }];
    let source_map =
        CompositeSourceMap::new_vue(SfcSourceMap::new(mappings, blocks), rewritten.source_map);
    let authored_vue_ts_specifiers = context
        .rewriter
        .collect_all_specifiers(&rewritten.code, source_type)
        .into_iter()
        .filter_map(|specifier| {
            specifier
                .strip_suffix(crate::batch::AUTHORED_VUE_TS_ALIAS_SENTINEL)
                .map(vize_carton::String::from)
        })
        .collect();
    let virtual_path = virtual_jsx_path(
        (context.project_root, context.virtual_root),
        path,
        context.canonical_path,
        suffix,
    )?;

    Ok(RegisteredFile {
        diagnostic_route: if unparsed {
            super::DiagnosticRoute::UnparsedSource
        } else {
            super::DiagnosticRoute::NativeCliAllowed
        },
        props_fallback: false,
        star_projection: None,
        file: VirtualFile {
            content: rewritten.code,
            source_map,
            original_path: path.to_path_buf(),
            virtual_path,
        },
        extra_virtual_files: Vec::new(),
        pre_rewrite_code: true,
        authored_vue_ts_specifiers,
        passthrough_files: collect_passthrough_modules(
            path,
            content,
            context.project_root,
            context.virtual_root,
            context.passthrough_probes(),
        ),
        diagnostics,
        // TypeScript reads a lowered `.jsx` as JavaScript and applies `checkJs`
        // itself, unlike a JavaScript `.vue` script block.
        unchecked_javascript: false,
        observes_javascript_twins: false,
        typed_router_import: false,
        empty_module_exports: false,
        module_exports: None,
        original_content: Some(retain_source_content(source)),
        dependency_syntax_facts: None,
        rewrite_syntax: None,
    })
}

fn jsx_lang_for_path(path: &Path) -> vize_compiler_jsx::JsxLang {
    if path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.ends_with(".tsx"))
    {
        vize_compiler_jsx::JsxLang::Tsx
    } else {
        vize_compiler_jsx::JsxLang::Jsx
    }
}

fn virtual_jsx_path(
    roots: (&Path, &Path),
    path: &Path,
    canonical: Option<&Path>,
    suffix: &str,
) -> CorsaResult<PathBuf> {
    let mut virtual_path = mirrored_source_path(roots, path, canonical)?;
    let file_name = virtual_path
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| {
            // A `.jsx` symlink mirrors at its target's name, which may end in
            // another extension. Lowered JavaScript is known by `.jsx.js`.
            if suffix == "js" && !name.ends_with(".jsx") {
                cstr!("{name}.jsx.{suffix}")
            } else {
                cstr!("{name}.{suffix}")
            }
        })
        .ok_or_else(|| CorsaError::PathError {
            path: path.to_path_buf(),
        })?;
    virtual_path.set_file_name(file_name.as_str());
    Ok(virtual_path)
}
