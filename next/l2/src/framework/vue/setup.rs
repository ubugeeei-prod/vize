//! `<script setup>` facts, observed inside the single L2 Program walk.
//!
//! Macro calls: Vue reads macros only in top-level expression statements and in the
//! initializers of top-level, non-`declare` variable declarators, after
//! removing TypeScript expression wrappers and parentheses. A `withDefaults`
//! call also records the `defineProps` call it wraps, and each `defineProps`
//! call records the prop keys its runtime argument declares. The first
//! `defineProps` call declares the component's props contract.

mod bindings;
mod names;
pub(in crate::framework::vue) use names::Names;
mod props;
pub(in crate::framework::vue) use bindings::Bindings;
pub use bindings::{ReactiveSource, SetupBinding, SetupBindingKind};
pub use props::{PropsDestructure, PropsField};

use super::contract::{
    self, ComponentContract, ContractCheckpoint, ContractDraft, LocalTypes, PropsDraft,
};
use super::{MacroKind, lookup, unwrap_ts};
use crate::file::{ScopeId, ScriptUnit};
use crate::lang::js::{CallEvent, DeclaredEvent, L2IrObserver, StatementEvent};
use crate::resolution::ResolutionErrorKind;
use alloc::vec::Vec;
use oxc_ast::ast::{CallExpression, Expression, Statement};
use oxc_span::GetSpan;
use vize_shared_lib::Span;

/// One top-level macro call. Spans are authored file coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MacroCall {
    pub kind: MacroKind,
    /// The whole call expression.
    pub span: Span,
    pub callee: Span,
    /// The type argument list, angle brackets included.
    pub type_arguments: Option<Span>,
    /// From the first argument's start to the last argument's end.
    pub arguments: Option<Span>,
    /// The declarator pattern the call initializes. A `defineProps` call
    /// wrapped by `withDefaults` carries the wrapper's pattern.
    pub declarator: Option<Span>,
}

/// The facts of one `<script setup>` Program.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SetupAnalysis {
    macro_calls: Vec<MacroCall>,
    runtime_prop_keys: Vec<Span>,
    bindings: Vec<SetupBinding>,
    names: Names,
    props_destructure: Option<PropsDestructure>,
    unclassified: Vec<Span>,
    contract: ComponentContract,
}

impl SetupAnalysis {
    /// Top-level macro calls in source order.
    #[must_use]
    pub fn macro_calls(&self) -> &[MacroCall] {
        &self.macro_calls
    }

    /// The string-named keys `defineProps` runtime arguments declare, in
    /// source order: an identifier key, or a string literal's contents.
    /// Type-argument props belong to the props contract.
    #[must_use]
    pub fn runtime_prop_keys(&self) -> &[Span] {
        &self.runtime_prop_keys
    }

    /// Bindings introduced by top-level identifiers, imports, functions,
    /// classes, enums and `defineProps` destructure locals, in source order.
    /// Props read without a local belong to the props contract.
    #[must_use]
    pub fn bindings(&self) -> &[SetupBinding] {
        &self.bindings
    }

    /// The original parser's decoded identity for an escaped binding or runtime
    /// prop key. `None` means its authored spelling is already the identity.
    #[must_use]
    pub fn decoded_name(&self, span: Span) -> Option<&str> {
        self.names.decoded(span)
    }

    /// The `defineProps` destructure, when there is one.
    #[must_use]
    pub fn props_destructure(&self) -> Option<&PropsDestructure> {
        self.props_destructure.as_ref()
    }

    /// The component contract the macros declare.
    #[must_use]
    pub fn contract(&self) -> &ComponentContract {
        &self.contract
    }

    /// `defineProps` destructure patterns whose bindings are not classified
    /// (a second destructure, or one Vue rejects), and runtime prop keys
    /// whose decoded identity is not representable as UTF-8. A consumer that needs every
    /// binding refuses a non-empty list.
    #[must_use]
    pub fn unclassified(&self) -> &[Span] {
        &self.unclassified
    }
}

/// Why the observed facts do not cover the whole Program.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SetupAnalysisIncomplete {
    /// The walk never started a Program.
    NoProgram,
    /// The observer saw a second Program; it observes exactly one.
    SecondProgram,
    /// Some top-level statement produced no event.
    MissingStatements { observed: usize, expected: usize },
    /// A span left the 32-bit file coordinate space.
    SpanOverflow,
}

/// Collects the facts of one `<script setup>` Program from its top-level
/// statement events. Pass it to `L2IrProducer::program_observed`, then
/// [`Self::finish`].
#[derive(Debug, Default)]
pub struct SetupObserver<'a> {
    program: Option<Program>,
    second_program: bool,
    overflow: bool,
    observed: usize,
    calls: Vec<MacroCall>,
    runtime_prop_keys: Vec<Span>,
    bindings: bindings::Bindings<'a>,
    types: LocalTypes<'a>,
    contract: ContractDraft<'a>,
}

#[derive(Debug, Clone, Copy)]
struct Program {
    scope: ScopeId,
    base: u32,
    statements: usize,
}

impl<'a> SetupObserver<'a> {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Configure Vue's script-setup static-hoist classification.
    ///
    /// Vue enables it for a setup-only SFC and disables it when a normal
    /// `<script>` block is present. The observer defaults to the setup-only
    /// behavior because it sees one Program rather than the SFC descriptor.
    #[must_use]
    pub fn with_hoist_static(mut self, enabled: bool) -> Self {
        self.bindings.set_hoist_static(enabled);
        self
    }

    /// Classify props destructures as reactive bindings, or as ordinary locals.
    /// Vue 3.5 enables the transform by default.
    #[must_use]
    pub fn with_props_destructure(mut self, enabled: bool) -> Self {
        self.bindings.set_props_destructure(enabled);
        self
    }

    /// The facts, once every top-level statement was seen.
    pub fn finish(mut self) -> Result<SetupAnalysis, SetupAnalysisIncomplete> {
        let Some(program) = self.program else {
            return Err(SetupAnalysisIncomplete::NoProgram);
        };
        if self.second_program {
            return Err(SetupAnalysisIncomplete::SecondProgram);
        }
        if self.overflow || self.bindings.overflow {
            return Err(SetupAnalysisIncomplete::SpanOverflow);
        }
        if self.observed != program.statements {
            return Err(SetupAnalysisIncomplete::MissingStatements {
                observed: self.observed,
                expected: program.statements,
            });
        }
        self.bindings.names.finish();
        Ok(SetupAnalysis {
            macro_calls: self.calls,
            runtime_prop_keys: self.runtime_prop_keys,
            bindings: self.bindings.rows,
            names: self.bindings.names,
            props_destructure: self.bindings.props,
            unclassified: self.bindings.unclassified,
            contract: self.contract.finish(&self.types, self.bindings.defaults),
        })
    }

    fn authored(&mut self, base: u32, span: oxc_span::Span) -> Span {
        authored(base, span, &mut self.overflow)
    }

    fn expression(&mut self, base: u32, expression: &Expression<'a>, declarator: Option<Span>) {
        if let Expression::CallExpression(call) = unwrap_ts(expression) {
            self.call(base, call, declarator);
        }
    }

    fn call(&mut self, base: u32, call: &CallExpression<'a>, declarator: Option<Span>) {
        let Some(callee) = super::direct_callee(call) else {
            return;
        };
        let Some(row) = lookup(callee.name.as_str()) else {
            return;
        };
        let arguments = match (call.arguments.first(), call.arguments.last()) {
            (Some(first), Some(last)) => {
                Some(oxc_span::Span::new(first.span().start, last.span().end))
            }
            _ => None,
        };
        let record = MacroCall {
            kind: row.kind,
            span: self.authored(base, call.span),
            callee: self.authored(base, callee.span),
            type_arguments: call
                .type_arguments
                .as_ref()
                .map(|arguments| self.authored(base, arguments.span)),
            arguments: arguments.map(|span| self.authored(base, span)),
            declarator,
        };
        self.calls.push(record);
        if row.kind == MacroKind::DefineProps {
            self.define_props(base, record.span, call);
        } else {
            let overflow = &mut self.overflow;
            self.contract
                .call(row.kind, record.span, declarator, call, &mut |span| {
                    authored(base, span, overflow)
                });
        }
        if row.kind == MacroKind::WithDefaults
            && let Some(inner) = super::with_defaults_props(call)
        {
            self.call(base, inner, declarator);
            let inner = self.authored(base, inner.span);
            let overflow = &mut self.overflow;
            if let Some(defaults) = call.arguments.get(1)
                && let Some(props) = self
                    .contract
                    .props
                    .as_mut()
                    .filter(|props| props.declaration() == inner)
            {
                props.defaults(defaults, &mut |span| authored(base, span, overflow));
            }
        }
    }

    /// The runtime keys every call declares; the first call's contract.
    fn define_props(&mut self, base: u32, span: Span, call: &CallExpression<'a>) {
        let overflow = &mut self.overflow;
        let authored = &mut |span| authored(base, span, overflow);
        let runtime = call.arguments.first().map(|argument| {
            let read = contract::runtime_props(argument, &mut *authored);
            (authored(argument.span()), read)
        });
        if let Some((_, read)) = &runtime {
            for named in &read.props {
                self.bindings.names.record(named.prop.name, named.key);
            }
            self.runtime_prop_keys
                .extend(read.props.iter().map(|named| named.prop.name));
            if !read.escaped.is_empty() {
                escaped_runtime_props(
                    &read.escaped,
                    &mut self.bindings,
                    &mut self.runtime_prop_keys,
                );
            }
        }
        if self.contract.props.is_some() {
            self.contract.duplicates.push(span);
            return;
        }
        let type_argument = call
            .type_arguments
            .as_ref()
            .and_then(|arguments| arguments.params.first());
        self.contract.props = Some(PropsDraft::new(span, type_argument, runtime, authored));
    }
}

/// Escaped keys retain source order without another read of the Program.
#[cold]
#[inline(never)]
fn escaped_runtime_props(
    escaped: &[contract::EscapedProp<'_>],
    bindings: &mut bindings::Bindings<'_>,
    keys: &mut Vec<Span>,
) {
    for prop in escaped {
        if let Some((key, name)) = prop.identity {
            bindings.names.record(name, key);
            keys.push(name);
        } else {
            bindings.unclassified.push(prop.literal);
        }
    }
    keys.sort_unstable_by_key(|span| (span.start, span.end));
}

fn authored(base: u32, span: oxc_span::Span, overflow: &mut bool) -> Span {
    match (base.checked_add(span.start), base.checked_add(span.end)) {
        (Some(start), Some(end)) => Span::new(start, end),
        _ => {
            *overflow = true;
            Span::new(0, 0)
        }
    }
}

impl<'a> L2IrObserver<'a> for SetupObserver<'a> {
    type Checkpoint = SetupCheckpoint;

    fn unit(&mut self, unit: &ScriptUnit) {
        if self.program.is_some() {
            self.second_program = true;
            return;
        }
        self.program = Some(Program {
            scope: unit.scope,
            base: unit.span.start,
            statements: unit.origin.length,
        });
    }

    fn imports(&mut self, entries: &[oxc_syntax::module_record::ImportEntry<'a>]) {
        if self.program.is_some() && !self.second_program {
            self.bindings.imports(entries);
        }
    }

    fn statement(&mut self, event: StatementEvent<'_, 'a>) {
        let Some(program) = self.program else {
            return;
        };
        if self.second_program || event.scope != program.scope {
            return;
        }
        self.observed += 1;
        match event.statement {
            Statement::ExpressionStatement(statement) => {
                self.expression(program.base, &statement.expression, None);
            }
            Statement::VariableDeclaration(declaration) if !declaration.declare => {
                for declarator in &declaration.declarations {
                    if let Some(init) = &declarator.init {
                        let pattern = self.authored(program.base, declarator.id.span());
                        self.expression(program.base, init, Some(pattern));
                    }
                }
            }
            _ => {}
        }
        self.bindings.statement(program.base, event.statement);
        let overflow = &mut self.overflow;
        self.types.statement(event.statement, &mut |span| {
            authored(program.base, span, overflow)
        });
    }

    fn declared(&mut self, _: DeclaredEvent<'_, 'a>) {}

    fn checkpoint(&self) -> SetupCheckpoint {
        SetupCheckpoint {
            calls: self.calls.len(),
            runtime_prop_keys: self.runtime_prop_keys.len(),
            observed: self.observed,
            bindings: self.bindings.rows.len(),
            names: self.bindings.names.len(),
            props: self.bindings.props.is_some(),
            unclassified: self.bindings.unclassified.len(),
            defaults: self.bindings.defaults.len(),
            types: self.types.len(),
            contract: self.contract.checkpoint(),
        }
    }

    fn call(&mut self, _: CallEvent<'_, 'a>) -> Result<(), ResolutionErrorKind> {
        Ok(())
    }

    /// A rolled-back statement no longer counts as observed.
    fn rollback(&mut self, checkpoint: SetupCheckpoint) {
        self.calls.truncate(checkpoint.calls);
        self.runtime_prop_keys
            .truncate(checkpoint.runtime_prop_keys);
        self.observed = checkpoint.observed;
        self.bindings.rows.truncate(checkpoint.bindings);
        self.bindings.names.truncate(checkpoint.names);
        self.bindings.unclassified.truncate(checkpoint.unclassified);
        if !checkpoint.props {
            self.bindings.props = None;
        }
        self.bindings.defaults.truncate(checkpoint.defaults);
        self.types.truncate(checkpoint.types);
        self.contract.rollback(checkpoint.contract);
    }
}

/// Row counts before a walk subtree; statement facts never straddle one.
#[derive(Debug, Clone, Copy)]
pub struct SetupCheckpoint {
    calls: usize,
    runtime_prop_keys: usize,
    observed: usize,
    bindings: usize,
    names: usize,
    props: bool,
    unclassified: usize,
    defaults: usize,
    types: usize,
    contract: ContractCheckpoint,
}
