//! Module-scope facts collected from normal Vue `<script>` blocks.

mod literal_lines;
mod namespace_hoist;
mod navigation;
mod plain_exports;
pub(super) mod tsx_arrows;

use super::imports::{IdentifierUsage, collect_identifier_usage};
use oxc_ast::ast::{
    Declaration, ExportDefaultDeclarationKind, ImportDeclarationSpecifier, Statement,
    TSModuleDeclarationName,
};
use oxc_parser::ParserReturn;
use oxc_span::{GetSpan, SourceType};
use vize_carton::{CompactString, FxHashSet};
use vize_croquis::script_parser::{ScriptParses, with_shared_program_for_analysis};

pub(super) use namespace_hoist::NamespaceHoistPlan;
pub(super) use navigation::mapped_binding_range;
pub(super) use plain_exports::{
    collect_normal_script_named_value_exports,
    emit_setup_invocation_and_exports_with_mappings as emit_exports, push_setup_return_fields,
};

#[derive(Default)]
pub(super) struct ScriptModulePlan {
    pub(super) spans: Vec<(u32, u32)>,
    pub(super) exported_types: FxHashSet<CompactString>,
    pub(super) bound_types: FxHashSet<CompactString>,
    /// Only the new private-helper families, observed during the existing
    /// top-level declaration pass; separate from utility/slot admission facts.
    pub(super) component_helper_bindings: Vec<CompactString>,
    pub(super) identifier_usage: IdentifierUsage,
    pub(super) tsx_arrows: Vec<tsx_arrows::ArrowComma>,
    /// Multi-line authored literals; their continuation lines are copied verbatim.
    pub(super) literal_lines: Vec<(u32, u32)>,
    complete_type_bindings: bool,
}

impl ScriptModulePlan {
    /// Whether `offset` is inside a multi-line authored literal.
    pub(super) fn inside_literal(&self, offset: usize) -> bool {
        literal_lines::inside(&self.literal_lines, offset)
    }

    /// A relation moved into the helper module must keep the same utility types.
    /// Reuse this projection's syntax facts; uncertain scopes retain local aliases.
    pub(super) fn shares_listener_relations(
        &self,
        generic: Option<&crate::virtual_ts::generic_parameters::GenericParameters>,
    ) -> bool {
        self.complete_type_bindings
            && ["Extract", "NonNullable"]
                .iter()
                .all(|name| !self.bound_types.contains(*name))
            && generic.is_none_or(|generic| {
                generic.diagnostics.is_empty()
                    && !generic.escaped_wrapper
                    && generic.parameters.iter().all(|parameter| {
                        !matches!(parameter.name.as_str(), "Extract" | "NonNullable")
                    })
            })
    }

    pub(super) fn module_spans(
        &self,
        summary: &vize_croquis::Croquis,
        namespace_hoist: &NamespaceHoistPlan,
    ) -> Vec<(u32, u32)> {
        summary
            .import_statements
            .iter()
            .map(|import| (import.start, import.end))
            .chain(self.spans.iter().copied())
            .chain(namespace_hoist.spans().iter().copied())
            .chain(
                summary
                    .re_exports
                    .iter()
                    .map(|export| (export.start, export.end)),
            )
            .collect()
    }
}

/// Descriptor-owned syntax boundaries keep invalid TSX source diagnostic-only.
pub(super) fn collect(
    parses: Option<&ScriptParses<'_>>,
    script: &str,
    recover_lone_setup: bool,
    generation_options: crate::virtual_ts::types::VirtualTsGenerationOptions<'_>,
) -> ScriptModulePlan {
    let mut plan = collect_script_module_plan_with_helpers(
        parses,
        script,
        recover_lone_setup,
        !generation_options.hoist_shared_preamble,
    );
    if !generation_options.script_syntax_boundaries.is_empty() {
        plan.tsx_arrows.clear();
        plan.complete_type_bindings = false;
    }
    plan
}

#[cfg(test)]
pub(super) fn collect_script_module_plan(
    parses: Option<&ScriptParses<'_>>,
    script: &str,
    recover_lone_setup: bool,
) -> ScriptModulePlan {
    collect_script_module_plan_with_helpers(parses, script, recover_lone_setup, false)
}

fn collect_script_module_plan_with_helpers(
    parses: Option<&ScriptParses<'_>>,
    script: &str,
    recover_lone_setup: bool,
    collect_component_helpers: bool,
) -> ScriptModulePlan {
    with_shared_program_for_analysis(
        parses,
        script,
        SourceType::ts().with_module(true),
        |parsed| {
            let tsx_arrows = if !parsed.panicked && parsed.diagnostics.is_empty() {
                tsx_arrows::collect(&parsed.program, script)
            } else {
                Vec::new()
            };
            // Recovery may parse only a terminated import prefix. Its facts still
            // support existing projection, but cannot prove the full script unbound.
            let original_parse_complete = !parsed.panicked && parsed.diagnostics.is_empty();
            if parsed.panicked {
                let retry_source = recover_lone_setup
                    .then(|| super::glued_import::terminated_lone_import_prefix(script))
                    .flatten()
                    .unwrap_or(script);
                with_shared_program_for_analysis(
                    parses,
                    retry_source,
                    SourceType::tsx().with_module(true),
                    |parsed| {
                        plan_from_parse(
                            script,
                            parsed,
                            tsx_arrows,
                            original_parse_complete,
                            collect_component_helpers,
                        )
                    },
                )
            } else {
                plan_from_parse(
                    script,
                    parsed,
                    tsx_arrows,
                    original_parse_complete,
                    collect_component_helpers,
                )
            }
        },
    )
}

fn plan_from_parse(
    script: &str,
    parsed: &ParserReturn<'_>,
    tsx_arrows: Vec<tsx_arrows::ArrowComma>,
    original_parse_complete: bool,
    collect_component_helpers: bool,
) -> ScriptModulePlan {
    let mut spans = Vec::new();
    let mut exported_types = FxHashSet::default();
    let mut bound_types = FxHashSet::default();
    let mut component_helper_bindings = Vec::new();
    if parsed.panicked {
        return ScriptModulePlan::default();
    }
    let mut complete_type_bindings = original_parse_complete && parsed.diagnostics.is_empty();

    for statement in &parsed.program.body {
        let private_name = match statement {
            _ if !collect_component_helpers => None,
            Statement::TSModuleDeclaration(module) => match &module.id {
                TSModuleDeclarationName::Identifier(name) => Some(name.name.as_str()),
                TSModuleDeclarationName::StringLiteral(_) => None,
            },
            Statement::TSImportEqualsDeclaration(import) => Some(import.id.name.as_str()),
            Statement::ExportNamedDeclaration(export) => match export.declaration.as_ref() {
                Some(Declaration::TSModuleDeclaration(module)) => match &module.id {
                    TSModuleDeclarationName::Identifier(name) => Some(name.name.as_str()),
                    TSModuleDeclarationName::StringLiteral(_) => None,
                },
                Some(Declaration::TSImportEqualsDeclaration(import)) => {
                    Some(import.id.name.as_str())
                }
                _ => None,
            },
            _ => None,
        };
        if let Some(name) = private_name
            && crate::virtual_ts::generated_names::component_helper_family(name)
        {
            component_helper_bindings.push(CompactString::new(name));
        }
        // Namespace merges, import-equals and named default declarations are
        // outside this binding set. Keep their authored utility lookup local.
        let default_binds_type = matches!(
            statement,
            Statement::ExportDefaultDeclaration(export)
                if matches!(
                    &export.declaration,
                    ExportDefaultDeclarationKind::ClassDeclaration(_)
                        | ExportDefaultDeclarationKind::TSInterfaceDeclaration(_)
                )
        );
        if default_binds_type
            || matches!(
                statement,
                Statement::TSModuleDeclaration(_)
                    | Statement::TSGlobalDeclaration(_)
                    | Statement::TSImportEqualsDeclaration(_)
            )
        {
            complete_type_bindings = false;
        }
        match statement {
            Statement::ImportDeclaration(import) => {
                bound_types.extend(import.specifiers.iter().flatten().map(|specifier| {
                    CompactString::from(match specifier {
                        ImportDeclarationSpecifier::ImportSpecifier(specifier) => {
                            specifier.local.name.as_str()
                        }
                        ImportDeclarationSpecifier::ImportDefaultSpecifier(specifier) => {
                            specifier.local.name.as_str()
                        }
                        ImportDeclarationSpecifier::ImportNamespaceSpecifier(specifier) => {
                            specifier.local.name.as_str()
                        }
                    })
                }));
            }
            Statement::TSTypeAliasDeclaration(declaration) => {
                bound_types.insert(declaration.id.name.as_str().into());
            }
            Statement::TSInterfaceDeclaration(declaration) => {
                bound_types.insert(declaration.id.name.as_str().into());
            }
            Statement::TSEnumDeclaration(declaration) => {
                bound_types.insert(declaration.id.name.as_str().into());
            }
            Statement::ClassDeclaration(declaration) => {
                if let Some(id) = &declaration.id {
                    bound_types.insert(id.name.as_str().into());
                }
            }
            _ => {}
        }
        if let Statement::ExportNamedDeclaration(export) = statement {
            if matches!(
                export.declaration.as_ref(),
                Some(
                    Declaration::TSModuleDeclaration(_)
                        | Declaration::TSGlobalDeclaration(_)
                        | Declaration::TSImportEqualsDeclaration(_)
                )
            ) {
                complete_type_bindings = false;
            }
            exported_types.extend(
                export
                    .specifiers
                    .iter()
                    .map(|specifier| CompactString::from(specifier.exported.name().as_str())),
            );
            let declared = export
                .declaration
                .as_ref()
                .and_then(|declaration| match declaration {
                    Declaration::TSTypeAliasDeclaration(declaration) => {
                        Some(declaration.id.name.as_str())
                    }
                    Declaration::TSInterfaceDeclaration(declaration) => {
                        Some(declaration.id.name.as_str())
                    }
                    Declaration::TSEnumDeclaration(declaration) => {
                        Some(declaration.id.name.as_str())
                    }
                    Declaration::ClassDeclaration(declaration) => {
                        declaration.id.as_ref().map(|id| id.name.as_str())
                    }
                    _ => None,
                });
            if let Some(name) = declared {
                exported_types.insert(name.into());
                bound_types.insert(name.into());
            }
        }
        match statement {
            Statement::ImportDeclaration(_)
            | Statement::ExportAllDeclaration(_)
            | Statement::TSModuleDeclaration(_)
            | Statement::TSGlobalDeclaration(_) => {
                let span = statement.span();
                spans.push((span.start, span.end));
            }
            Statement::ExportNamedDeclaration(decl) if decl.source.is_some() => {
                spans.push((decl.span.start, decl.span.end));
            }
            _ => {}
        }
    }
    ScriptModulePlan {
        spans: include_leading_ts_directive_comments(script, spans),
        exported_types,
        bound_types,
        component_helper_bindings,
        identifier_usage: collect_identifier_usage(&parsed.program),
        tsx_arrows,
        literal_lines: literal_lines::collect(&parsed.program, script),
        complete_type_bindings,
    }
}

pub(super) fn collect_named_value_export_starts(
    parses: Option<&ScriptParses<'_>>,
    script: &str,
) -> Vec<u32> {
    if !script.contains("export") {
        return Vec::new();
    }
    with_shared_program_for_analysis(
        parses,
        script,
        SourceType::ts().with_module(true),
        |parsed| {
            if parsed.panicked || !parsed.diagnostics.is_empty() {
                with_shared_program_for_analysis(
                    parses,
                    script,
                    SourceType::tsx().with_module(true),
                    named_value_export_starts,
                )
            } else {
                named_value_export_starts(parsed)
            }
        },
    )
}

fn named_value_export_starts(parsed: &ParserReturn<'_>) -> Vec<u32> {
    if parsed.panicked {
        return Vec::new();
    }

    parsed
        .program
        .body
        .iter()
        .filter_map(|statement| {
            let Statement::ExportNamedDeclaration(export) = statement else {
                return None;
            };
            export
                .declaration
                .as_ref()
                .is_some_and(declaration_has_runtime_value)
                .then_some(export.span.start)
        })
        .collect()
}

/// Erase only AST-proven value-export keywords. Spaces preserve every authored
/// byte/UTF-16 coordinate, including multiple statements or exports on one line.
pub(super) fn strip_named_value_exports(
    line: &mut std::borrow::Cow<'_, str>,
    line_start: usize,
    starts: &[u32],
) {
    let first = starts.partition_point(|&start| (start as usize) < line_start);
    for &start in starts.get(first..).unwrap_or_default() {
        let column = start as usize - line_start;
        if column >= line.len() {
            break;
        }
        if line.get(column..column + 6) == Some("export") {
            line.to_mut().replace_range(column..column + 6, "      ");
        }
    }
}

fn declaration_has_runtime_value(declaration: &Declaration<'_>) -> bool {
    matches!(
        declaration,
        Declaration::VariableDeclaration(_)
            | Declaration::FunctionDeclaration(_)
            | Declaration::ClassDeclaration(_)
            | Declaration::TSEnumDeclaration(_)
    )
}

pub(super) fn include_leading_ts_directive_comments(
    script: &str,
    spans: Vec<(u32, u32)>,
) -> Vec<(u32, u32)> {
    spans
        .into_iter()
        .map(|(start, end)| {
            let start = leading_ts_directive_comment_start(script, start as usize)
                .unwrap_or(start as usize);
            (start as u32, end)
        })
        .collect()
}

fn leading_ts_directive_comment_start(script: &str, statement_start: usize) -> Option<usize> {
    let mut cursor = line_start_at(script, statement_start);
    let mut comment_group_start = None;
    let mut has_ts_directive = false;
    while cursor > 0 {
        let previous_line_end = cursor.saturating_sub(1);
        let previous_line_start = line_start_at(script, previous_line_end);
        let Some(line) = script.get(previous_line_start..previous_line_end) else {
            break;
        };
        let line = line.strip_suffix('\r').unwrap_or(line);
        let trimmed = line.trim_start();
        if !trimmed.starts_with("//") {
            break;
        }
        comment_group_start = Some(previous_line_start);
        if contains_ts_suppression_directive(trimmed) {
            has_ts_directive = true;
        }
        cursor = previous_line_start;
    }
    has_ts_directive.then_some(comment_group_start).flatten()
}

fn line_start_at(script: &str, offset: usize) -> usize {
    let bytes = script.as_bytes();
    bytes
        .get(..offset.min(bytes.len()))
        .and_then(|before| before.iter().rposition(|&byte| byte == b'\n'))
        .map_or(0, |index| index + 1)
}

fn contains_ts_suppression_directive(comment: &str) -> bool {
    comment.contains("@ts-ignore") || comment.contains("@ts-expect-error")
}

#[expect(clippy::string_slice, reason = "tests assert by panicking")]
#[cfg(test)]
mod tests {
    use super::{
        collect_named_value_export_starts, collect_script_module_plan, strip_named_value_exports,
    };

    #[test]
    fn inline_private_helpers_reserve_namespace_and_import_equals_names_only() {
        let script = "namespace $ComponentUsageProps { export type Authored = string; } namespace $ComponentUsageProps_1 { export type Authored = number; } import $SetupPropKeys = require('./authored'); namespace Other { export type Authored = boolean; }";
        let inline = super::collect_script_module_plan_with_helpers(None, script, false, true);
        let shared = super::collect_script_module_plan_with_helpers(None, script, false, false);
        assert_eq!(
            inline
                .component_helper_bindings
                .iter()
                .map(|name| name.as_str())
                .collect::<Vec<_>>(),
            [
                "$ComponentUsageProps",
                "$ComponentUsageProps_1",
                "$SetupPropKeys"
            ],
        );
        assert!(shared.component_helper_bindings.is_empty());
        assert_eq!(inline.bound_types, shared.bound_types);
        assert_eq!(inline.complete_type_bindings, shared.complete_type_bindings);
        assert_eq!(inline.spans, shared.spans);
    }

    #[test]
    fn collect_import_span_includes_adjacent_ts_ignore_comment_group() {
        let script = "const before = 1;\n// FIXME: types\n// @ts-ignore\nimport Chart from \"chart.js/auto/auto\";\nconst after = 2;\n";
        let spans = collect_script_module_plan(None, script, false).spans;

        assert_eq!(spans.len(), 1);
        assert_eq!(
            &script[spans[0].0 as usize..spans[0].1 as usize],
            "// FIXME: types\n// @ts-ignore\nimport Chart from \"chart.js/auto/auto\";"
        );
    }

    #[test]
    fn collect_import_span_leaves_regular_comments_in_script_body() {
        let script = "// import note\nimport Chart from \"chart.js/auto/auto\";\n";
        let spans = collect_script_module_plan(None, script, false).spans;

        assert_eq!(spans.len(), 1);
        assert_eq!(
            &script[spans[0].0 as usize..spans[0].1 as usize],
            "import Chart from \"chart.js/auto/auto\";"
        );
    }

    #[test]
    fn options_api_default_expressions_share_listener_relations() {
        for script in [
            "export default { name: 'ObjectComponent' };",
            "export default defineComponent({ name: 'CallComponent' });",
        ] {
            let plan = collect_script_module_plan(None, script, false);

            assert!(plan.shares_listener_relations(None), "{script}");
        }
    }

    #[test]
    fn named_default_types_keep_listener_relations_local() {
        for script in [
            "export default class Component {}",
            "export default interface Component {}",
        ] {
            let plan = collect_script_module_plan(None, script, false);

            assert!(!plan.shares_listener_relations(None), "{script}");
        }
    }

    #[test]
    fn named_value_export_starts_exclude_nested_enum_members() {
        let script =
            "enum Modes {\n  export = 'export',\n}\nexport const selected = Modes.export;\n";
        let starts = collect_named_value_export_starts(None, script);

        assert_eq!(starts.len(), 1);
        assert!(starts.contains(&(script.find("export const").unwrap() as u32)));
        assert!(!starts.contains(&(script.find("export =").unwrap() as u32)));
    }
    #[test]
    fn inline_exports_preserve_every_other_byte() {
        let script = "const text = 'export const x'; /* export */ export/*keep*/const café = 1; export const next = café;\nexport\nconst last = next;";
        let starts = collect_named_value_export_starts(None, script);
        assert_eq!(starts.len(), 3);
        let mut offset = 0;
        let mut lines = Vec::new();
        for line in script.split('\n') {
            let mut output = std::borrow::Cow::Borrowed(line);
            strip_named_value_exports(&mut output, offset, &starts);
            assert_eq!(output.len(), line.len());
            lines.push(output.into_owned());
            offset += line.len() + 1;
        }
        assert_eq!(
            lines.join("\n"),
            "const text = 'export const x'; /* export */       /*keep*/const café = 1;        const next = café;\n      \nconst last = next;"
        );
    }
}

#[cfg(feature = "plain-script-bridges")]
pub use plain_exports::observed::{
    PlainScriptBridge, PlainScriptBridgeError, PlainScriptExportText,
};
