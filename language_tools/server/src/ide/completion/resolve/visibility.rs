//! Hide generated lexical bindings by declaration origin and private component
//! contract members only after a generated contract field proves ownership.

use std::sync::LazyLock;

use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSModuleDeclarationName};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::{GetSpan, SourceType};
use tower_lsp::lsp_types::CompletionItem;
use vize_shared_lib::{FxHashMap, FxHashSet, String};
use vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS;
use vize_typechecker_session::{LspPosition, LspRange};

use super::RESOLVE_DATA;

use crate::{
    ide::{IdeContext, corsa_support, offset_to_position, position_to_offset},
    virtual_code::VirtualDocument,
};

const GENERATED_COMPONENT_MARKER: &str = "__vizeComponentMarker";
const GENERATED_COMPONENT_EMIT_PROPS: &str = "__vizeEmitProps";
const GENERATED_MEMBER_PREFIX: &str = "__vize";

// Keep global ownership separate from owned ambient-module imports: foreign
// values may have the same private-looking name without sharing its origin.
struct GeneratedBindings {
    globals: FxHashSet<String>,
    modules: FxHashMap<String, FxHashSet<String>>,
}

static GENERATED_BINDINGS: LazyLock<GeneratedBindings> =
    LazyLock::new(|| generated_preamble_bindings(SHARED_PREAMBLE_DTS));

fn generated_preamble_bindings(preamble: &str) -> GeneratedBindings {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, preamble, SourceType::ts()).parse();
    let semantic = SemanticBuilder::new().build(&parsed.program).semantic;
    let scoping = semantic.scoping();
    let values = |scope| {
        scoping
            .get_bindings(scope)
            .iter()
            .filter(|(name, symbol)| {
                name.as_str().starts_with(GENERATED_MEMBER_PREFIX)
                    && scoping.symbol_flags(**symbol).is_value()
            })
            .map(|(name, _)| String::from(name.as_str()))
            .collect::<FxHashSet<String>>()
    };
    let globals = values(scoping.root_scope_id());
    let mut modules: FxHashMap<String, FxHashSet<String>> = FxHashMap::default();
    for statement in &parsed.program.body {
        let Statement::TSModuleDeclaration(module) = statement else {
            continue;
        };
        let TSModuleDeclarationName::StringLiteral(name) = &module.id else {
            continue;
        };
        if module.declare
            && name.value.as_str() == "vize:virtual-ts"
            && let Some(scope) = module.scope_id.get()
        {
            modules
                .entry(String::from(name.value.as_str()))
                .or_default()
                .extend(values(scope));
        }
    }
    GeneratedBindings { globals, modules }
}

// A private name alone is insufficient: a foreign module may export it too.
// The complete native item retains both its source and auto-import identity.
fn retain_authored_module_imports(items: &mut Vec<CompletionItem>) {
    items.retain(|item| {
        let Some(native) = item
            .data
            .as_ref()
            .and_then(|data| data.get(RESOLVE_DATA))
            .and_then(|data| data.get("item"))
        else {
            return true;
        };
        let Some(data) = native.get("data") else {
            return true;
        };
        let Some(source) = data.get("source").and_then(serde_json::Value::as_str) else {
            return true;
        };
        let Some(owned) = GENERATED_BINDINGS.modules.get(source) else {
            return true;
        };
        !(owned.contains(item.label.as_str())
            && native.get("label").and_then(serde_json::Value::as_str) == Some(item.label.as_str())
            && data.get("name").and_then(serde_json::Value::as_str) == Some(item.label.as_str())
            && data
                .get("autoImport")
                .and_then(|import| import.get("moduleSpecifier"))
                .and_then(serde_json::Value::as_str)
                == Some(source)
            && data
                .get("autoImport")
                .and_then(|import| import.get("name"))
                .and_then(serde_json::Value::as_str)
                == Some(item.label.as_str()))
    });
}

/// Remove generated lexical bindings and private generated component members
/// while retaining the checker's order and metadata for authored items.
pub(super) fn retain_authored_bindings(
    ctx: &IdeContext<'_>,
    document: &corsa_support::CanonicalVirtualDocument,
    line: u32,
    character: u32,
    items: &mut Vec<CompletionItem>,
) {
    let code = &document.virtual_result.code;
    retain_bindings(ctx, code, line, character, items, |range| {
        corsa_support::map_canonical_lsp_range(ctx, document, range).map(|range| {
            tower_lsp::lsp_types::Range::new(
                tower_lsp::lsp_types::Position::new(range.start.line, range.start.character),
                tower_lsp::lsp_types::Position::new(range.end.line, range.end.character),
            )
        })
    });
}

/// Non-file SFCs use the per-block checker document. Its projection carries
/// the authored block base, so local shadows have the same ownership proof.
pub(super) fn retain_script_bindings(
    ctx: &IdeContext<'_>,
    document: &VirtualDocument,
    line: u32,
    character: u32,
    items: &mut Vec<CompletionItem>,
) {
    retain_bindings(ctx, &document.content, line, character, items, |range| {
        corsa_support::map_virtual_range(
            ctx,
            document,
            &tower_lsp::lsp_types::Range::new(
                tower_lsp::lsp_types::Position::new(range.start.line, range.start.character),
                tower_lsp::lsp_types::Position::new(range.end.line, range.end.character),
            ),
        )
    });
}

fn retain_bindings(
    ctx: &IdeContext<'_>,
    code: &str,
    line: u32,
    character: u32,
    items: &mut Vec<CompletionItem>,
    map_range: impl Fn(&LspRange) -> Option<tower_lsp::lsp_types::Range>,
) {
    retain_authored_module_imports(items);
    if crate::ide::template_expression::is_at_member_access_position(&ctx.content, ctx.offset) {
        retain_authored_component_members(items);
        return;
    }
    let Some(offset) = position_to_offset(code, line, character) else {
        return;
    };
    let allocator = Allocator::default();
    let mut parsed = Parser::new(&allocator, code, SourceType::ts()).parse();
    if !parsed.diagnostics.is_empty() {
        let tsx = Parser::new(&allocator, code, SourceType::tsx()).parse();
        if !tsx.panicked && tsx.diagnostics.len() < parsed.diagnostics.len() {
            parsed = tsx;
        }
    }
    if parsed.panicked {
        return;
    }
    let semantic = SemanticBuilder::new()
        .with_build_nodes(true)
        .build(&parsed.program)
        .semantic;
    let scoping = semantic.scoping();
    let scope = semantic
        .nodes()
        .iter()
        .filter(|node| {
            let span = node.kind().span();
            span.start as usize <= offset && offset <= span.end as usize
        })
        .min_by_key(|node| node.kind().span().size())
        .map_or(scoping.root_scope_id(), |node| node.scope_id());
    let mut seen = FxHashSet::default();
    let mut generated = GENERATED_BINDINGS.globals.clone();
    for scope in scoping.scope_ancestors(scope) {
        for (name, symbol) in scoping.get_bindings(scope) {
            if !seen.insert(name.as_str()) {
                continue;
            }
            let span = scoping.symbol_span(*symbol);
            let (line, character) = offset_to_position(code, span.start as usize);
            let (end_line, end_character) = offset_to_position(code, span.end as usize);
            let range = LspRange {
                start: LspPosition { line, character },
                end: LspPosition {
                    line: end_line,
                    character: end_character,
                },
            };
            let authored = map_range(&range)
                .and_then(|range| {
                    let start =
                        position_to_offset(&ctx.content, range.start.line, range.start.character)?;
                    let end =
                        position_to_offset(&ctx.content, range.end.line, range.end.character)?;
                    ctx.content.get(start..end)
                })
                .is_some_and(|text| Some(text) == code.get(span.start as usize..span.end as usize));
            if authored {
                generated.remove(name.as_str());
            } else {
                generated.insert(String::from(name.as_str()));
            }
        }
    }
    items.retain(|item| !generated.contains(item.label.as_str()));
}

/// Remove private fields only when the completion list proves that its receiver
/// carries Vize's generated component contract. Vue 3 contracts carry the
/// marker; unmarked Vue 2 emit-only contracts still carry the generated emit
/// props field. Ordinary authored objects may use other members with the same
/// prefix and must keep them.
fn retain_authored_component_members(items: &mut Vec<CompletionItem>) {
    let generated_contract = items.iter().any(|item| {
        let label = item.label.strip_suffix('?').unwrap_or(item.label.as_str());
        matches!(
            label,
            GENERATED_COMPONENT_MARKER | GENERATED_COMPONENT_EMIT_PROPS
        )
    });
    if generated_contract {
        items.retain(|item| !item.label.starts_with(GENERATED_MEMBER_PREFIX));
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tower_lsp::lsp_types::{CompletionItemKind, Documentation};

    use super::*;

    #[test]
    fn only_root_and_owned_module_value_bindings_prove_preamble_ownership() {
        let bindings = generated_preamble_bindings(
            r#"
declare function __vizeRoot(): void;
declare module "vize:virtual-ts" {
    function __vizeModuleValue(): void;
    type __vizeTypeOnly = unknown;
    namespace Nested { function __vizeNested(): void; }
}
declare module "foreign" { function __vizeForeignGlobal(): void; }
namespace Unrelated { function __vizeOtherNamespace(): void; }
"#,
        );
        assert_eq!(
            bindings.globals,
            FxHashSet::from_iter([String::from("__vizeRoot")])
        );
        assert_eq!(
            bindings.modules,
            FxHashMap::from_iter([(
                String::from("vize:virtual-ts"),
                FxHashSet::from_iter([String::from("__vizeModuleValue")])
            )])
        );
    }

    fn item(label: &str, kind: CompletionItemKind, documentation: &str) -> CompletionItem {
        CompletionItem {
            label: label.into(),
            kind: Some(kind),
            documentation: Some(Documentation::String(documentation.into())),
            ..Default::default()
        }
    }

    fn imported(label: &str, source: &str) -> CompletionItem {
        let mut item = item(label, CompletionItemKind::FUNCTION, "complete native item");
        item.sort_text = Some("16".into());
        item.data = Some(json!({ RESOLVE_DATA: {
            "uri": "file:///project/App.vue", "revision": 7,
            "requestUri": "file:///project/App.vue.ts",
            "item": { "label": label, "kind": 3, "sortText": "16", "data": {
                "name": label, "source": source,
                "autoImport": { "kind": 3, "name": label, "moduleSpecifier": source },
                "opaque": { "future": [null, { "source": "untouched" }] }
            }}
        }}));
        item
    }

    #[test]
    fn owned_module_imports_do_not_hide_foreign_same_label_or_authored_bindings() {
        let owned = imported("__vizeFunctionalSlots", "vize:virtual-ts");
        let foreign = imported("__vizeFunctionalSlots", "./foreign");
        let other_owned_module_name = imported("__vizeForeignGlobal", "vize:virtual-ts");
        let mut local = owned.clone();
        let data = local.data.as_mut().unwrap()[RESOLVE_DATA]["item"]["data"]
            .as_object_mut()
            .unwrap();
        data.remove("source");
        data.remove("autoImport");
        let expected = vec![
            foreign.clone(),
            local.clone(),
            other_owned_module_name.clone(),
        ];
        let mut items = vec![owned, foreign, local, other_owned_module_name];

        retain_authored_module_imports(&mut items);

        assert_eq!(
            items, expected,
            "retain order and complete foreign/local metadata"
        );
    }

    #[test]
    fn private_module_visibility_requires_matching_native_import_provenance() {
        let owned = imported("__vizeFunctionalSlots", "vize:virtual-ts");
        let mut bindings = GENERATED_BINDINGS.modules["vize:virtual-ts"]
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>();
        bindings.sort_unstable();
        assert_eq!(
            bindings,
            ["__vizeConstructorEmitProps", "__vizeFunctionalSlots"]
        );
        let mut foreign_source = owned.clone();
        foreign_source.data.as_mut().unwrap()[RESOLVE_DATA]["item"]["data"]["source"] =
            json!("./foreign");
        let mut foreign_import = owned.clone();
        foreign_import.data.as_mut().unwrap()[RESOLVE_DATA]["item"]["data"]["autoImport"]["moduleSpecifier"] =
            json!("./foreign");
        let mut mismatched_name = owned.clone();
        mismatched_name.data.as_mut().unwrap()[RESOLVE_DATA]["item"]["data"]["name"] =
            json!("different");
        let mut mismatched_label = owned.clone();
        mismatched_label.data.as_mut().unwrap()[RESOLVE_DATA]["item"]["label"] = json!("different");
        let opaque = CompletionItem {
            label: "__vizeFunctionalSlots".into(),
            data: Some(json!({ "foreign": { "source": "vize:virtual-ts" } })),
            ..Default::default()
        };
        let expected = vec![
            foreign_source,
            foreign_import,
            mismatched_name,
            mismatched_label,
            opaque,
        ];
        let mut items = expected.clone();
        retain_authored_module_imports(&mut items);
        assert_eq!(items, expected);
    }

    #[test]
    /// Marker-bearing Vue 3 contracts lose every generated member without
    /// changing authored item order, kind or documentation.
    fn generated_component_contract_members_are_hidden_without_rewriting_public_items() {
        let title = item("title", CompletionItemKind::PROPERTY, "authored title");
        let render = item("render", CompletionItemKind::METHOD, "authored render");
        let mut items = vec![
            title.clone(),
            item(
                GENERATED_COMPONENT_MARKER,
                CompletionItemKind::PROPERTY,
                "generated marker",
            ),
            render.clone(),
            item(
                "__vizeRawProps",
                CompletionItemKind::PROPERTY,
                "generated props",
            ),
            item(
                "__vizeSlots",
                CompletionItemKind::PROPERTY,
                "generated slots",
            ),
        ];

        retain_authored_component_members(&mut items);

        assert_eq!(items, [title, render]);
    }

    #[test]
    /// Emit-only legacy contracts use their generated emit-props field as the
    /// ownership proof when the Vue 3 marker is absent.
    fn unmarked_legacy_component_contract_members_are_hidden() {
        let render = item("render", CompletionItemKind::METHOD, "authored render");
        let mut items = vec![
            item(
                GENERATED_COMPONENT_EMIT_PROPS,
                CompletionItemKind::PROPERTY,
                "generated emits",
            ),
            item(
                "__vizeRawEmits",
                CompletionItemKind::PROPERTY,
                "generated raw emits",
            ),
            render.clone(),
        ];

        retain_authored_component_members(&mut items);

        assert_eq!(items, [render]);
    }

    #[test]
    /// A prefix alone is not ownership evidence for an ordinary authored
    /// object, so unrelated authored names remain visible.
    fn an_authored_prefixed_member_is_preserved_without_the_component_marker() {
        let authored = item(
            "__vizeAuthored",
            CompletionItemKind::PROPERTY,
            "authored private API",
        );
        let public = item("public", CompletionItemKind::PROPERTY, "public API");
        let mut items = vec![authored.clone(), public.clone()];

        retain_authored_component_members(&mut items);

        assert_eq!(items, [authored, public]);
    }
}
