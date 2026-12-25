//! Shared SFC render output assembly.

use crate::module_map::{Runs, apply_edits};
use crate::types::{CssModuleMapping, SfcCompileOptions, SfcError, css_modules_object_literal};
use vize_atelier_core::CodegenOptions;
use vize_carton::{String, ToCompactString, cstr};
use vize_compiler_emitter::module::RenderFunctionName;

fn create_standalone_import_warning() -> SfcError {
    SfcError {
        message: "Standalone SFC output still contains non-Vue ES module imports; CDN evaluation requires those dependencies to be provided separately."
            .to_compact_string(),
        code: Some("STANDALONE_EXTERNAL_IMPORT".to_compact_string()),
        loc: None,
    }
}

fn rewrite_runtime_import_line(
    trimmed: &str,
    runtime_module_name: &str,
    runtime_global_name: &str,
) -> Option<String> {
    let rest = trimmed.strip_prefix("import {")?;
    let (specifiers, rest) = rest.split_once("} from ")?;
    let source = rest.trim().trim_end_matches(';');
    let mut expected_double = String::default();
    vize_shared_lib::js_string::push_js_string_literal(&mut expected_double, runtime_module_name);
    let expected_single = cstr!("'{runtime_module_name}'");
    // A raw single-quote wrapper is canonical only without characters whose
    // authored spelling must be escaped. Otherwise the string value can name
    // a different module (literal backslash+n versus an actual newline).
    let matches_single = source == expected_single
        && !runtime_module_name
            .chars()
            .any(|character| matches!(character, '\\' | '\'' | '\r' | '\n'));
    // Generated canonical spellings need no parser after literal comparison.
    // An authored equivalent may use single-quote or Unicode escapes instead.
    if source != expected_double
        && !matches_single
        && (!source.contains('\\')
            || !crate::compile_script::import_utils::import_block_has_source(
                trimmed,
                runtime_module_name,
            ))
    {
        return None;
    }

    let bindings: Vec<_> = specifiers
        .split(',')
        .filter_map(|specifier| {
            let specifier = specifier.trim();
            let specifier = specifier.strip_prefix("type ").unwrap_or(specifier).trim();
            if specifier.is_empty() {
                return None;
            }

            if let Some((imported, local)) = specifier.split_once(" as ") {
                Some(cstr!("{}: {}", imported.trim(), local.trim()))
            } else {
                Some(specifier.to_compact_string())
            }
        })
        .collect();

    if bindings.is_empty() {
        return Some(String::default());
    }

    let mut joined = String::default();
    for (index, binding) in bindings.iter().enumerate() {
        if index > 0 {
            joined.push_str(", ");
        }
        joined.push_str(binding);
    }

    Some(cstr!("const {{ {} }} = {}", joined, runtime_global_name))
}

/// The standalone module, whether it keeps external imports, and (with a
/// `runs` to fill) its provenance in `code`: kept lines are copies and a
/// rewritten line is anchored at the line it replaced (P3-9 source maps).
fn rewrite_module_sfc_to_standalone(
    code: &str,
    runtime_module_name: &str,
    runtime_global_name: &str,
    mut runs: Option<&mut Runs>,
) -> (String, bool) {
    let mut output = String::with_capacity(code.len());
    let mut has_external_imports = false;

    for line in code.lines() {
        let start = line.as_ptr() as usize - code.as_ptr() as usize;
        let trimmed = line.trim();
        if trimmed.starts_with("import ") {
            if let Some(rewritten) =
                rewrite_runtime_import_line(trimmed, runtime_module_name, runtime_global_name)
            {
                if !rewritten.is_empty() {
                    if let Some(runs) = runs.as_deref_mut() {
                        runs.point(output.len(), start);
                    }
                    output.push_str(&rewritten);
                    output.push('\n');
                }
                continue;
            }
            has_external_imports = true;
        }

        let mut rewritten = line
            .replace("export function render(", "function render(")
            .replace("export function ssrRender(", "function ssrRender(");
        if let Some(index) = rewritten.find("export default")
            && rewritten
                .get(..index)
                .is_some_and(|before| before.trim().is_empty())
        {
            rewritten.replace_range(index..index + "export default".len(), "return");
        }
        if let Some(runs) = runs.as_deref_mut() {
            if rewritten == line {
                // With its newline, so unchanged lines stay one run.
                runs.copy_line(output.len(), code, line);
            } else {
                runs.point(output.len(), start);
            }
        }
        output.push_str(&rewritten);
        output.push('\n');
    }

    (output, has_external_imports)
}

/// Rewrite the module for the standalone output mode. With a source map
/// requested, a rewrite returns its provenance in the module it replaced.
pub(super) fn finalize_output_mode(
    code: &mut String,
    warnings: &mut Vec<SfcError>,
    options: &SfcCompileOptions,
    codegen_options: &CodegenOptions,
) -> Option<Runs> {
    if !options.script.inline_template {
        return None;
    }

    let mut runs = codegen_options.source_map.then(Runs::default);
    let (rewritten, has_external_imports) = rewrite_module_sfc_to_standalone(
        code,
        codegen_options.runtime_module_name.as_str(),
        codegen_options.runtime_global_name.as_str(),
        runs.as_mut(),
    );
    *code = rewritten;

    if has_external_imports {
        warnings.push(create_standalone_import_warning());
    }
    runs
}

pub(crate) fn rewrite_client_render_for_sfc_main(template_code: &str) -> String {
    if template_code.contains("export function render(") {
        return template_code
            .replacen("export function render(", "function _sfc_render(", 1)
            .to_compact_string();
    }

    if template_code.contains("function render(") {
        return template_code
            .replacen("function render(", "function _sfc_render(", 1)
            .to_compact_string();
    }

    template_code.to_compact_string()
}

/// [`rewrite_client_render_for_sfc_main`] with the result's provenance in
/// `template_code`: the renamed signature is anchored where the signature it
/// replaced starts, which is where the template codegen anchors the render
/// function, and everything else is a copy.
pub(crate) fn rewrite_client_render_traced(template_code: &str) -> (String, Runs) {
    let signature = ["export function render(", "function render("]
        .into_iter()
        .find_map(|authored| {
            let start = template_code.find(authored)?;
            Some((start, start + authored.len(), "function _sfc_render("))
        });
    apply_edits(template_code, signature)
}

pub(crate) fn append_css_modules_assignment(
    code: &mut String,
    target: &str,
    css_modules: &[CssModuleMapping],
) {
    if css_modules.is_empty() {
        return;
    }

    code.push_str(target);
    code.push_str(".__cssModules = ");
    code.push_str(&css_modules_object_literal(css_modules, ""));
    code.push('\n');
}

pub(crate) fn append_component_render_export(
    code: &mut String,
    target: &str,
    render: RenderFunctionName,
    css_modules: &[CssModuleMapping],
) {
    code.push_str(target);
    code.push('.');
    code.push_str(render.component_field());
    code.push_str(" = ");
    code.push_str(render.as_str());
    code.push('\n');
    append_css_modules_assignment(code, target, css_modules);
    code.push_str("export default ");
    code.push_str(target);
    code.push('\n');
}

#[cfg(test)]
mod tests {
    use super::{
        RenderFunctionName, String, append_component_render_export,
        rewrite_client_render_for_sfc_main, rewrite_client_render_traced,
    };

    #[test]
    fn traced_client_render_rewrite_emits_the_untraced_bytes() {
        for code in [
            "import { h } from \"vue\"\nexport function render(_ctx, _cache) {\n  return h(\"p\")\n}\n",
            "function render(_ctx, _cache) {\n  return null\n}\n",
            "const render = 1\n",
            "",
        ] {
            let (traced, runs) = rewrite_client_render_traced(code);
            assert_eq!(traced, rewrite_client_render_for_sfc_main(code));
            assert_eq!(runs.clone().verified(&traced, code), runs);
        }
        // The signature keeps the anchor of the one it replaced.
        let (traced, runs) = rewrite_client_render_traced("\nexport function render() {}\n");
        assert_eq!(traced, "\nfunction _sfc_render() {}\n");
        assert_eq!(
            [
                runs.lookup(0),
                runs.lookup(1),
                runs.lookup(2),
                runs.lookup(22)
            ],
            [Some(0), Some(1), None, Some(24)]
        );
    }

    #[test]
    fn shared_render_vocabulary_preserves_all_legacy_module_bytes() {
        for (render, expected) in [
            (
                RenderFunctionName::Render,
                "component.render = render\nexport default component\n",
            ),
            (
                RenderFunctionName::ComponentRender,
                "component.render = _sfc_render\nexport default component\n",
            ),
            (
                RenderFunctionName::SsrRender,
                "component.ssrRender = ssrRender\nexport default component\n",
            ),
        ] {
            let mut code = String::default();
            append_component_render_export(&mut code, "component", render, &[]);
            assert_eq!(code.as_str(), expected);
        }
    }
}
