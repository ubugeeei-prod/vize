//! Component-module assembly for hosts that execute emitted SFC output directly.

use crate::module_shape::{SfcModuleShape, analyze_module_shape};

/// The result of assembling compiler output into a component module.
///
/// `exports_component` is false when the input does not have a component shape
/// the assembler can normalize without changing user bindings. This mirrors the
/// JavaScript builders: output is still returned, but the caller can reject it
/// instead of discovering a missing default export at runtime.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SfcComponentAssembly {
    pub code: vize_carton::String,
    pub exports_component: bool,
}

/// Why component-module assembly can fail.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SfcComponentAssemblyError {
    /// The emitted module parses as neither TypeScript nor TSX.
    UnparseableModule,
    /// A caller supplied export offsets that do not describe this module.
    InvalidExportGeometry,
}

impl std::fmt::Display for SfcComponentAssemblyError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UnparseableModule => {
                formatter.write_str("emitted SFC module could not be parsed")
            }
            Self::InvalidExportGeometry => formatter
                .write_str("module shape export offsets do not describe the emitted SFC module"),
        }
    }
}

impl std::error::Error for SfcComponentAssemblyError {}

/// Assemble emitted compiler output into the component module a host can
/// execute directly.
///
/// `scope_id` is the raw scope id used by `SfcCompileOptions::scope_id`, without
/// the `data-v-` prefix. Pass it only when the SFC has a scoped style block;
/// this function adds the runtime `__scopeId` metadata the bundler plugins
/// otherwise append in JavaScript.
///
/// This performs the component-export part of the builders' output assembly:
/// an inline default export is bound to `_sfc_main` so metadata can be attached,
/// and a template-only named `render`/`ssrRender` export is wrapped in a
/// default component object. Style extraction/imports, HMR, custom blocks and
/// template asset URL rewriting remain host responsibilities.
pub fn assemble_sfc_component_output(
    code: &str,
    scope_id: Option<&str>,
) -> Result<SfcComponentAssembly, SfcComponentAssemblyError> {
    let shape = analyze_module_shape(code).ok_or(SfcComponentAssemblyError::UnparseableModule)?;
    assemble_sfc_component_output_with_shape(code, &shape, scope_id)
}

/// [`assemble_sfc_component_output`] for a caller that already derived `shape`
/// from exactly the same bytes, for example through [`crate::module_shape::finalize_module_output`]
/// or [`crate::module_shape::finalize_module_output_with_map`].
pub fn assemble_sfc_component_output_with_shape(
    code: &str,
    shape: &SfcModuleShape,
    scope_id: Option<&str>,
) -> Result<SfcComponentAssembly, SfcComponentAssemblyError> {
    let mut output = vize_carton::String::from(code);
    let scope_id = scope_id.filter(|id| !id.is_empty());
    let mut exports_component = false;

    if shape.has_default_export && !shape.has_sfc_main_defined {
        let default_binding = bind_default_export(&mut output, shape)?;
        if let Some(scope_id) = scope_id {
            push_scope_id_assignment(&mut output, default_binding.component(), scope_id);
        }
        default_binding.append_export(&mut output);
        exports_component = true;
    } else if shape.has_default_export {
        exports_component = shape.default_export_is_sfc_main;
        if exports_component && let Some(scope_id) = scope_id {
            push_scope_id_assignment(&mut output, "_sfc_main", scope_id);
        }
    } else if !shape.has_sfc_main_defined {
        let render = shape
            .named_render_export_local
            .as_deref()
            .map(|local| ("render", local))
            .or_else(|| {
                shape
                    .named_ssr_render_export_local
                    .as_deref()
                    .map(|local| ("ssrRender", local))
            });
        if let Some((exported, local)) = render {
            output.push_str("\nconst _sfc_main = { ");
            output.push_str(exported);
            output.push_str(": ");
            output.push_str(local);
            if let Some(scope_id) = scope_id {
                output.push_str(", __scopeId: \"data-v-");
                output.push_str(scope_id);
                output.push('\"');
            }
            output.push_str(" };\nexport default _sfc_main;");
            exports_component = true;
        }
    }

    Ok(SfcComponentAssembly {
        code: output,
        exports_component,
    })
}

#[derive(Clone, Copy)]
enum DefaultBinding<'a> {
    SfcMain,
    Live(&'a str),
}

impl<'a> DefaultBinding<'a> {
    fn component(self) -> &'a str {
        match self {
            Self::SfcMain => "_sfc_main",
            Self::Live(local) => local,
        }
    }

    fn append_export(self, output: &mut vize_carton::String) {
        match self {
            Self::SfcMain => output.push_str("\nexport default _sfc_main;"),
            Self::Live(local) => {
                output.push_str("\nexport { ");
                output.push_str(local);
                output.push_str(" as default };");
            }
        }
    }
}

fn bind_default_export<'a>(
    output: &mut vize_carton::String,
    shape: &'a SfcModuleShape,
) -> Result<DefaultBinding<'a>, SfcComponentAssemblyError> {
    let (start, keyword_end, end) = validated_export_geometry(output, shape)?;
    if shape.default_export_is_declaration {
        if let Some(local) = shape.default_export_local.as_deref() {
            // A named `export default function/class` introduces a live module
            // binding. Keep that binding as the default export instead of
            // snapshotting it into `_sfc_main` before later reassignment.
            let declaration_start = horizontal_space_end(output, keyword_end);
            output.replace_range(start..declaration_start, "");
            return Ok(DefaultBinding::Live(local));
        }
        // Anonymous function/class declarations do not need a semicolon in
        // their original declaration form. As a `const` initializer they do:
        // otherwise a following parenthesized statement becomes a call.
        if declaration_needs_terminator(output, end) {
            output.insert_str(end, ";");
        }
        output.replace_range(start..keyword_end, "const _sfc_main =");
    } else {
        output.replace_range(start..keyword_end, "const _sfc_main =");
    }
    Ok(DefaultBinding::SfcMain)
}

fn declaration_needs_terminator(code: &str, end: usize) -> bool {
    let (Some(before), Some(after)) = (code.get(..end), code.get(end..)) else {
        return false;
    };
    !before.trim_end().ends_with(';') && !after.trim_start().starts_with(';')
}

fn horizontal_space_end(code: &str, mut cursor: usize) -> usize {
    while matches!(code.as_bytes().get(cursor), Some(b' ' | b'\t')) {
        cursor += 1;
    }
    cursor
}

fn validated_export_geometry(
    code: &str,
    shape: &SfcModuleShape,
) -> Result<(usize, usize, usize), SfcComponentAssemblyError> {
    let invalid = || SfcComponentAssemblyError::InvalidExportGeometry;
    let start =
        usize::try_from(shape.default_export_start.ok_or_else(invalid)?).map_err(|_| invalid())?;
    let keyword_end = usize::try_from(shape.default_export_keyword_end.ok_or_else(invalid)?)
        .map_err(|_| invalid())?;
    let end =
        usize::try_from(shape.default_export_end.ok_or_else(invalid)?).map_err(|_| invalid())?;
    if start > keyword_end || keyword_end > end || end > code.len() {
        return Err(invalid());
    }
    let keyword_pair = code.get(start..keyword_end).ok_or_else(invalid)?;
    if !keyword_pair.starts_with("export") || !keyword_pair.ends_with("default") {
        return Err(invalid());
    }
    Ok((start, keyword_end, end))
}

fn push_scope_id_assignment(output: &mut vize_carton::String, component: &str, scope_id: &str) {
    output.push('\n');
    output.push_str(component);
    output.push_str(".__scopeId = \"data-v-");
    output.push_str(scope_id);
    output.push_str("\";");
}

#[cfg(test)]
mod tests;
