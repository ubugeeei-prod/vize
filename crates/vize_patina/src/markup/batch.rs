//! [`MarkupRules`]: several markup rules driven by one document walk.

use super::{
    MarkupBinding, MarkupConditional, MarkupContext, MarkupDirective, MarkupDocument,
    MarkupElement, MarkupList, MarkupRule, MarkupText, MarkupTraversal,
};
use crate::context::CallbackSite;
use crate::ir::ByteRange;
use vize_l0::SmallVec;

const CALLBACK_INLINE_CAPACITY: usize = 104;

mod storage;
use storage::{CallbackOffset, CallbackSlices, CallbackState};

/// A markup rule at its registry rank.
#[derive(Clone, Copy)]
pub struct RankedMarkupRule<'r> {
    rank: usize,
    name: &'static str,
    traversal: MarkupTraversal,
    rule: &'r dyn MarkupRule,
    requires_original_element_syntax: bool,
    retains_original_jsx_template_phase: bool,
    requires_original_listener_syntax: bool,
}

impl<'r> RankedMarkupRule<'r> {
    /// `rank` is the rule's registry index; it orders rules at one callback site.
    pub fn new(rank: usize, rule: &'r dyn MarkupRule) -> Self {
        let name = rule.name();
        let traversal = rule.traversal();
        let requirements = rule.markup_requirements(traversal);
        let retains_original_jsx_template_phase = matches!(traversal, MarkupTraversal::Document)
            && requirements.original_jsx_template_phase;
        Self {
            rank,
            name,
            traversal,
            rule,
            requires_original_element_syntax: requirements.original_element_syntax,
            retains_original_jsx_template_phase,
            requires_original_listener_syntax: requirements.original_listener_syntax,
        }
    }

    /// The rule's registry rank.
    #[inline]
    pub fn rank(&self) -> usize {
        self.rank
    }

    /// The rule's name.
    #[inline]
    pub fn name(&self) -> &'static str {
        self.name
    }

    pub(crate) fn requires_original_element_syntax(&self) -> bool {
        self.requires_original_element_syntax
    }

    pub(crate) fn retains_original_jsx_template_phase(&self) -> bool {
        self.retains_original_jsx_template_phase
    }

    pub(crate) fn requires_original_listener_syntax(&self) -> bool {
        self.requires_original_listener_syntax
    }

    pub(crate) fn requires_retained_jsx_syntax(&self) -> bool {
        self.requires_original_element_syntax() || self.requires_original_listener_syntax()
    }
}

/// Markup rules driven by one walk, every hook forwarded in rank order.
///
/// Every input (SFC template, JSX/TSX, Pug) dispatches its markup rules
/// through this one walk, so adding a rule adds hook calls, never a walk.
/// Each rule receives exactly the callbacks its own
/// [`MarkupRule::traversal`] keeps.
pub struct MarkupRules<'r> {
    rules: &'r [RankedMarkupRule<'r>],
    inline: Option<[&'r RankedMarkupRule<'r>; CALLBACK_INLINE_CAPACITY]>,
    overflow: Vec<&'r RankedMarkupRule<'r>>,
    elements_end: CallbackOffset,
    attributes_end: CallbackOffset,
    text_end: CallbackOffset,
    interpolations_end: CallbackOffset,
    directives_end: CallbackOffset,
    wide_ends: Option<Box<[usize; 5]>>,
    state: CallbackState,
}

impl<'r> MarkupRules<'r> {
    /// Rules in rank order; hooks forward in slice order.
    pub fn new(rules: &'r [RankedMarkupRule<'r>]) -> Self {
        let mut elements_end = 0;
        let mut attributes_end = 0;
        let mut text_end = 0;
        let mut interpolations_end = 0;
        let mut directives_end = 0;
        let mut total = 0;
        let mut has_bindings = false;
        let mut requires_original_element_syntax = false;
        let mut requires_original_listener_syntax = false;
        for entry in rules {
            let traversal = entry.traversal;
            elements_end += usize::from(traversal.enters_elements() || traversal.enters_bindings());
            attributes_end += usize::from(traversal.keeps_attributes_and_lists());
            text_end += usize::from(traversal.keeps_text_and_exits());
            interpolations_end += usize::from(traversal.enters_interpolations());
            directives_end += usize::from(traversal.enters_directives());
            total += usize::from(traversal.enters_conditionals());
            has_bindings |= traversal.enters_bindings();
            requires_original_element_syntax |= entry.requires_original_element_syntax;
            requires_original_listener_syntax |= entry.requires_original_listener_syntax;
        }
        attributes_end += elements_end;
        text_end += attributes_end;
        interpolations_end += text_end;
        directives_end += interpolations_end;
        total += directives_end;
        let ends = [
            elements_end,
            attributes_end,
            text_end,
            interpolations_end,
            directives_end,
        ];
        // Only the tail spills. Wide boundaries never change callback storage
        // or turn an already constructed category into a source-rule scan.
        let wide_ends = storage::wide_ends(ends);
        let [
            compact_elements,
            compact_attributes,
            compact_text,
            compact_interpolations,
            compact_directives,
        ] = ends.map(|end| end as CallbackOffset);
        let first = rules.first().filter(|_| total != 0);
        let mut batch = Self {
            rules,
            inline: first.map(|entry| [entry; CALLBACK_INLINE_CAPACITY]),
            overflow: first
                .map(|entry| vec![entry; total.saturating_sub(CALLBACK_INLINE_CAPACITY)])
                .unwrap_or_default(),
            elements_end: compact_elements,
            attributes_end: compact_attributes,
            text_end: compact_text,
            interpolations_end: compact_interpolations,
            directives_end: compact_directives,
            wide_ends,
            state: CallbackState::new(
                total.min(CALLBACK_INLINE_CAPACITY),
                has_bindings,
                requires_original_element_syntax,
                requires_original_listener_syntax,
            ),
        };
        // Fill all disjoint category ranges in one source-order pass. Each
        // cursor preserves slice order, including duplicate rules and ranks.
        let mut elements = 0;
        let mut attributes = elements_end;
        let mut text = attributes_end;
        let mut interpolations = text_end;
        let mut directives = interpolations_end;
        let mut conditionals = directives_end;
        for entry in rules {
            let traversal = entry.traversal;
            if traversal.enters_elements() || traversal.enters_bindings() {
                batch.set_callback(elements, entry);
                elements += 1;
            }
            if traversal.keeps_attributes_and_lists() {
                batch.set_callback(attributes, entry);
                attributes += 1;
            }
            if traversal.keeps_text_and_exits() {
                batch.set_callback(text, entry);
                text += 1;
            }
            if traversal.enters_interpolations() {
                batch.set_callback(interpolations, entry);
                interpolations += 1;
            }
            if traversal.enters_directives() {
                batch.set_callback(directives, entry);
                directives += 1;
            }
            if traversal.enters_conditionals() {
                batch.set_callback(conditionals, entry);
                conditionals += 1;
            }
        }
        #[cfg(test)]
        tests::record_construction(&batch);
        batch
    }

    #[inline]
    fn set_callback(&mut self, position: usize, entry: &'r RankedMarkupRule<'r>) {
        let slot = if position < CALLBACK_INLINE_CAPACITY {
            self.inline
                .as_mut()
                .and_then(|inline| inline.get_mut(position))
        } else {
            self.overflow.get_mut(position - CALLBACK_INLINE_CAPACITY)
        };
        if let Some(slot) = slot {
            *slot = entry;
        }
    }

    #[inline]
    fn boundary(&self, index: usize, compact: CallbackOffset) -> usize {
        self.wide_ends
            .as_ref()
            .and_then(|ends| ends.get(index))
            .copied()
            .unwrap_or(compact as usize)
    }

    #[inline]
    fn total(&self) -> usize {
        self.state.prefix_len() + self.overflow.len()
    }

    fn callbacks(&self, start: usize, end: usize) -> CallbackSlices<'_, 'r> {
        let inline = self
            .inline
            .as_ref()
            .and_then(|inline| {
                inline.get(start.min(CALLBACK_INLINE_CAPACITY)..end.min(CALLBACK_INLINE_CAPACITY))
            })
            .unwrap_or_default();
        let overflow = self
            .overflow
            .get(
                start.saturating_sub(CALLBACK_INLINE_CAPACITY)
                    ..end.saturating_sub(CALLBACK_INLINE_CAPACITY),
            )
            .unwrap_or_default();
        [inline, overflow]
    }

    fn elements_and_bindings(&self) -> CallbackSlices<'_, 'r> {
        self.callbacks(0, self.boundary(0, self.elements_end))
    }

    fn attributes_and_lists(&self) -> CallbackSlices<'_, 'r> {
        self.callbacks(
            self.boundary(0, self.elements_end),
            self.boundary(1, self.attributes_end),
        )
    }

    fn text_and_exits(&self) -> CallbackSlices<'_, 'r> {
        self.callbacks(
            self.boundary(1, self.attributes_end),
            self.boundary(2, self.text_end),
        )
    }

    fn interpolations(&self) -> CallbackSlices<'_, 'r> {
        self.callbacks(
            self.boundary(2, self.text_end),
            self.boundary(3, self.interpolations_end),
        )
    }

    fn directives(&self) -> CallbackSlices<'_, 'r> {
        self.callbacks(
            self.boundary(3, self.interpolations_end),
            self.boundary(4, self.directives_end),
        )
    }

    fn conditionals(&self) -> CallbackSlices<'_, 'r> {
        self.callbacks(self.boundary(4, self.directives_end), self.total())
    }

    /// Whether no rule is selected.
    #[inline]
    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }

    /// Point the context at `entry` for every rule `keeps` admits.
    #[inline]
    fn each<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        entries: CallbackSlices<'_, 'r>,
        mut hook: impl FnMut(&RankedMarkupRule<'r>, &mut MarkupContext<'_, 'a>),
    ) {
        for segment in entries {
            for entry in segment {
                ctx.lint().set_callback_rule(entry.rank);
                ctx.lint().current_rule = entry.name;
                hook(entry, ctx);
            }
        }
    }
}

impl MarkupRule for MarkupRules<'_> {
    fn name(&self) -> &'static str {
        ""
    }

    fn requires_original_element_syntax(&self) -> bool {
        self.state.requires_original_element_syntax()
    }

    fn needs_original_element_syntax(
        &self,
        ctx: &crate::context::LintContext<'_>,
        _requirements: &super::MarkupRuleRequirements,
    ) -> bool {
        self.state.requires_original_element_syntax()
            && self
                .rules
                .iter()
                .any(|rule| rule.requires_original_element_syntax && ctx.is_rule_enabled(rule.name))
    }

    fn requires_original_listener_syntax(&self) -> bool {
        self.state.requires_original_listener_syntax()
    }

    fn needs_original_listener_syntax(
        &self,
        ctx: &crate::context::LintContext<'_>,
        _requirements: &super::MarkupRuleRequirements,
    ) -> bool {
        self.state.requires_original_listener_syntax()
            && self.rules.iter().any(|rule| {
                rule.requires_original_listener_syntax && ctx.is_rule_enabled(rule.name)
            })
    }

    fn traversal(&self) -> MarkupTraversal {
        if self.total() == 0 {
            MarkupTraversal::Document
        } else if self.boundary(4, self.directives_end) == self.total() {
            MarkupTraversal::Batch
        } else {
            MarkupTraversal::BatchWithConditionals
        }
    }

    fn shares_element_reads(&self) -> bool {
        true
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        ctx.lint().replay_callback_site(CallbackSite::Template);
        for entry in self.rules {
            ctx.lint().set_callback_rule(entry.rank);
            ctx.lint().current_rule = entry.name;
            entry.rule.enter_document(ctx, document);
        }
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        ctx.lint()
            .replay_callback_site(CallbackSite::Element(element.range().start));
        // One binding walk per element, not per rule. Each rule still reports
        // its attributes beside its element, before the next rule runs.
        let mut bindings: SmallVec<[MarkupBinding<'a>; 8]> = SmallVec::new();
        if self.state.has_bindings() {
            element.walk_bindings(&mut |binding| bindings.push(binding));
        }
        for segment in self.elements_and_bindings() {
            for entry in segment {
                match entry.traversal {
                    MarkupTraversal::Full => {
                        ctx.lint().set_callback_rule(entry.rank);
                        ctx.lint().current_rule = entry.name;
                        entry.rule.enter_element(ctx, element);
                        for binding in &bindings {
                            ctx.lint().set_callback_rule(entry.rank);
                            ctx.lint().current_rule = entry.name;
                            entry.rule.enter_binding(ctx, element, binding);
                        }
                    }
                    MarkupTraversal::Elements
                    | MarkupTraversal::ElementsAndText
                    | MarkupTraversal::ElementsAndInterpolations
                    | MarkupTraversal::ElementsAndDirectives => {
                        ctx.lint().set_callback_rule(entry.rank);
                        ctx.lint().current_rule = entry.name;
                        entry.rule.enter_element(ctx, element);
                    }
                    MarkupTraversal::Bindings => {
                        for binding in &bindings {
                            ctx.lint().set_callback_rule(entry.rank);
                            ctx.lint().current_rule = entry.name;
                            entry.rule.enter_binding(ctx, element, binding);
                        }
                    }
                    MarkupTraversal::Directives
                    | MarkupTraversal::AttributesAndLists
                    | MarkupTraversal::Batch
                    | MarkupTraversal::BatchWithConditionals
                    | MarkupTraversal::Document => debug_assert!(
                        false,
                        "element dispatch plan contains a traversal without element or binding hooks"
                    ),
                }
            }
        }
    }

    fn enter_attributes<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        ctx.lint()
            .replay_callback_site(CallbackSite::Attributes(element.range().start));
        self.each(ctx, self.attributes_and_lists(), |entry, ctx| {
            entry.rule.enter_attributes(ctx, element);
        });
    }

    fn exit_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        ctx.lint()
            .replay_callback_site(CallbackSite::ExitElement(element.range().start));
        self.each(ctx, self.text_and_exits(), |entry, ctx| {
            entry.rule.exit_element(ctx, element);
        });
    }

    fn enter_directive<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        element: &MarkupElement<'a>,
        directive: &MarkupDirective<'a>,
    ) {
        ctx.lint().replay_callback_site(CallbackSite::Directive(
            element.range().start,
            directive.range().start,
        ));
        self.each(ctx, self.directives(), |entry, ctx| {
            entry.rule.enter_directive(ctx, element, directive);
        });
    }

    fn enter_conditional<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        conditional: &MarkupConditional<'a>,
    ) {
        ctx.lint()
            .replay_callback_site(CallbackSite::Conditional(conditional.range().start));
        self.each(ctx, self.conditionals(), |entry, ctx| {
            entry.rule.enter_conditional(ctx, conditional);
        });
    }

    fn enter_list<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, list: &MarkupList<'a>) {
        ctx.lint()
            .replay_callback_site(CallbackSite::List(list.range().start));
        self.each(ctx, self.attributes_and_lists(), |entry, ctx| {
            entry.rule.enter_list(ctx, list);
        });
    }

    fn enter_text<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, text: &MarkupText<'a>) {
        ctx.lint()
            .replay_callback_site(CallbackSite::Text(text.range().start));
        self.each(ctx, self.text_and_exits(), |entry, ctx| {
            entry.rule.enter_text(ctx, text);
        });
    }

    fn enter_interpolation(&self, ctx: &mut MarkupContext<'_, '_>, range: ByteRange) {
        ctx.lint()
            .replay_callback_site(CallbackSite::Interpolation(range.start));
        self.each(ctx, self.interpolations(), |entry, ctx| {
            entry.rule.enter_interpolation(ctx, range);
        });
    }
}

#[cfg(test)]
mod tests;
