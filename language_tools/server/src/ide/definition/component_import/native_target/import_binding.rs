//! Authenticate a setup import at this component use before querying its module.

use oxc_ast::ast::{ImportDeclarationSpecifier, Statement};
use oxc_semantic::SemanticBuilder;
use vize_compiler_sfc::croquis::SfcScriptParses;
use vize_semantic::facts::components::{LocalComponentBinding, local_component_binding};
use vize_semantic::{Drawer, DrawerOptions, ScopeKind};
use vize_shared_lib::{camelize, capitalize};

use crate::ide::{IdeContext, template_scope};

pub(super) fn default_import_offset(ctx: &IdeContext<'_>, component_name: &str) -> Option<usize> {
    default_import(ctx, component_name).map(|(offset, _)| offset)
}

/// The authenticated default import's specifier offset in the document and its
/// parsed module specifier, which may sit on a later line than `from`.
pub(super) fn default_import(
    ctx: &IdeContext<'_>,
    component_name: &str,
) -> Option<(usize, String)> {
    // A regular script's module imports are not exposed to its template by
    // name. Options registrations need a separate closed registration proof;
    // the existing synchronous registration routes remain responsible for them.
    let descriptor = ctx.descriptor()?;
    let setup = descriptor.script_setup.as_ref()?;
    let ordinary;
    let (croquis, offset, template_start) = if template_scope::pug::is_pug(ctx) {
        let (croquis, offset) = template_scope::pug::analyzed(ctx)?;
        (croquis, offset, None)
    } else {
        ordinary = template_scope::analyze(ctx)?;
        (
            &ordinary.0,
            u32::try_from(ctx.offset.checked_sub(ordinary.1)?).ok()?,
            Some(ordinary.1),
        )
    };
    if !croquis.pattern_diagnostics.is_empty() {
        return None;
    }
    let usage = croquis
        .component_usages
        .iter()
        .filter(|usage| {
            usage.start <= offset
                && offset <= usage.end
                && super::super::component_names_match(usage.name.as_str(), component_name)
        })
        .min_by_key(|usage| usage.end.saturating_sub(usage.start))?;
    // A lexical `<Child/>` inside an attribute string is not this element's
    // tag. Authenticate the parsed tag token or a property this use owns.
    let name_start = usage.start.checked_add(1)?;
    let name_end = name_start.checked_add(u32::try_from(usage.name.len()).ok()?)?;
    if !(name_start..=name_end).contains(&offset) {
        let authored =
            crate::ide::definition::helpers::raw_attribute_with_source_span_at_offset(ctx)?;
        let property_start = match template_start {
            Some(start) => u32::try_from(authored.name_start.checked_sub(start)?).ok()?,
            None => template_scope::pug::source_offset_to_html(ctx, authored.name_start)?,
        };
        if !usage.props.iter().any(|prop| prop.start == property_start) {
            return None;
        }
    }
    let tag = usage.name.as_str();
    if vize_semantic::builtins::is_runtime_builtin_component(tag)
        || matches!(tag, "Component" | "component")
    {
        return None;
    }

    let allocator = vize_shared_lib::Allocator::new();
    let scripts = SfcScriptParses::new(
        &allocator,
        descriptor,
        SfcScriptParses::compile_language,
        None,
    );
    let parsed = scripts.script_setup()?;
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    // The parser accepts duplicate value declarations in an editor buffer.
    // Neither the last recorded span nor a static-import inventory can prove
    // which binding owns that name until semantic early errors are checked.
    let semantic = SemanticBuilder::new_compiler().build(&parsed.program);
    if !semantic.diagnostics.is_empty() {
        return None;
    }
    let mut drawer = Drawer::with_options(DrawerOptions::full());
    drawer.draw_script_setup_parsed(
        &setup.content,
        setup.attrs.get("generic").map(|value| value.as_ref()),
        parsed,
    );
    let bindings = drawer.finish();
    let camel = camelize(tag);
    let pascal = capitalize(camel.as_str());
    // Match Canon's actual value-binding precedence, stopping at an existing
    // non-import rather than falling through to a different spelling's import.
    let selected = [pascal.as_str(), camel.as_str(), tag]
        .into_iter()
        .find(|name| bindings.bindings.bindings.contains_key(*name))?;
    if !matches!(
        local_component_binding(&bindings, selected),
        LocalComponentBinding::StaticImport
    ) {
        return None;
    }
    if croquis
        .scopes
        .bindings_visible_from(usage.scope_id)
        .iter()
        .any(|(name, _, kind)| {
            *name == selected
                && matches!(
                    kind,
                    ScopeKind::VFor
                        | ScopeKind::VSlot
                        | ScopeKind::VMatch
                        | ScopeKind::VWhen
                        | ScopeKind::Callback
                        | ScopeKind::EventHandler
                )
        })
    {
        return None;
    }
    let selected_span = crate::ide::definition::facts::binding_span(&bindings, selected)?;
    for statement in &parsed.program.body {
        let Statement::ImportDeclaration(import) = statement else {
            continue;
        };
        if import.import_kind.is_type() || import.phase.is_some() || import.with_clause.is_some() {
            continue;
        }
        let Some(specifiers) = import.specifiers.as_ref() else {
            continue;
        };
        for specifier in specifiers {
            let local = match specifier {
                ImportDeclarationSpecifier::ImportDefaultSpecifier(specifier) => &specifier.local,
                ImportDeclarationSpecifier::ImportSpecifier(specifier)
                    if !specifier.import_kind.is_type()
                        && specifier.imported.name().as_str() == "default" =>
                {
                    &specifier.local
                }
                _ => continue,
            };
            if local.name.as_str() == selected
                && selected_span == (local.span.start, local.span.end)
            {
                // Import exclusions permit merging in TypeScript's type/value
                // namespaces, so diagnostics alone do not prove uniqueness.
                let scoping = semantic.semantic.scoping();
                let symbol = scoping.get_root_binding(local.name)?;
                if scoping.symbol_span(symbol) != local.span
                    || !scoping.symbol_redeclarations(symbol).is_empty()
                {
                    return None;
                }
                let offset = setup
                    .loc
                    .start
                    .checked_add(import.source.span.start as usize + 1)?;
                return Some((offset, import.source.value.to_string()));
            }
        }
    }
    None
}

#[cfg(test)]
mod tests;
