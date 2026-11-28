//! Component helper spellings and retained template reads for one projection.

use core::fmt;
use vize_carton::{FxHashSet, String, cstr};
use vize_croquis::Croquis;
use vize_l0::ts_emit::{EmitHole, EmitLen, TsBuf};

use super::{COMPONENT_HELPERS, CURRENT, push_lib_text};

/// Complete declaration names and authored cast bindings in the generated
/// template scope. Tests compare these facts exactly, including duplicate
/// declarations, without treating authored aliases outside that scope as ours.
#[cfg(test)]
pub(crate) fn component_helper_hygiene_facts(
    code: &str,
) -> (
    Vec<std::string::String>,
    std::collections::BTreeSet<std::string::String>,
) {
    use oxc_ast::ast::{Expression, Function, TSAsExpression, TSTypeAliasDeclaration, TSTypeName};
    use oxc_ast_visit::{Visit, walk};
    use oxc_syntax::scope::ScopeFlags;

    fn owned_name(name: &str) -> bool {
        COMPONENT_HELPERS.iter().any(|base| {
            name == *base
                || name
                    .strip_prefix(*base)
                    .and_then(|suffix| suffix.strip_prefix('_'))
                    .is_some_and(|suffix| {
                        !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_digit())
                    })
        })
    }
    #[derive(Default)]
    struct Facts {
        setup: bool,
        template: bool,
        aliases: Vec<std::string::String>,
        casts: std::collections::BTreeSet<std::string::String>,
    }
    impl<'a> Visit<'a> for Facts {
        fn visit_function(&mut self, function: &Function<'a>, flags: ScopeFlags) {
            let previous = (self.setup, self.template);
            if function
                .id
                .as_ref()
                .is_some_and(|name| name.name == "__setup")
            {
                self.setup = true;
            }
            if self.setup
                && function
                    .id
                    .as_ref()
                    .is_some_and(|name| name.name == "__template")
            {
                self.template = true;
            }
            walk::walk_function(self, function, flags);
            (self.setup, self.template) = previous;
        }
        fn visit_ts_type_alias_declaration(&mut self, alias: &TSTypeAliasDeclaration<'a>) {
            if self.template && owned_name(alias.id.name.as_str()) {
                self.aliases.push(alias.id.name.to_string());
            }
            walk::walk_ts_type_alias_declaration(self, alias);
        }
        fn visit_ts_as_expression(&mut self, cast: &TSAsExpression<'a>) {
            if self.template
                && matches!(&cast.expression, Expression::Identifier(name) if name.name == "mine")
                && let oxc_ast::ast::TSType::TSTypeReference(reference) = &cast.type_annotation
                && let TSTypeName::IdentifierReference(name) = &reference.type_name
                && owned_name(name.name.as_str())
            {
                self.casts.insert(name.name.to_string());
            }
            walk::walk_ts_as_expression(self, cast);
        }
    }
    let allocator = oxc_allocator::Allocator::default();
    let parsed = oxc_parser::Parser::new(&allocator, code, oxc_span::SourceType::tsx()).parse();
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    let mut facts = Facts::default();
    facts.visit_program(&parsed.program);
    facts.aliases.sort();
    (facts.aliases, facts.casts)
}

/// Called only for inline projections with component usages, before any root
/// constructor-pair declarations. Reuse the cached binding table and the
/// conservative template name union, including authored type-only reads.
/// Neither authored text nor unrelated generated helper names are scanned.
pub(crate) fn prepare_component_helpers(summary: &Croquis, additional: impl Fn(&str) -> bool) {
    CURRENT.with_borrow_mut(|projection| {
        for &base in COMPONENT_HELPERS {
            if let Some(local) =
                super::super::helpers::hygiene::fresh_private_alias(summary, base, |name| {
                    projection.bound.iter().any(|bound| bound == name) || additional(name)
                })
            {
                projection.component_helpers.push((base, local));
            }
        }
    });
}

/// The public summary-only generator has no template tree from which to read
/// type references. Keep this fallback separate from runtime/unused anchors,
/// and parse only retained expressions that can name one of the `$` helpers.
pub(crate) fn component_helper_reads_without_ast(summary: &Croquis) -> FxHashSet<String> {
    use vize_croquis::ScopeData;

    fn relevant(expression: &str) -> bool {
        expression.contains('$') || expression.contains("\\u")
    }

    fn expression<'a>(
        names: &mut FxHashSet<String>,
        seen: &mut FxHashSet<&'a str>,
        expression: &'a str,
    ) {
        if relevant(expression) && seen.insert(expression) {
            vize_atelier_sfc::script::collect_template_expression_read_identifiers(
                expression, names,
            );
        }
    }

    fn pattern<'a>(names: &mut FxHashSet<String>, seen: &mut FxHashSet<&'a str>, source: &'a str) {
        if relevant(source) && seen.insert(source) {
            let expression = cstr!("({source}) => {{}}");
            vize_atelier_sfc::script::collect_template_expression_read_identifiers(
                &expression,
                names,
            );
        }
    }

    let mut names = FxHashSet::default();
    let mut seen = FxHashSet::default();
    for retained in &summary.template_expressions {
        expression(&mut names, &mut seen, &retained.content);
        if let Some(guard) = &retained.vif_guard {
            expression(&mut names, &mut seen, guard);
        }
    }
    for usage in vize_croquis::facts::component_usage_slice(summary) {
        if let Some(guard) = &usage.vif_guard {
            expression(&mut names, &mut seen, guard);
        }
        for prop in &usage.props {
            if prop.is_dynamic
                && let Some(value) = &prop.value
            {
                expression(&mut names, &mut seen, value);
            }
        }
        for event in &usage.events {
            if let Some(handler) = &event.handler {
                expression(&mut names, &mut seen, handler);
            }
        }
    }
    let mut patterns = FxHashSet::default();
    for scope in summary.scopes.iter() {
        match scope.data() {
            ScopeData::VFor(data) => {
                pattern(&mut names, &mut patterns, &data.value_alias);
                if let Some(key) = &data.key_alias {
                    pattern(&mut names, &mut patterns, key);
                }
                if let Some(index) = &data.index_alias {
                    pattern(&mut names, &mut patterns, index);
                }
                expression(&mut names, &mut seen, &data.source);
                if let Some(key) = &data.key_expression {
                    expression(&mut names, &mut seen, key);
                }
            }
            ScopeData::EventHandler(data) => {
                if let Some(handler) = &data.handler_expression {
                    expression(&mut names, &mut seen, handler);
                }
            }
            ScopeData::VSlot(data) => {
                if let Some(source) = &data.props_pattern {
                    pattern(&mut names, &mut patterns, source);
                }
            }
            _ => {}
        }
    }
    names
}

pub(crate) fn rewrites_component_helpers() -> bool {
    CURRENT.with_borrow(|projection| !projection.component_helpers.is_empty())
}

/// An immediate generated reference: the hoisted module expression is already
/// hygienic, while an inline reference follows the private declaration's name.
pub(crate) fn component_helper(name: &'static str, hoisted: bool) -> ComponentHelper {
    ComponentHelper { name, hoisted }
}

pub(crate) struct ComponentHelper {
    name: &'static str,
    hoisted: bool,
}

impl ComponentHelper {
    fn with_name<T>(&self, use_name: impl FnOnce(&str) -> T) -> T {
        if self.hoisted {
            return use_name(self.name);
        }
        CURRENT.with_borrow(|projection| {
            let name = projection
                .component_helpers
                .iter()
                .find(|(base, _)| *base == self.name)
                .map_or(self.name, |(_, local)| local.as_str());
            use_name(name)
        })
    }
}

impl fmt::Display for ComponentHelper {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.with_name(|name| formatter.write_str(name))
    }
}

impl EmitLen for ComponentHelper {
    fn hole_len(&self) -> usize {
        self.with_name(str::len)
    }
}

impl<B: TsBuf> EmitHole<B> for ComponentHelper {
    fn emit_hole(&self, buffer: &mut B) {
        self.with_name(|name| buffer.push_ts_str(name));
    }
}

/// Rewrite only the generated component-check helper fragment. This rare
/// collision path never receives authored expressions or the whole document.
pub(crate) fn push_component_helper_text(ts: &mut impl crate::virtual_ts::TsText, text: &str) {
    if !rewrites_component_helpers() {
        push_lib_text(ts, text);
        return;
    }
    CURRENT.with_borrow(|projection| {
        let is_word = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$';
        let bytes = text.as_bytes();
        let (mut copied, mut index) = (0, 0);
        while let Some(&byte) = bytes.get(index) {
            if !is_word(byte) {
                index += 1;
                continue;
            }
            let start = index;
            while bytes.get(index).is_some_and(|&byte| is_word(byte)) {
                index += 1;
            }
            let member = start
                .checked_sub(1)
                .is_some_and(|before| bytes.get(before) == Some(&b'.'));
            if !member
                && let Some((_, local)) = projection
                    .component_helpers
                    .iter()
                    .find(|(base, _)| text.get(start..index).is_some_and(|word| word == *base))
            {
                push_lib_text(ts, text.get(copied..start).unwrap_or_default());
                ts.push_str(local);
                copied = index;
            }
        }
        push_lib_text(ts, text.get(copied..).unwrap_or_default());
    });
}
