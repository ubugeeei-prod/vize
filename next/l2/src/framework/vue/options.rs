//! Options API facts of a normal `<script>`, observed inside the single L2
//! Program walk.
//!
//! The component is the `export default` options object, reached through
//! `defineComponent(..)`/`Vue.extend(..)` calls, TypeScript expression
//! wrappers and same-file component names, or a class component (see
//! [`class`]). Its members are read per option group in a fixed order
//! (props, computed, filters, methods, inject, data, asyncData, setup), then
//! the members of same-file `mixins` and `extends` targets; a mixin name is
//! read once. A group's value may be a same-file object name, and `data`,
//! `asyncData` and `setup` contribute the keys of the object they return.
//! A member spelled twice is listed twice, in reading order. Nothing is
//! resolved across files.

mod bindings;
mod class;
use bindings::ReturnResolutionUncertainty;
pub use bindings::{OptionsBindingAnalysis, OptionsBindingObserver};
mod observer;
mod read;
use observer::Program;

use crate::lang::js::StatementEvent;
use alloc::vec::Vec;
use read::{Entry, Export, Group, Object, ObjectId, Reads, Target, Value};
use vize_shared_lib::Span;

/// How the component is declared.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentShape {
    Options,
    Class,
}

/// The option group, or the class member, that declares a member.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionMemberKind {
    /// `props`, or a field decorated `@Prop` or `@Model`.
    Prop,
    /// `inject`, or a field decorated `@Inject` or `@InjectReactive`.
    Inject,
    /// `computed`, a class accessor, or a field decorated `@PropSync`,
    /// `@ModelSync` or `@VModel` (the computed wrapper over a prop of
    /// another name).
    Computed,
    /// `methods`, or a class method.
    Method,
    /// Vue 2 `filters`.
    Filter,
    /// A key of the object `data` returns (or is), or an undecorated field.
    Data,
    /// A key of the object Nuxt 2 `asyncData` returns.
    AsyncData,
    /// A key of the object `setup` returns.
    Setup,
}

/// One declared member. Spans are authored file coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OptionMember {
    pub kind: OptionMemberKind,
    /// The name: an identifier key, or a string literal's contents.
    pub name: Span,
    /// The key or array element as written, quotes included.
    pub key: Span,
    /// The options object or class declaring the member: the component's
    /// own, a decorator's, or a mixin or `extends` target.
    pub owner: Span,
}

/// A top-level key of an options object.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OptionKey {
    /// An identifier key, or a string literal's contents.
    pub name: Span,
    /// The key as written, quotes included.
    pub key: Span,
}

/// The component a normal `<script>` declares.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComponentOptions {
    pub shape: ComponentShape,
    /// The options object, or the class.
    pub declaration: Span,
    /// Every static top-level key of the options object, in source order,
    /// unknown ones included; none for a class.
    pub option_keys: Vec<OptionKey>,
    /// Members in reading order.
    pub members: Vec<OptionMember>,
    /// String keys in the objects read whose contents are not their source
    /// text; their members are not listed.
    pub escaped: Vec<Span>,
}

/// The facts of one normal `<script>` Program.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OptionsAnalysis {
    component: Option<ComponentOptions>,
}

impl OptionsAnalysis {
    /// The component the `export default` declares, when it declares one.
    #[must_use]
    pub fn component(&self) -> Option<&ComponentOptions> {
        self.component.as_ref()
    }
}

/// Why the observed facts do not cover the whole Program.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionsAnalysisIncomplete {
    NoProgram,
    SecondProgram,
    MissingStatements { observed: usize, expected: usize },
    SpanOverflow,
}

/// Collects the Options API facts of one normal `<script>` Program from its
/// top-level statement events. Pass it to `L2IrProducer::program_observed`,
/// then [`Self::finish`].
#[derive(Debug, Default)]
pub struct OptionsObserver<'a> {
    program: Option<Program>,
    second_program: bool,
    overflow: bool,
    observed: usize,
    reads: Reads<'a>,
}

impl<'a> OptionsObserver<'a> {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// The facts, once every top-level statement was seen.
    pub fn finish(self) -> Result<OptionsAnalysis, OptionsAnalysisIncomplete> {
        self.finish_projection::<false>()
            .map(|projection| projection.analysis)
    }

    fn finish_projection<const TRACK_UNCERTAINTY: bool>(
        self,
    ) -> Result<OptionsBindingAnalysis, OptionsAnalysisIncomplete> {
        let Some(program) = self.program else {
            return Err(OptionsAnalysisIncomplete::NoProgram);
        };
        if self.second_program {
            return Err(OptionsAnalysisIncomplete::SecondProgram);
        }
        if self.overflow {
            return Err(OptionsAnalysisIncomplete::SpanOverflow);
        }
        if self.observed != program.statements {
            return Err(OptionsAnalysisIncomplete::MissingStatements {
                observed: self.observed,
                expected: program.statements,
            });
        }
        let mut uncertainty = ReturnResolutionUncertainty::None;
        Ok(OptionsBindingAnalysis {
            analysis: OptionsAnalysis {
                component: Resolver::new::<TRACK_UNCERTAINTY>(&self.reads)
                    .component::<TRACK_UNCERTAINTY>(&mut uncertainty),
            },
            uncertainty,
        })
    }
    pub(super) fn statement_observed<const TRACK: bool>(&mut self, event: StatementEvent<'_, 'a>) {
        let Some(program) = self.program else {
            return;
        };
        if self.second_program || event.scope != program.scope {
            return;
        }
        self.observed += 1;
        let overflow = &mut self.overflow;
        let base = program.base;
        self.reads
            .statement::<TRACK>(event.statement, &mut |span: oxc_span::Span| match (
                base.checked_add(span.start),
                base.checked_add(span.end),
            ) {
                (Some(start), Some(end)) => Span::new(start, end),
                _ => {
                    *overflow = true;
                    Span::new(0, 0)
                }
            });
    }
}

/// Same-file names: object literals (the last declarator of a name wins)
/// and component options (the first that resolves wins).
struct Resolver<'r, 'a> {
    reads: &'r Reads<'a>,
    objects: Vec<(&'a str, ObjectId)>,
    components: Vec<(&'a str, ObjectId)>,
}

impl<'r, 'a> Resolver<'r, 'a> {
    fn new<const TRACK: bool>(reads: &'r Reads<'a>) -> Self {
        let mut objects: Vec<(&'a str, ObjectId)> = Vec::new();
        for declarator in &reads.declarators {
            if TRACK && declarator.object.is_none() {
                objects.retain(|(name, _)| *name != declarator.name);
            }
            if let Some(index) = declarator.object {
                objects.retain(|(name, _)| *name != declarator.name);
                objects.push((declarator.name, index));
            }
        }
        let mut components: Vec<(&'a str, ObjectId)> = Vec::new();
        let mut changed = true;
        while changed {
            changed = false;
            for declarator in &reads.declarators {
                if components.iter().any(|(name, _)| *name == declarator.name) {
                    if TRACK {
                        changed |= bindings::taint_component(&mut components, declarator);
                    }
                    continue;
                }
                let resolved = match declarator.options {
                    Some(Target::Object(index)) => Some(index),
                    Some(Target::Binding(name)) => lookup(&components, name),
                    None => None,
                };
                if let Some(index) = resolved {
                    components.push((declarator.name, index));
                    changed = true;
                }
            }
        }
        Self {
            reads,
            objects,
            components,
        }
    }

    fn component<const TRACK_UNCERTAINTY: bool>(
        &self,
        uncertainty: &mut ReturnResolutionUncertainty,
    ) -> Option<ComponentOptions> {
        let new = |shape, declaration| ComponentOptions {
            shape,
            declaration,
            option_keys: Vec::new(),
            members: Vec::new(),
            escaped: Vec::new(),
        };
        match self.reads.exports.first()? {
            Export::Class(class) => {
                let mut component = new(ComponentShape::Class, class.span);
                for &options in &class.options {
                    self.options::<TRACK_UNCERTAINTY>(
                        options,
                        &mut Vec::new(),
                        &mut component,
                        uncertainty,
                    );
                }
                for &(kind, entry) in &class.members {
                    push(&mut component, kind, entry, class.span);
                }
                Some(component)
            }
            Export::Options(target) => {
                let index = match (*target)? {
                    Target::Object(index) => index,
                    Target::Binding(name) => lookup(&self.components, name)?,
                };
                let object = self.reads.objects.get(index.index::<TRACK_UNCERTAINTY>())?;
                let mut component = new(ComponentShape::Options, object.span);
                for entry in &object.keys {
                    match *entry {
                        Entry::Key(key) => component.option_keys.push(OptionKey {
                            name: key.name,
                            key: key.key,
                        }),
                        Entry::Escaped(span) => component.escaped.push(span),
                    }
                }
                self.options::<TRACK_UNCERTAINTY>(
                    index,
                    &mut Vec::new(),
                    &mut component,
                    uncertainty,
                );
                Some(component)
            }
        }
    }

    /// Reads one options object's groups, then its mixins and `extends`.
    fn options<const TRACK_UNCERTAINTY: bool>(
        &self,
        index: ObjectId,
        seen: &mut Vec<&'a str>,
        component: &mut ComponentOptions,
        uncertainty: &mut ReturnResolutionUncertainty,
    ) {
        let reads: &'r Reads<'a> = self.reads;
        let Some(object) = reads.objects.get(index.index::<TRACK_UNCERTAINTY>()) else {
            return;
        };
        if TRACK_UNCERTAINTY && index.unobserved_keys() {
            uncertainty.include(Group::Setup);
        }
        let groups = [
            (Group::Props, OptionMemberKind::Prop),
            (Group::Computed, OptionMemberKind::Computed),
            (Group::Filters, OptionMemberKind::Filter),
            (Group::Methods, OptionMemberKind::Method),
            (Group::Inject, OptionMemberKind::Inject),
            (Group::Data, OptionMemberKind::Data),
            (Group::AsyncData, OptionMemberKind::AsyncData),
            (Group::Setup, OptionMemberKind::Setup),
        ];
        for (group, kind) in groups {
            for &entry in self
                .group::<TRACK_UNCERTAINTY>(object, group, index, uncertainty)
                .unwrap_or_default()
            {
                push(component, kind, entry, object.span);
            }
        }
        for group in [Group::Mixins, Group::Extends] {
            let Some((_, Value::Targets(targets))) =
                object.options.iter().find(|(of, _)| *of == group)
            else {
                continue;
            };
            for &target in targets {
                let index = match target {
                    Target::Object(index) => Some(index),
                    Target::Binding(name) if !seen.contains(&name) => {
                        seen.push(name);
                        let resolved = lookup(&self.objects, name);
                        if TRACK_UNCERTAINTY && resolved.is_none() {
                            // Vue calls the raw component's setup before merging
                            // Options API mixins/extends. These can hide data,
                            // but cannot supply the active setup state.
                            uncertainty.include(Group::Data);
                        }
                        resolved
                    }
                    Target::Binding(_) => None,
                };
                if let Some(index) = index {
                    self.options::<TRACK_UNCERTAINTY>(index, seen, component, uncertainty);
                }
            }
        }
    }

    /// The keys a group contributes. `props`, `inject`, `data`, `asyncData`
    /// and `setup` read their first property; `computed`, `methods` and
    /// `filters` the first whose value is an object.
    fn group<const TRACK_UNCERTAINTY: bool>(
        &self,
        object: &'r Object<'a>,
        group: Group,
        owner: ObjectId,
        uncertainty: &mut ReturnResolutionUncertainty,
    ) -> Option<&'r [Entry]> {
        let mut values = object
            .options
            .iter()
            .filter(move |(of, _)| *of == group)
            .map(|(_, value)| value);
        match group {
            Group::Props if TRACK_UNCERTAINTY => {
                let value = values.next()?;
                let resolved = self.binding_value(value);
                if resolved.is_none_or(|read| !read.complete) {
                    uncertainty.include(Group::Props);
                }
                resolved.map(|read| read.entries)
            }
            Group::Computed | Group::Methods | Group::Filters => {
                if TRACK_UNCERTAINTY {
                    values.find_map(|value| self.binding_value(value).map(|read| read.entries))
                } else {
                    values.find_map(|value| self.value(value))
                }
            }
            _ => {
                let value = values.next()?;
                if TRACK_UNCERTAINTY
                    && matches!(group, Group::Data | Group::AsyncData | Group::Setup)
                {
                    let resolved = self.binding_value(value);
                    let unproven = owner.selection_unproven(group)
                        || resolved.is_some_and(|read| !read.selected);
                    if unproven || resolved.is_none_or(|read| !read.complete) {
                        uncertainty.include(group);
                    }
                    if unproven {
                        None
                    } else {
                        resolved.map(|read| read.entries)
                    }
                } else if TRACK_UNCERTAINTY {
                    self.binding_value(value).map(|read| read.entries)
                } else {
                    self.value(value)
                }
            }
        }
    }

    fn value(&self, value: &'r Value<'a>) -> Option<&'r [Entry]> {
        match value {
            Value::Keys(entries) => Some(entries.as_slice()),
            Value::Binding(name) => self.keys(Target::Binding(name)),
            Value::Returned(candidates) => candidates
                .iter()
                .find_map(|candidate| self.keys(*candidate)),
            Value::Targets(_) | Value::Unread => None,
        }
    }

    fn keys(&self, target: Target<'a>) -> Option<&'r [Entry]> {
        let index = match target {
            Target::Object(index) => index,
            Target::Binding(name) => lookup(&self.objects, name)?,
        };
        let reads: &'r Reads<'a> = self.reads;
        reads
            .objects
            .get(index.index::<false>())
            .map(|object| object.keys.as_slice())
    }
}

fn lookup(names: &[(&str, ObjectId)], name: &str) -> Option<ObjectId> {
    names
        .iter()
        .find(|(declared, _)| *declared == name)
        .map(|(_, index)| *index)
}

fn push(component: &mut ComponentOptions, kind: OptionMemberKind, entry: Entry, owner: Span) {
    match entry {
        Entry::Key(key) => component.members.push(OptionMember {
            kind,
            name: key.name,
            key: key.key,
            owner,
        }),
        Entry::Escaped(span) => component.escaped.push(span),
    }
}

/// Row counts before a walk subtree; statement facts never straddle one.
#[derive(Debug, Clone, Copy)]
pub struct OptionsCheckpoint {
    observed: usize,
    reads: [usize; 3],
}
