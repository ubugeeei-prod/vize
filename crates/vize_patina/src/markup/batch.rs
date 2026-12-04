//! [`MarkupRules`]: several markup rules driven by one document walk.

use super::{
    MarkupBinding, MarkupConditional, MarkupContext, MarkupDirective, MarkupDocument,
    MarkupElement, MarkupList, MarkupRule, MarkupText, MarkupTraversal,
};
use crate::context::CallbackSite;
use crate::ir::ByteRange;
use vize_l0::SmallVec;

const CALLBACK_INLINE_CAPACITY: usize = 104;

#[derive(Clone, Copy)]
enum CallbackBucket {
    Elements,
    Attributes,
    Text,
    Interpolations,
    Directives,
    Conditionals,
}

impl CallbackBucket {
    fn keeps(self, traversal: MarkupTraversal) -> bool {
        match self {
            Self::Elements => traversal.enters_elements() || traversal.enters_bindings(),
            Self::Attributes => traversal.keeps_attributes_and_lists(),
            Self::Text => traversal.keeps_text_and_exits(),
            Self::Interpolations => traversal.enters_interpolations(),
            Self::Directives => traversal.enters_directives(),
            Self::Conditionals => traversal.enters_conditionals(),
        }
    }
}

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
    elements_end: u32,
    attributes_end: u32,
    text_end: u32,
    interpolations_end: u32,
    directives_end: u32,
    total: u32,
    scan_callbacks: bool,
    has_bindings: bool,
    requires_original_element_syntax: bool,
    requires_original_listener_syntax: bool,
}

impl<'r> MarkupRules<'r> {
    /// Rules in rank order; hooks forward in slice order.
    pub fn new(rules: &'r [RankedMarkupRule<'r>]) -> Self {
        let mut memberships = 0;
        let mut has_bindings = false;
        let mut requires_original_element_syntax = false;
        let mut requires_original_listener_syntax = false;
        for entry in rules {
            let traversal = entry.traversal;
            memberships += usize::from(traversal.enters_elements() || traversal.enters_bindings())
                + usize::from(traversal.keeps_attributes_and_lists())
                + usize::from(traversal.keeps_text_and_exits())
                + usize::from(traversal.enters_interpolations())
                + usize::from(traversal.enters_directives())
                + usize::from(traversal.enters_conditionals());
            has_bindings |= traversal.enters_bindings();
            requires_original_element_syntax |= entry.requires_original_element_syntax;
            requires_original_listener_syntax |= entry.requires_original_listener_syntax;
        }
        // Keep all 104 inline slots alive; only the tail spills to the heap.
        let scan_callbacks = u32::try_from(memberships).is_err();
        let mut batch = Self {
            rules,
            inline: (!scan_callbacks && memberships != 0)
                .then(|| rules.first().map(|entry| [entry; CALLBACK_INLINE_CAPACITY]))
                .flatten(),
            overflow: if scan_callbacks {
                Vec::new()
            } else {
                Vec::with_capacity(memberships.saturating_sub(CALLBACK_INLINE_CAPACITY))
            },
            elements_end: 0,
            attributes_end: 0,
            text_end: 0,
            interpolations_end: 0,
            directives_end: 0,
            total: 0,
            scan_callbacks,
            has_bindings,
            requires_original_element_syntax,
            requires_original_listener_syntax,
        };
        if !scan_callbacks {
            for entry in rules
                .iter()
                .filter(|entry| CallbackBucket::Elements.keeps(entry.traversal))
            {
                batch.push_callback(entry);
            }
            batch.elements_end = batch.total;
            for entry in rules
                .iter()
                .filter(|entry| CallbackBucket::Attributes.keeps(entry.traversal))
            {
                batch.push_callback(entry);
            }
            batch.attributes_end = batch.total;
            for entry in rules
                .iter()
                .filter(|entry| CallbackBucket::Text.keeps(entry.traversal))
            {
                batch.push_callback(entry);
            }
            batch.text_end = batch.total;
            for entry in rules
                .iter()
                .filter(|entry| CallbackBucket::Interpolations.keeps(entry.traversal))
            {
                batch.push_callback(entry);
            }
            batch.interpolations_end = batch.total;
            for entry in rules
                .iter()
                .filter(|entry| CallbackBucket::Directives.keeps(entry.traversal))
            {
                batch.push_callback(entry);
            }
            batch.directives_end = batch.total;
            for entry in rules
                .iter()
                .filter(|entry| CallbackBucket::Conditionals.keeps(entry.traversal))
            {
                batch.push_callback(entry);
            }
        }
        #[cfg(test)]
        tests::record_construction(&batch);
        batch
    }

    fn push_callback(&mut self, entry: &'r RankedMarkupRule<'r>) {
        if let Some(slot) = self
            .inline
            .as_mut()
            .and_then(|inline| inline.get_mut(self.total as usize))
        {
            *slot = entry;
        } else {
            self.overflow.push(entry);
        }
        self.total += 1;
    }

    fn callbacks(
        &self,
        bucket: CallbackBucket,
        start: u32,
        end: u32,
    ) -> impl Iterator<Item = &'r RankedMarkupRule<'r>> + '_ {
        let start = start as usize;
        let end = end as usize;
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
        inline
            .iter()
            .copied()
            .chain(overflow.iter().copied())
            .chain(
                self.scan_callbacks
                    .then_some(self.rules)
                    .into_iter()
                    .flatten()
                    .filter(move |entry| bucket.keeps(entry.traversal)),
            )
    }

    fn elements_and_bindings(&self) -> impl Iterator<Item = &'r RankedMarkupRule<'r>> + '_ {
        self.callbacks(CallbackBucket::Elements, 0, self.elements_end)
    }

    fn attributes_and_lists(&self) -> impl Iterator<Item = &'r RankedMarkupRule<'r>> + '_ {
        self.callbacks(
            CallbackBucket::Attributes,
            self.elements_end,
            self.attributes_end,
        )
    }

    fn text_and_exits(&self) -> impl Iterator<Item = &'r RankedMarkupRule<'r>> + '_ {
        self.callbacks(CallbackBucket::Text, self.attributes_end, self.text_end)
    }

    fn interpolations(&self) -> impl Iterator<Item = &'r RankedMarkupRule<'r>> + '_ {
        self.callbacks(
            CallbackBucket::Interpolations,
            self.text_end,
            self.interpolations_end,
        )
    }

    fn directives(&self) -> impl Iterator<Item = &'r RankedMarkupRule<'r>> + '_ {
        self.callbacks(
            CallbackBucket::Directives,
            self.interpolations_end,
            self.directives_end,
        )
    }

    fn conditionals(&self) -> impl Iterator<Item = &'r RankedMarkupRule<'r>> + '_ {
        self.callbacks(
            CallbackBucket::Conditionals,
            self.directives_end,
            self.total,
        )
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
        entries: impl IntoIterator<Item = &'r RankedMarkupRule<'r>>,
        mut hook: impl FnMut(&RankedMarkupRule<'r>, &mut MarkupContext<'_, 'a>),
    ) {
        for entry in entries {
            ctx.lint().set_callback_rule(entry.rank);
            ctx.lint().current_rule = entry.name;
            hook(entry, ctx);
        }
    }
}

impl MarkupRule for MarkupRules<'_> {
    fn name(&self) -> &'static str {
        ""
    }

    fn requires_original_element_syntax(&self) -> bool {
        self.requires_original_element_syntax
    }

    fn needs_original_element_syntax(
        &self,
        ctx: &crate::context::LintContext<'_>,
        _requirements: &super::MarkupRuleRequirements,
    ) -> bool {
        self.requires_original_element_syntax
            && self
                .rules
                .iter()
                .any(|rule| rule.requires_original_element_syntax && ctx.is_rule_enabled(rule.name))
    }

    fn requires_original_listener_syntax(&self) -> bool {
        self.requires_original_listener_syntax
    }

    fn needs_original_listener_syntax(
        &self,
        ctx: &crate::context::LintContext<'_>,
        _requirements: &super::MarkupRuleRequirements,
    ) -> bool {
        self.requires_original_listener_syntax
            && self.rules.iter().any(|rule| {
                rule.requires_original_listener_syntax && ctx.is_rule_enabled(rule.name)
            })
    }

    fn traversal(&self) -> MarkupTraversal {
        if self.elements_and_bindings().next().is_none()
            && self.attributes_and_lists().next().is_none()
            && self.text_and_exits().next().is_none()
            && self.interpolations().next().is_none()
            && self.directives().next().is_none()
            && self.conditionals().next().is_none()
        {
            MarkupTraversal::Document
        } else if self.conditionals().next().is_none() {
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
        if self.has_bindings {
            element.walk_bindings(&mut |binding| bindings.push(binding));
        }
        for entry in self.elements_and_bindings() {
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
