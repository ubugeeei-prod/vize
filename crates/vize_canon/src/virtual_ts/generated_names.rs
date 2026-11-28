//! Names the generator writes where the SFC's type parameters are bound.
//!
//! `generic="Props"` binds `Props` in `__setup` and in every generic signature
//! the module declares, so a generated reference spelled `Props` would resolve
//! to the parameter instead (#11485). The generator therefore never spells a
//! name an authored parameter binds:
//!
//! - a module declaration it owns takes the first `{name}_{n}` no parameter
//!   binds, and public names are re-exported from it (an authored type of the
//!   same name is the SFC's own declaration and keeps its spelling);
//! - a lib type is reached through `globalThis`, which no parameter or
//!   authored declaration can bind;
//! - a shared helper is reached through a module alias with a fresh name.
//!
//! A lib type the SFC declares or imports itself is reached the same way
//! (#12536). Without either binding every name is spelled as before.

use core::fmt;
use std::cell::RefCell;

use vize_carton::{FxHashSet, String, append, cstr};
use vize_l0::ts_emit::{EmitHole, EmitLen, TsBuf};

use super::generic_parameters::GenericParameters;
use vize_croquis::Croquis;

#[derive(Default)]
struct Projection {
    bound: Vec<String>,
    authored: Vec<String>,
    /// Entries of [`LIB_TYPES`] an authored binding shadows.
    shadowed: Vec<&'static str>,
    /// Helper forwarding aliases `(fresh, helper, constraints)` emitted once.
    forwarded: Vec<(String, &'static str, &'static [&'static str])>,
    /// New inline component helpers whose spelling an authored binding owns.
    component_helpers: Vec<(&'static str, String)>,
}

thread_local! {
    /// Projections are synchronous per thread, like the bindings table.
    static CURRENT: RefCell<Projection> = RefCell::new(Projection::default());
}

/// Restores an outer projection's names on return and unwinding.
pub(crate) struct Binding(Option<Projection>);

impl Drop for Binding {
    fn drop(&mut self) {
        if let Some(outer) = self.0.take() {
            CURRENT.with_borrow_mut(|current| *current = outer);
        }
    }
}

/// Bind the authored type parameter names for one projection, beside the
/// module types the SFC declares itself.
pub(crate) fn bind(parameters: Option<&GenericParameters>, summary: &Croquis) -> Binding {
    let authored = summary.type_exports.iter();
    let binding = bind_names(parameters, authored.map(|export| export.name.as_str()));
    // One bindings table for the scan; a batch projection binds uncached.
    let _bindings = crate::virtual_ts::script_facts::ensure_bindings(summary);
    let shadowed = LIB_TYPES
        .iter()
        .copied()
        .filter(|name| crate::virtual_ts::helpers::hygiene::authored_binding(summary, name))
        .collect();
    CURRENT.with_borrow_mut(|projection| projection.shadowed = shadowed);
    binding
}

fn bind_names<'a>(
    parameters: Option<&GenericParameters>,
    authored_types: impl IntoIterator<Item = &'a str>,
) -> Binding {
    let bound: Vec<String> = parameters
        .into_iter()
        .flat_map(GenericParameters::parameter_names)
        .map(String::from)
        .collect();
    let authored = if bound.is_empty() {
        Vec::new()
    } else {
        authored_types.into_iter().map(String::from).collect()
    };
    let projection = Projection {
        bound,
        authored,
        shadowed: Vec::new(),
        forwarded: Vec::new(),
        component_helpers: Vec::new(),
    };
    Binding(Some(CURRENT.with_borrow_mut(|current| {
        std::mem::replace(current, projection)
    })))
}

/// Only these private additions need a new inline spelling. Shared SDK
/// references already name their external module and keep their public ABI.
const COMPONENT_HELPERS: &[&str] = &[
    "$PublicInstanceProps",
    "$ComponentPublicOverloads",
    "$FinitePropKeys",
    "$StaticRawKeys",
    "$ComponentSourcePropKeys",
    "$SetupPropKeys",
    "$AdditionalComponentProps",
    "$ExpandedComponentUsageProps",
    "$ComponentUsageProps",
];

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
                super::helpers::hygiene::fresh_private_alias(summary, base, |name| {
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

fn fresh(projection: &Projection, base: &str) -> Option<String> {
    let bound = |name: &str| projection.bound.iter().any(|bound| bound == name);
    let authored = |name: &str| projection.authored.iter().any(|authored| authored == name);
    if !bound(base) || authored(base) {
        return None;
    }
    (1usize..)
        .map(|suffix| cstr!("{base}_{suffix}"))
        .find(|candidate| !bound(candidate) && !authored(candidate))
}

/// A module declaration the generator owns: its declaration and every
/// reference use this spelling.
pub(crate) fn declared(base: &'static str) -> String {
    CURRENT
        .with_borrow(|projection| fresh(projection, base))
        .unwrap_or(String::const_new(base))
}

/// [`declared`] for a computed name.
pub(crate) fn declared_dynamic(base: &str) -> String {
    CURRENT
        .with_borrow(|projection| fresh(projection, base))
        .unwrap_or_else(|| String::from(base))
}

/// Head of an exported generated declaration: `export type Props` or, when a
/// parameter binds the public name, `type Props_1`. Close the declaration
/// with [`reexport`].
pub(crate) fn export_type(public: &'static str) -> ExportHead {
    let local = declared(public);
    ExportHead {
        exported: local == public,
        local,
    }
}

pub(crate) struct ExportHead {
    exported: bool,
    local: String,
}

/// Head of a module-local generated declaration: `type $ResolvedProps`.
pub(crate) fn local_type(base: &'static str) -> ExportHead {
    ExportHead {
        exported: false,
        local: declared(base),
    }
}

impl ExportHead {
    fn keyword(&self) -> &'static str {
        if self.exported {
            "export type "
        } else {
            "type "
        }
    }
}

impl fmt::Display for ExportHead {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.keyword())?;
        formatter.write_str(&self.local)
    }
}

impl EmitLen for ExportHead {
    fn hole_len(&self) -> usize {
        self.keyword().len() + self.local.len()
    }
}

impl<B: TsBuf> EmitHole<B> for ExportHead {
    fn emit_hole(&self, buffer: &mut B) {
        buffer.push_ts_str(self.keyword());
        buffer.push_ts_str(&self.local);
    }
}

/// Re-export a renamed public declaration under its public name.
pub(crate) fn reexport(ts: &mut crate::virtual_ts::TextBuf, public: &'static str) {
    let local = declared(public);
    if local != public {
        append!(*ts, "export type {{ {local} as {public} }};\n");
    }
}

/// Every lib type [`lib`] spells or [`push_lib_text`] rewrites, checked against
/// the SFC's bindings once per projection.
const LIB_TYPES: &[&str] = &[
    "AnimationEvent",
    "ArrayConstructor",
    "Awaited",
    "BooleanConstructor",
    "Capitalize",
    "ClipboardEvent",
    "CompositionEvent",
    "Date",
    "DateConstructor",
    "DragEvent",
    "Element",
    "ErrorEvent",
    "Event",
    "Exclude",
    "Extract",
    "FocusEvent",
    "FormDataEvent",
    "Function",
    "FunctionConstructor",
    "GlobalEventHandlersEventMap",
    "HashChangeEvent",
    "HTMLElementTagNameMap",
    "InputEvent",
    "InstanceType",
    "Iterable",
    "KeyboardEvent",
    "Lowercase",
    "MathMLElementTagNameMap",
    "MessageEvent",
    "MouseEvent",
    "NoInfer",
    "NonNullable",
    "NumberConstructor",
    "Object",
    "ObjectConstructor",
    "Omit",
    "Parameters",
    "Partial",
    "Pick",
    "PointerEvent",
    "PopStateEvent",
    "PropertyKey",
    "Readonly",
    "Record",
    "Required",
    "ReturnType",
    "SecurityPolicyViolationEvent",
    "StorageEvent",
    "StringConstructor",
    "SubmitEvent",
    "SVGElementTagNameMap",
    "ThisType",
    "ToggleEvent",
    "TouchEvent",
    "TransitionEvent",
    "Uncapitalize",
    "WheelEvent",
];

/// A lib type, global in every program.
pub(crate) fn lib(name: &'static str) -> String {
    debug_assert!(
        LIB_TYPES.contains(&name),
        "{name} is missing from LIB_TYPES"
    );
    if CURRENT.with_borrow(|projection| {
        projection.bound.iter().any(|bound| bound == name) || projection.shadowed.contains(&name)
    }) {
        cstr!("globalThis.{name}")
    } else {
        String::const_new(name)
    }
}

/// Append generated helper `text` with each [`LIB_TYPES`] reference [`lib`]
/// would qualify spelled `globalThis.{name}`. Never pass authored text.
pub(crate) fn rewrites_lib_text() -> bool {
    CURRENT.with_borrow(|projection| {
        LIB_TYPES.iter().any(|name| {
            projection.shadowed.contains(name)
                || projection.bound.iter().any(|bound| bound == *name)
        })
    })
}

pub(crate) fn push_lib_text(ts: &mut impl crate::virtual_ts::TsText, text: &str) {
    let qualified: Vec<&'static str> = CURRENT.with_borrow(|projection| {
        LIB_TYPES
            .iter()
            .copied()
            .filter(|name| {
                projection.shadowed.contains(name)
                    || projection.bound.iter().any(|bound| bound == *name)
            })
            .collect()
    });
    if qualified.is_empty() {
        ts.push_str(text);
        return;
    }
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
            .and_then(|before| bytes.get(before))
            .is_some_and(|&before| before == b'.');
        if !member
            && text
                .get(start..index)
                .is_some_and(|word| qualified.contains(&word))
        {
            ts.push_str(text.get(copied..start).unwrap_or_default());
            ts.push_str("globalThis.");
            copied = start;
        }
    }
    ts.push_str(text.get(copied..).unwrap_or_default());
}

/// The awaited return of `__setup` instantiated with `arguments` (`<T>` or
/// empty): every module alias derived from setup reads it.
pub(crate) fn setup_return(arguments: &str) -> SetupReturn<'_> {
    SetupReturn {
        awaited: lib("Awaited"),
        return_type: lib("ReturnType"),
        arguments,
    }
}

pub(crate) struct SetupReturn<'a> {
    awaited: String,
    return_type: String,
    arguments: &'a str,
}

impl SetupReturn<'_> {
    fn pieces(&self) -> [&str; 6] {
        [
            &self.awaited,
            "<",
            &self.return_type,
            "<typeof __setup",
            self.arguments,
            ">>",
        ]
    }
}

impl fmt::Display for SetupReturn<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.pieces()
            .iter()
            .try_for_each(|piece| formatter.write_str(piece))
    }
}

impl EmitLen for SetupReturn<'_> {
    fn hole_len(&self) -> usize {
        self.pieces().iter().map(|piece| piece.len()).sum()
    }
}

impl<B: TsBuf> EmitHole<B> for SetupReturn<'_> {
    fn emit_hole(&self, buffer: &mut B) {
        for piece in self.pieces() {
            buffer.push_ts_str(piece);
        }
    }
}

/// A shared helper type; `constraints` spell its parameters' constraints (``
/// for none). Helpers are global in batch projections and module-local in
/// standalone ones, so a bound name is forwarded through a module alias
/// declared by [`emit_forwarded_helpers`].
pub(crate) fn helper(name: &'static str, constraints: &'static [&'static str]) -> String {
    CURRENT.with_borrow_mut(|projection| {
        let Some(local) = fresh(projection, name) else {
            return String::const_new(name);
        };
        if !projection
            .forwarded
            .iter()
            .any(|(forwarded, _, _)| *forwarded == local)
        {
            projection
                .forwarded
                .push((local.clone(), name, constraints));
        }
        local
    })
}

/// The line prefix of a template use projected onto its setup binding.
pub(crate) const TEMPLATE_USE_PREFIX: &str = "/* __vize_template_use */ typeof ";

/// The line prefix of a template use's unwrapped, const-preserving hover proxy.
pub(crate) const TEMPLATE_HOVER_PREFIX: &str = "/* __vize_template_hover */ const ";

/// Declare the helper aliases requested so far, outside every generic scope.
pub(crate) fn emit_forwarded_helpers(ts: &mut crate::virtual_ts::TextBuf) {
    CURRENT.with_borrow(|projection| {
        for (local, helper, constraints) in &projection.forwarded {
            if constraints.is_empty() {
                append!(*ts, "type {local} = {helper};\n");
                continue;
            }
            let (mut parameters, mut arguments) = (String::default(), String::default());
            for (index, constraint) in constraints.iter().enumerate() {
                let separator = if index > 0 { ", " } else { "" };
                append!(arguments, "{separator}__A{index}");
                append!(parameters, "{separator}__A{index}");
                if !constraint.is_empty() {
                    append!(parameters, " extends {constraint}");
                }
            }
            append!(*ts, "type {local}<{parameters}> = {helper}<{arguments}>;\n");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_croquis::{Analyzer, AnalyzerOptions};

    fn component_summary(script: &str) -> Croquis {
        let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
        analyzer.analyze_script_setup(script);
        analyzer.finish()
    }

    #[test]
    fn new_component_helpers_avoid_each_authored_binding_kind() {
        for &name in COMPONENT_HELPERS {
            for script in [
                cstr!("type {name} = {{ authored: string }};"),
                cstr!("import type {{ Authored as {name} }} from './authored';"),
                cstr!("import {{ mine as {name} }} from './authored';"),
                cstr!("import * as {name} from './authored';"),
            ] {
                let summary = component_summary(&script);
                let _binding = bind(None, &summary);
                prepare_component_helpers(&summary, |_| false);
                let selected = component_helper(name, false);
                assert_eq!(cstr!("{selected}"), cstr!("{name}_1"), "{script}");
                assert_eq!(cstr!("{}", component_helper(name, true)), name);
                let generated = cstr!("type {name}<T> = {name}<T>; type {name}Extra = C.{name};");
                let mut rewritten = crate::virtual_ts::TextBuf::default();
                push_component_helper_text(&mut rewritten, &generated);
                assert_eq!(
                    rewritten,
                    cstr!("type {name}_1<T> = {name}_1<T>; type {name}Extra = C.{name};"),
                    "{script}",
                );
            }
        }
    }

    #[test]
    fn private_component_names_respect_suffixes_generics_and_projection_lifetimes() {
        let summary = component_summary(
            "type $ComponentUsageProps = string; type $ComponentUsageProps_1 = number;",
        );
        let parameters = GenericParameters::parse("$ComponentUsageProps_2");
        let _outer = bind(Some(&parameters), &summary);
        prepare_component_helpers(&summary, |name| name == "$ComponentUsageProps_3");
        assert_eq!(
            cstr!("{}", component_helper("$ComponentUsageProps", false)),
            "$ComponentUsageProps_4",
        );
        {
            let clean = component_summary("const mine = 'yes';");
            let _inner = bind(None, &clean);
            prepare_component_helpers(&clean, |_| false);
            assert!(!rewrites_component_helpers());
            assert_eq!(
                cstr!("{}", component_helper("$ComponentUsageProps", false)),
                "$ComponentUsageProps",
            );
        }
        assert_eq!(
            cstr!("{}", component_helper("$ComponentUsageProps", false)),
            "$ComponentUsageProps_4",
        );
        // Existing component helpers are outside this narrowly owned rename.
        assert_eq!(
            cstr!("{}", component_helper("$ComponentRawProps", false)),
            "$ComponentRawProps",
        );
    }

    #[test]
    fn template_only_type_reads_reserve_private_helpers_and_their_suffixes() {
        let script = "import Child from './Child.vue'; const mine = { authored: 'yes' };";
        let template = "<Child :label=\"(mine as $ComponentUsageProps).authored\"/><Child :label=\"(mine as $ComponentUsageProps_1).authored\"/><Child :label=\"(mine as $ComponentUsageProps_2).authored\"/>";
        let allocator = vize_carton::Allocator::new();
        let (root, errors) = vize_armature::parse(&allocator, template);
        assert!(errors.is_empty(), "{errors:?}");
        let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
        analyzer.analyze_script_setup(script);
        analyzer.analyze_template(&root);
        let summary = analyzer.finish();
        let reads = summary.template_expression_reads.as_ref().unwrap();
        assert!(
            !reads
                .values()
                .flatten()
                .any(|name| name == "$ComponentUsageProps")
        );
        for tree in [Some(&root), None] {
            let output = crate::virtual_ts::generate_virtual_ts(&summary, Some(script), tree, 0);
            let (aliases, casts) = component_helper_hygiene_facts(&output.code);
            assert_eq!(
                aliases,
                [
                    "$AdditionalComponentProps",
                    "$ComponentPublicOverloads",
                    "$ComponentSourcePropKeys",
                    "$ComponentUsageProps_3",
                    "$ExpandedComponentUsageProps",
                    "$FinitePropKeys",
                    "$PublicInstanceProps",
                    "$SetupPropKeys",
                    "$StaticRawKeys",
                ]
            );
            assert_eq!(
                casts,
                [
                    "$ComponentUsageProps",
                    "$ComponentUsageProps_1",
                    "$ComponentUsageProps_2"
                ]
                .into_iter()
                .map(str::to_owned)
                .collect::<std::collections::BTreeSet<_>>()
            );
        }
    }

    #[test]
    fn unbound_names_keep_their_spelling() {
        let parameters = GenericParameters::parse("T extends string");
        let _binding = bind_names(Some(&parameters), []);
        assert_eq!(declared("Props"), "Props");
        assert_eq!(cstr!("{}", export_type("Props")), "export type Props");
        assert_eq!(
            cstr!("{}", setup_return("<T>")),
            "Awaited<ReturnType<typeof __setup<T>>>"
        );
        assert_eq!(lib("Record"), "Record");
        assert_eq!(helper("$PublicEmit", &[""]), "$PublicEmit");
        let mut ts = crate::virtual_ts::TextBuf::default();
        reexport(&mut ts, "Props");
        emit_forwarded_helpers(&mut ts);
        assert_eq!(ts, "");
    }

    #[test]
    fn bound_names_take_fresh_spellings() {
        let parameters =
            GenericParameters::parse("Props, Props_1, Record, $PublicEmit, $NativeElement");
        let _binding = bind_names(Some(&parameters), ["Props_3"]);
        assert_eq!(declared("Props"), "Props_2");
        assert_eq!(cstr!("{}", export_type("Props")), "type Props_2");
        assert_eq!(lib("Record"), "globalThis.Record");
        assert_eq!(helper("$PublicEmit", &[""]), "$PublicEmit_1");
        assert_eq!(
            helper("$NativeElement", &["PropertyKey"]),
            "$NativeElement_1"
        );
        let mut ts = crate::virtual_ts::TextBuf::default();
        reexport(&mut ts, "Props");
        emit_forwarded_helpers(&mut ts);
        assert_eq!(
            ts,
            "export type { Props_2 as Props };\ntype $PublicEmit_1<__A0> = $PublicEmit<__A0>;\ntype $NativeElement_1<__A0 extends PropertyKey> = $NativeElement<__A0>;\n"
        );
    }

    #[test]
    fn helper_text_qualifies_only_bound_lib_references() {
        let text = "type $A<C> = $IsAny<InstanceType<C>> extends true ? C.InstanceType : $InstanceTypes<NoInfer<C>>;\n";
        let render = || {
            let mut ts = crate::virtual_ts::TextBuf::default();
            push_lib_text(&mut ts, text);
            ts
        };
        let _unbound = bind_names(None, []);
        assert_eq!(render(), text);
        let parameters = GenericParameters::parse("InstanceType");
        let _bound = bind_names(Some(&parameters), []);
        assert_eq!(
            render(),
            "type $A<C> = $IsAny<globalThis.InstanceType<C>> extends true ? C.InstanceType : $InstanceTypes<NoInfer<C>>;\n"
        );
    }

    #[test]
    fn bindings_restore_the_outer_projection() {
        let outer = GenericParameters::parse("Emits");
        let _outer = bind_names(Some(&outer), []);
        {
            let _inner = bind_names(None, []);
            assert_eq!(declared("Emits"), "Emits");
        }
        assert_eq!(declared("Emits"), "Emits_1");
    }

    #[test]
    fn authored_types_keep_their_spelling() {
        // `Emits` is the SFC's own declaration; no generated alias exists to rename.
        let parameters = GenericParameters::parse("Emits, Props");
        let _binding = bind_names(Some(&parameters), ["Emits", "Props_1"]);
        assert_eq!(declared("Emits"), "Emits");
        assert_eq!(declared("Props"), "Props_2");
    }
}
