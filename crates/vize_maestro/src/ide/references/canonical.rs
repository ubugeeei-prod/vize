use oxc_ast::ast::{BindingPattern, Statement, VariableDeclarationKind};
use oxc_span::SourceType;
use tower_lsp::lsp_types::Location;
use vize_canon::CorsaBridge;
use vize_croquis::{Drawer, DrawerOptions};
use vize_l0::{Allocator, FxHashSet};

use vize_relief::BindingType;

use super::ReferencesService;
use crate::ide::{IdeContext, corsa_support};

mod local_binding;
#[cfg(test)]
mod private_tests;

/// Unlike the name-based reference gate, rename needs an exact declaration
/// which the structural selector must prove belongs to this cursor's symbol.
pub(super) fn private_setup_rename_declaration(
    ctx: &IdeContext<'_>,
) -> Option<(vize_l0::String, (usize, usize))> {
    if corsa_support::is_component_attribute_query(ctx)
        || ctx.uri.path().ends_with(".art.vue")
        || ctx.state.legacy_vue2_enabled()
        || ctx.state.patterned_template_enabled()
        || !matches!(
            ctx.block_type,
            Some(
                crate::virtual_code::BlockType::ScriptSetup
                    | crate::virtual_code::BlockType::Template
            )
        )
        || ctx
            .virtual_docs
            .as_ref()
            .is_some_and(|documents| documents.art_templates.iter().any(Option::is_some))
    {
        return None;
    }
    let descriptor = ctx.descriptor()?;
    let setup = descriptor.script_setup.as_ref()?;
    let template = descriptor.template.as_ref()?;
    if descriptor.script.is_some()
        || !descriptor.styles.is_empty()
        || !descriptor.custom_blocks.is_empty()
        || setup.src.is_some()
        || setup.attrs.contains_key("generic")
        || template.src.is_some()
        || !vize_l1::container::lang::is_html_template(template.lang.as_deref())
        || ctx.content.get(setup.loc.start..setup.loc.end)? != setup.content.as_ref()
    {
        return None;
    }
    let source_type = match setup.lang.as_deref() {
        Some("ts") => SourceType::ts(),
        None | Some("js") => SourceType::mjs(),
        _ => return None,
    };
    let name = ReferencesService::get_word_at_offset(&ctx.content, ctx.offset)?;
    if crate::ide::definition::helpers::find_import_path(ctx, &name).is_some() {
        return None;
    }
    let allocator = Allocator::default();
    let parsed = vize_croquis::script_parser::parse_program_for_analysis(
        &allocator,
        &setup.content,
        source_type,
    );
    if parsed.fatal_error
        || !parsed.diagnostics.is_empty()
        || local_binding::rename_hazard(&parsed.program)
    {
        return None;
    }
    let mut declaration = None;
    for statement in &parsed.program.body {
        let variables = match statement {
            Statement::VariableDeclaration(variables) => variables,
            Statement::ImportDeclaration(_)
            | Statement::ExpressionStatement(_)
            | Statement::EmptyStatement(_) => continue,
            // Exported, function, class, namespace and type declarations keep
            // their existing project-aware route in this first private slice.
            _ => return None,
        };
        for variable in &variables.declarations {
            let BindingPattern::BindingIdentifier(id) = &variable.id else {
                return None;
            };
            if id.name != name.as_str() {
                continue;
            }
            if variables.kind != VariableDeclarationKind::Const
                || variables.declare
                || variable.init.is_none()
                || declaration.is_some()
            {
                return None;
            }
            declaration = Some((
                setup.loc.start.checked_add(id.span.start as usize)?,
                setup.loc.start.checked_add(id.span.end as usize)?,
            ));
        }
    }
    let declaration = declaration?;
    if ctx.content.get(declaration.0..declaration.1)? != name.as_str() {
        return None;
    }
    let mut drawer = Drawer::with_options(DrawerOptions::full());
    drawer.analyze_script_setup_program(&parsed.program, &setup.content, None);
    let croquis = drawer.finish();
    if !croquis.macros.all_calls().is_empty()
        || croquis.macros.has_top_level_await()
        || !matches!(
            croquis.get_binding_type(&name),
            Some(binding) if is_setup_local(binding) || binding == BindingType::LiteralConst
        )
    {
        return None;
    }
    Some((name.into(), declaration))
}

/// A proven private setup symbol has no workspace reference identity. Reuse
/// lexical symbols and generator links instead of starting native name search.
pub(super) fn setup_local_references(
    ctx: &IdeContext<'_>,
    include_declaration: bool,
) -> Option<Vec<Location>> {
    if corsa_support::is_component_attribute_query(ctx)
        || ctx.uri.path().ends_with(".art.vue")
        || ctx
            .virtual_docs
            .as_ref()
            .is_some_and(|documents| documents.art_templates.iter().any(Option::is_some))
        || !matches!(
            setup_local_binding_type(ctx),
            Some(binding) if is_setup_local(binding) || binding == BindingType::LiteralConst
        )
    {
        return None;
    }
    let descriptor = ctx.descriptor()?;
    if descriptor.script.is_some() || descriptor.template.is_none() {
        return None;
    }
    ReferencesService::references(ctx, include_declaration)
}

/// Keep independent setup locals on the inexpensive existing surface.
fn is_script_setup_local_binding(ctx: &IdeContext<'_>) -> bool {
    setup_local_binding_type(ctx).is_some_and(is_setup_local)
}

fn is_setup_local(binding: BindingType) -> bool {
    matches!(
        binding,
        BindingType::SetupLet
            | BindingType::SetupMaybeRef
            | BindingType::SetupRef
            | BindingType::SetupReactiveConst
            | BindingType::SetupConst
    )
}

/// The setup binding kind of a name that no import or macro exposes beyond
/// this SFC. A shorthand object binding also names its source property, so its
/// native references may cross modules even though the variable is not exported.
fn setup_local_binding_type(ctx: &IdeContext<'_>) -> Option<BindingType> {
    let word = ReferencesService::get_word_at_offset(&ctx.content, ctx.offset)?;
    if crate::ide::definition::helpers::find_import_path(ctx, &word).is_some() {
        return None;
    }
    let descriptor = ctx.descriptor()?;
    let script_setup = descriptor.script_setup.as_ref()?;
    // Reuse the original analysis parse for the pattern decision and Croquis.
    let allocator = Allocator::default();
    let parsed = vize_croquis::script_parser::parse_program_for_analysis(
        &allocator,
        &script_setup.content,
        SourceType::from_path("script.ts").unwrap_or_default(),
    );
    if parsed.fatal_error
        || !parsed.diagnostics.is_empty()
        || local_binding::property_linked(&parsed.program, &word)
    {
        return None;
    }
    let mut analyzer = Drawer::with_options(DrawerOptions::full());
    analyzer.analyze_script_setup_program(&parsed.program, &script_setup.content, None);
    let croquis = analyzer.finish();
    if croquis.macros.define_expose().is_some()
        || croquis
            .macros
            .models()
            .iter()
            .any(|model| model.local_name == word.as_str())
    {
        return None;
    }
    croquis.get_binding_type(&word)
}

/// Query the project-aware canonical Vue document before the block-local
/// virtual documents so references can cross SFC boundaries.
pub(super) async fn references(
    ctx: &IdeContext<'_>,
    include_declaration: bool,
    bridge: Option<&CorsaBridge>,
) -> Option<Vec<Location>> {
    let bridge = bridge?;
    if !bridge.is_initialized() {
        return None;
    }
    // An independent `<script setup>` local is invisible to other modules, so
    // its references live in this SFC and the already-open project surface;
    // materializing every workspace SFC for it takes minutes on a
    // component-library-sized workspace and cannot add hits.
    let document = if is_script_setup_local_binding(ctx) {
        corsa_support::open_canonical_virtual_navigation_project_document_strict(ctx, bridge)
            .await
            .ok()
            .flatten()?
    } else {
        corsa_support::open_canonical_virtual_workspace_document(ctx, bridge).await?
    };
    let attribute = corsa_support::component_attribute_position(ctx, &document);
    let (line, character) = match attribute {
        Some(Some(position)) => position,
        Some(None) => return Some(Vec::new()),
        None => {
            let position =
                corsa_support::canonical_symbol_position(&document, &ctx.content, ctx.offset)?;
            let Some(position) = corsa_support::local_binding_reference_position(
                ctx,
                &document,
                &document.request_uri,
                position,
            ) else {
                return Some(Vec::new());
            };
            position
        }
    };
    let mut locations = bridge
        .references(&document.request_uri, line, character, include_declaration)
        .await
        .ok()?;
    let (prop_locations, _) =
        component_prop_references(ctx, bridge, &document, line, character, include_declaration)
            .await;
    locations.extend(prop_locations);
    let mut linked = linked_positions(ctx, &document, &locations);
    if attribute.is_none() {
        for mut position in corsa_support::materialized_semantic_positions(
            ctx.state, &document, ctx.uri, ctx.offset,
        ) {
            let Some((line, character)) = corsa_support::local_binding_reference_position(
                ctx,
                &document,
                &position.request_uri,
                (position.line, position.character),
            ) else {
                return Some(Vec::new());
            };
            position.line = line;
            position.character = character;
            linked.insert(position);
        }
    }
    linked.remove(&corsa_support::CanonicalSemanticPosition {
        request_uri: document.request_uri.clone(),
        line,
        character,
    });
    if !include_declaration {
        let discovery = bridge
            .references(&document.request_uri, line, character, true)
            .await
            .ok()?;
        linked.extend(linked_positions(ctx, &document, &discovery));
    }
    for position in linked {
        let extra = bridge
            .references(
                &position.request_uri,
                position.line,
                position.character,
                include_declaration,
            )
            .await
            .ok()?;
        locations.extend(extra);
    }
    let mut mapped = corsa_support::map_canonical_corsa_locations(ctx, &document, locations);
    mapped.extend(style_locations(ctx, &document, &mapped));
    mapped.sort_by(|left, right| {
        left.uri
            .as_str()
            .cmp(right.uri.as_str())
            .then(left.range.start.line.cmp(&right.range.start.line))
            .then(left.range.start.character.cmp(&right.range.start.character))
            .then(left.range.end.line.cmp(&right.range.end.line))
            .then(left.range.end.character.cmp(&right.range.end.character))
    });
    mapped.dedup_by(|left, right| left.uri == right.uri && left.range == right.range);
    Some(mapped)
}

async fn component_prop_references(
    ctx: &IdeContext<'_>,
    bridge: &CorsaBridge,
    document: &corsa_support::CanonicalVirtualDocument,
    line: u32,
    character: u32,
    include_declaration: bool,
) -> (Vec<vize_canon::LspLocation>, bool) {
    let mut matches = corsa_support::matching_component_prop_navigation_positions(
        ctx,
        bridge,
        document,
        &document.request_uri,
        line,
        character,
    )
    .await;
    if matches.names.is_empty() {
        return (Vec::new(), false);
    }
    let has_component_prop_navigation = !matches.positions.is_empty();

    // A query on the parent attribute reaches the child's declaration, but
    // TypeScript does not follow that edge onward to the child's template
    // binding. Ask for references at the mapped declaration as well.
    let mut positions = matches.positions.clone();
    positions.extend(matches.authored_definition_positions(ctx, document, true));
    positions.sort_by(|left, right| {
        (&left.request_uri, left.line, left.character).cmp(&(
            &right.request_uri,
            right.line,
            right.character,
        ))
    });
    positions.dedup();

    let queries = positions
        .iter()
        .map(|position| {
            (
                position.request_uri.as_str(),
                position.line,
                position.character,
            )
        })
        .collect::<Vec<_>>();
    let Ok(batches) = bridge.references_batch(&queries, include_declaration).await else {
        return (Vec::new(), false);
    };
    let mut references = Vec::new();
    let names = &matches.names;
    let source_cache = &mut matches.source_cache;
    for extra in batches {
        references.extend(extra.into_iter().filter(|location| {
            let Some(authored) =
                corsa_support::map_canonical_corsa_location(ctx, document, location)
            else {
                return false;
            };
            corsa_support::component_prop_location_matches(
                ctx,
                document,
                &authored,
                names,
                source_cache,
            )
        }));
    }
    (references, has_component_prop_navigation)
}

fn style_locations(
    ctx: &IdeContext<'_>,
    document: &corsa_support::CanonicalVirtualDocument,
    semantic: &[Location],
) -> Vec<Location> {
    let mut seeds = FxHashSet::default();
    let mut styles = Vec::new();
    collect_style_locations(
        ctx,
        ctx.uri,
        &ctx.content,
        ctx.offset,
        &mut seeds,
        &mut styles,
    );

    for location in semantic {
        if !location.uri.path().ends_with(".vue") {
            continue;
        }
        let Some(source) = ctx
            .state
            .documents
            .text(&location.uri)
            .or_else(|| document.authored_source(&location.uri).map(str::to_owned))
        else {
            continue;
        };
        let Some(offset) = crate::ide::position_to_offset(
            &source,
            location.range.start.line,
            location.range.start.character,
        ) else {
            continue;
        };
        collect_style_locations(ctx, &location.uri, &source, offset, &mut seeds, &mut styles);
    }
    styles
}

fn collect_style_locations(
    query: &IdeContext<'_>,
    uri: &tower_lsp::lsp_types::Url,
    source: &str,
    offset: usize,
    seeds: &mut FxHashSet<(tower_lsp::lsp_types::Url, vize_l0::String)>,
    locations: &mut Vec<Location>,
) {
    let Some(word) = crate::ide::token_at_offset(source, offset, |byte| {
        byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$')
    }) else {
        return;
    };
    if !seeds.insert((uri.clone(), word.clone().into())) {
        return;
    }
    let ctx = IdeContext::for_unopened(query.state, uri, offset, source.to_owned());
    if !crate::ide::template_scope::may_reference_style_binding(&ctx, &word) {
        return;
    }
    locations.extend(ReferencesService::find_references_in_style(&ctx, &word));
}

fn linked_positions(
    ctx: &IdeContext<'_>,
    document: &corsa_support::CanonicalVirtualDocument,
    locations: &[vize_canon::LspLocation],
) -> FxHashSet<corsa_support::CanonicalSemanticPosition> {
    let index = corsa_support::CanonicalUriIndex::new(ctx.state, document);
    locations
        .iter()
        .flat_map(|location| {
            let mut positions = corsa_support::indexed_linked_semantic_positions(
                &index,
                &location.uri,
                &location.range,
            );
            positions.extend(corsa_support::model_linked_semantic_positions(
                ctx,
                document,
                &location.uri,
                &location.range,
            ));
            positions
        })
        .collect()
}
