//! Component tag spellings are aliases of lexical bindings, not identifiers.
//! Retain only parser-owned tag names and let OXC establish their binding.

use vize_ast::{
    ElementType, PropNode, TemplateChildNode,
    options::{ParseMode, ParserOptions},
};
use vize_shared_lib::FxHashMap;

use super::{IdeContext, Occurrence, Span, edits};

type AuthoredSpan = (usize, usize);
#[derive(Clone, Copy)]
pub(super) struct Tag {
    component: bool,
    opening: AuthoredSpan,
    closing: Option<AuthoredSpan>,
}
pub(super) type Tags = FxHashMap<AuthoredSpan, Tag>;

pub(super) fn tags(ctx: &IdeContext<'_>) -> Option<Tags> {
    if ctx.state.legacy_vue2_enabled() {
        return Some(Tags::default());
    }
    let descriptor = ctx.descriptor()?;
    let Some(template) = descriptor.template.as_ref() else {
        return Some(Tags::default());
    };
    if !vize_ir_l1::container::lang::is_html_template(template.lang.as_deref()) {
        return Some(Tags::default());
    }
    let arena = vize_shared_lib::Allocator::new();
    let (root, errors, closing) = vize_parser::Parser::with_options(
        &arena,
        &template.content,
        ParserOptions {
            mode: ParseMode::Sfc,
            is_native_tag: Some(vize_shared_lib::is_platform_tag),
            ..Default::default()
        },
    )
    .parse_with_component_closing_tags();
    let mut tags = Tags::default();
    if errors.iter().any(|error| !error.is_recoverable()) {
        return Some(tags);
    }
    collect(
        &root.children,
        &template.content,
        template.loc.start,
        &closing,
        &mut tags,
    )?;
    Some(tags)
}

fn collect(
    children: &[TemplateChildNode<'_>],
    source: &str,
    offset: usize,
    closing: &FxHashMap<u32, vize_shared_lib::Span>,
    tags: &mut Tags,
) -> Option<()> {
    for child in children {
        let TemplateChildNode::Element(element) = child else {
            continue;
        };
        // The current plain projection hoists component navigation out of
        // template scopes. Keep uncertain scope owners and literal/dynamic
        // component syntax on the existing project-aware route.
        if matches!(element.tag, "component" | "Component")
            || element.props.iter().any(|prop| match prop {
                PropNode::Directive(directive) => matches!(directive.name, "for" | "slot" | "pre"),
                PropNode::Attribute(attribute) => {
                    attribute.name == "is"
                        && attribute
                            .value
                            .as_ref()
                            .is_some_and(|value| value.content.starts_with("vue:"))
                }
            })
        {
            return None;
        }
        let start = element.loc.span.start as usize + 1;
        let end = start + element.tag.len();
        // Retain literal tag candidates too, solely to refuse an incomplete
        // projection that incorrectly binds a v-pre tag to an imported name.
        if source.get(start..end) == Some(element.tag) {
            let opening = (offset + start, offset + end);
            let closing = closing.get(&element.loc.span.start).and_then(|span| {
                (source.get(span.start as usize..span.end as usize) == Some(element.tag))
                    .then_some((offset + span.start as usize, offset + span.end as usize))
            });
            tags.insert(
                opening,
                Tag {
                    component: element.tag_type == ElementType::Component,
                    opening,
                    closing,
                },
            );
        } else if element.tag_type == ElementType::Component {
            return None;
        }
        collect(&element.children, source, offset, closing, tags)?;
    }
    Some(())
}

/// Diagnostic offset arithmetic truncates a longer authored alias. Index only
/// complete declared span pairs so `MyCard` owns all seven bytes of `my-card`.
/// A conflicting destination is refused rather than chosen by row order.
pub(super) fn mapped_tags(
    ctx: &IdeContext<'_>,
    code: &str,
    mappings: &[vize_typechecker::virtual_ts::VizeMapping],
    tags: &Tags,
) -> Option<FxHashMap<(u32, u32), (AuthoredSpan, edits::Kind)>> {
    let mut index = FxHashMap::default();
    let mut ambiguous = vize_shared_lib::FxHashSet::default();
    for mapping in mappings {
        for (generated, authored) in std::iter::once((&mapping.gen_range, &mapping.src_range))
            .chain(
                mapping
                    .sub_spans
                    .iter()
                    .map(|span| (&span.gen_range, &span.src_range)),
            )
        {
            let Some(tag) = tags.get(&(authored.start, authored.end)) else {
                continue;
            };
            if !tag.component {
                continue;
            }
            let (Ok(start), Ok(end)) =
                (u32::try_from(generated.start), u32::try_from(generated.end))
            else {
                continue;
            };
            let key = (start, end);
            if ambiguous.contains(&key) {
                continue;
            }
            let Some(kind) = edit_kind(ctx, code, Span::new(start, end), tag) else {
                continue;
            };
            if index
                .get(&key)
                .is_some_and(|previous: &(AuthoredSpan, edits::Kind)| previous.0 != tag.opening)
            {
                index.remove(&key);
                ambiguous.insert(key);
            } else {
                index.insert(key, (tag.opening, kind));
            }
        }
    }
    ambiguous.is_empty().then_some(index)
}

/// Vue's /\B([A-Z])/g replacement followed by Unicode lowercasing.
/// JavaScript word boundaries treat only ASCII letters, digits and `_` as
/// word characters; a Unicode capital can also lowercase to multiple scalars.
pub(super) fn hyphenate(name: &str) -> std::string::String {
    let mut result = std::string::String::with_capacity(name.len() + 4);
    let mut previous_word = false;
    for character in name.chars() {
        if character.is_ascii_uppercase() && previous_word {
            result.push('-');
        }
        result.push(character);
        previous_word = character.is_ascii_alphanumeric() || character == '_';
    }
    result.to_lowercase()
}

fn edit_kind(ctx: &IdeContext<'_>, code: &str, generated: Span, tag: &Tag) -> Option<edits::Kind> {
    let original = ctx.content.get(tag.opening.0..tag.opening.1)?;
    let name = code.get(generated.start as usize..generated.end as usize)?;
    if original == name {
        Some(edits::Kind::ComponentPascal)
    } else if original.contains('-') && original == hyphenate(name) {
        Some(edits::Kind::ComponentKebab)
    } else {
        None
    }
}

pub(super) fn add_closing_occurrences(occurrences: &mut Vec<Occurrence>, tags: &Tags) {
    let closing: Vec<_> = occurrences
        .iter()
        .filter_map(|occurrence| {
            if occurrence.declaration
                || !matches!(
                    occurrence.edit,
                    edits::Kind::ComponentPascal | edits::Kind::ComponentKebab
                )
            {
                return None;
            }
            let closing = tags.get(&occurrence.authored?)?.closing?;
            let mut occurrence = occurrence.clone();
            occurrence.authored = Some(closing);
            Some(occurrence)
        })
        .collect();
    occurrences.extend(closing);
}

/// Rename a default import's local alias, never the component's exported name.
/// The first slice deliberately retains the native route for macros, exports,
/// normal scripts, custom templates and other public or uncertain identities.
#[cfg(feature = "native")]
pub(super) fn local_declaration(ctx: &IdeContext<'_>) -> Option<AuthoredSpan> {
    use oxc_ast::ast::{ImportDeclarationSpecifier, Statement};
    use oxc_span::SourceType;
    // Most navigation is for ordinary setup values. Do not generate another
    // full projection before the existing private or project-aware route.
    let word = crate::ide::token_at_offset(&ctx.content, ctx.offset, |byte| {
        byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$' | b'-')
    })?;
    if !word.as_bytes().first().is_some_and(u8::is_ascii_uppercase) && !word.contains('-') {
        return None;
    }
    if ctx.uri.scheme() != "file"
        || ctx.uri.path().ends_with(".art.vue")
        || ctx.state.legacy_vue2_enabled()
        || ctx.state.patterned_template_enabled()
        || crate::ide::corsa_support::is_component_attribute_query(ctx)
        || !matches!(
            ctx.block_type,
            Some(
                crate::virtual_code::BlockType::ScriptSetup
                    | crate::virtual_code::BlockType::Template
            )
        )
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
        || !vize_ir_l1::container::lang::is_html_template(template.lang.as_deref())
        || ctx.content.get(setup.loc.start..setup.loc.end)? != setup.content.as_ref()
    {
        return None;
    }
    let source_type = match setup.lang.as_deref() {
        Some("ts") => SourceType::ts(),
        None | Some("js") => SourceType::mjs(),
        _ => return None,
    };
    let arena = vize_shared_lib::Allocator::new();
    let parsed = vize_semantic::script_parser::parse_program_for_analysis(
        &arena,
        &setup.content,
        source_type,
    );
    if parsed.panicked
        || !parsed.diagnostics.is_empty()
        || parsed.program.body.iter().any(|statement| {
            !matches!(
                statement,
                Statement::ImportDeclaration(_)
                    | Statement::VariableDeclaration(_)
                    | Statement::ExpressionStatement(_)
                    | Statement::EmptyStatement(_)
            )
        })
    {
        return None;
    }
    if !oxc_semantic::SemanticBuilder::new_compiler()
        .build(&parsed.program)
        .diagnostics
        .is_empty()
    {
        return None;
    }
    let mut drawer = vize_semantic::Drawer::with_options(vize_semantic::DrawerOptions::full());
    drawer.analyze_script_setup_program(&parsed.program, &setup.content, None);
    if !drawer.finish().macros.all_calls().is_empty() {
        return None;
    }
    parsed.program.body.iter().find_map(|statement| {
        let Statement::ImportDeclaration(import) = statement else {
            return None;
        };
        if !import.source.value.ends_with(".vue") {
            return None;
        }
        import.specifiers.iter().flatten().find_map(|specifier| {
            let ImportDeclarationSpecifier::ImportDefaultSpecifier(specifier) = specifier else {
                return None;
            };
            let name = specifier.local.name.as_str();
            (word == name || word == hyphenate(name)).then_some((
                setup.loc.start + specifier.local.span.start as usize,
                setup.loc.start + specifier.local.span.end as usize,
            ))
        })
    })
}

#[cfg(feature = "native")]
pub(super) fn select_local(
    ctx: &IdeContext<'_>,
    new_name: Option<&str>,
    entry: &super::snapshot::Entry,
    declaration: AuthoredSpan,
) -> Option<Vec<Occurrence>> {
    let tags = tags(ctx)?;
    if tags.values().any(|tag| {
        ctx.content
            .get(tag.opening.0..tag.opening.1)
            .is_some_and(|name| name.contains('.'))
    }) {
        return None;
    }
    let mapped = mapped_tags(
        ctx,
        &entry.projection.code,
        &entry.projection.mappings,
        &tags,
    )?;
    // This query-local overlay never changes the content-owned cached facts.
    // Ordinary private navigation does not parse tags or build this index.
    let mut occurrences = entry.facts.occurrences.clone();
    for occurrence in &mut occurrences {
        if let Some(&(authored, kind)) =
            mapped.get(&(occurrence.generated.start, occurrence.generated.end))
        {
            occurrence.authored = Some(authored);
            occurrence.edit = kind;
        }
    }
    // A spelling match can only refuse incomplete coverage, never establish a
    // reference. Every potentially matching tag still needs a resolved OXC
    // occurrence, including same-spelled tags owned by a template shadow.
    let name = ctx.content.get(declaration.0..declaration.1)?;
    let covered: vize_shared_lib::FxHashSet<_> = occurrences
        .iter()
        .filter(|occurrence| {
            !occurrence.declaration
                && matches!(
                    occurrence.edit,
                    edits::Kind::ComponentPascal | edits::Kind::ComponentKebab
                )
        })
        .filter_map(|occurrence| occurrence.authored)
        .collect();
    for tag in tags.values() {
        let original = ctx.content.get(tag.opening.0..tag.opening.1)?;
        if crate::ide::component_name_candidates(original)
            .iter()
            .any(|candidate| candidate == name)
            && !covered.contains(&tag.opening)
        {
            return None;
        }
    }
    add_closing_occurrences(&mut occurrences, &tags);
    let selected = super::select_from(ctx, new_name, entry, &occurrences)?;
    if !selected.iter().any(|occurrence| {
        matches!(
            occurrence.edit,
            edits::Kind::ComponentPascal | edits::Kind::ComponentKebab
        )
    }) {
        return None;
    }
    let symbol = selected
        .iter()
        .find(|occurrence| occurrence.declaration && occurrence.authored == Some(declaration))?
        .symbol;
    if let Some(new_name) = new_name {
        let kebab = hyphenate(new_name);
        let aliases: vize_shared_lib::FxHashSet<_> = [new_name, kebab.as_str()]
            .into_iter()
            .flat_map(|spelling| {
                let camel = vize_shared_lib::camelize(spelling);
                let pascal = vize_shared_lib::capitalize(camel.as_str());
                [spelling.to_string(), camel.to_string(), pascal.to_string()]
            })
            .collect();
        // Vue and the native projection consult different case candidates
        // first. Refuse any other authored declaration that could capture a
        // resulting tag, including a differently cased local name.
        if entry.facts.occurrences.iter().any(|occurrence| {
            occurrence.declaration
                && occurrence.authored.is_some()
                && occurrence.symbol != symbol
                && aliases.contains(entry.facts.scoping.symbol_name(occurrence.symbol))
        }) {
            return None;
        }
    }
    if selected
        .iter()
        .any(|occurrence| occurrence.declaration && occurrence.symbol != symbol)
    {
        return None;
    }
    Some(selected)
}

/// Dotted component roots currently have no complete closing-name mapping.
/// A parser-owned spelling can refuse this unsafe transaction, never add edits.
#[cfg(feature = "native")]
pub(super) fn namespace_refusal(ctx: &IdeContext<'_>) -> bool {
    let Some(declaration) = local_declaration(ctx) else {
        return false;
    };
    let Some(name) = ctx.content.get(declaration.0..declaration.1) else {
        return false;
    };
    let Some(tags) = tags(ctx) else {
        return false;
    };
    tags.values().any(|tag| {
        ctx.content
            .get(tag.opening.0..tag.opening.1)
            .and_then(|tag| tag.split_once('.'))
            .is_some_and(|(root, _)| root == name)
    })
}

/// A default-import local alias has no exported binding name to rename. Only
/// a parser-owned component usage and its exact lexical declaration admit this
/// route; named imports, public setup exports and uncertain surfaces use native.
#[cfg(feature = "native")]
pub(in crate::ide) fn component_references(
    ctx: &IdeContext<'_>,
    include_declaration: bool,
) -> Option<Vec<tower_lsp::lsp_types::Location>> {
    let declaration = local_declaration(ctx)?;
    let entry = super::resolve_entry(ctx)?;
    let selected = select_local(ctx, None, &entry, declaration)?;
    super::locations(ctx, selected, include_declaration)
}

#[cfg(feature = "native")]
pub(in crate::ide) fn component_rename(
    ctx: &IdeContext<'_>,
    new_name: &str,
) -> Option<Vec<tower_lsp::lsp_types::TextEdit>> {
    let declaration = local_declaration(ctx)?;
    let entry = super::resolve_entry(ctx)?;
    super::render_rename(ctx, new_name, || {
        select_local(ctx, Some(new_name), &entry, declaration)
    })
}

#[cfg(feature = "native")]
pub(in crate::ide) fn component_prepare(
    ctx: &IdeContext<'_>,
) -> Option<tower_lsp::lsp_types::Range> {
    let declaration = local_declaration(ctx)?;
    let entry = super::resolve_entry(ctx)?;
    select_local(ctx, None, &entry, declaration)?
        .iter()
        .filter_map(|occurrence| occurrence.authored)
        .find(|&(start, end)| start <= ctx.offset && ctx.offset < end)
        .map(|span| super::location(ctx, span).range)
}
