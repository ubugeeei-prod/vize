//! The class lists of one template element, each with its authored position.
//!
//! A class list is the text of one string the browser reads as classes:
//! a static `class` value, a string, template quasi or object key of a
//! `:class` binding, or a string argument of a class helper call such as
//! `cn()`, `clsx()` or `cva()` anywhere in a `v-bind` expression. Only text
//! whose authored spelling equals its value is collected, so every class
//! keeps its exact source range and a fix never rewrites an escape.

use crate::ir::ByteRange;
use crate::markup::{MarkupBinding, MarkupBindingKind, MarkupElement};
use oxc_ast::ast::{
    CallExpression, Expression, LogicalOperator, ObjectExpression, ObjectPropertyKind, Program,
    PropertyKey, TemplateLiteral,
};
use oxc_ast_visit::{Visit, walk};
use oxc_span::Span;
use oxc_syntax::operator::BinaryOperator;
use vize_l0::String;

/// Helper functions whose arguments are class lists unless configured.
const DEFAULT_CALLEES: &[&str] = &[
    "cc", "clb", "clsx", "cn", "cnb", "ctl", "cva", "cx", "dcnb", "objstr", "tv", "twJoin",
    "twMerge",
];

/// The helper functions whose arguments are class lists.
#[derive(Debug, Clone, Default)]
pub(super) struct Callees(Option<Vec<String>>);

impl Callees {
    /// `None` keeps the built-in list.
    pub(super) fn new(configured: Option<Vec<String>>) -> Self {
        Self(configured)
    }

    fn contains(&self, name: &str) -> bool {
        match &self.0 {
            Some(names) => names.iter().any(|configured| configured == name),
            None => DEFAULT_CALLEES.contains(&name),
        }
    }
}

/// What sits beyond one end of a class list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Edge {
    /// The end of the value: whitespace there separates nothing.
    Open,
    /// An interpolation or a `+` operand: one space there separates classes,
    /// and no space glues the edge class to the neighbouring value.
    Joined,
}

/// One class list and its authored position.
#[derive(Debug, Clone, Copy)]
pub(super) struct ClassList<'a> {
    pub(super) text: &'a str,
    pub(super) start: u32,
    pub(super) leading: Edge,
    pub(super) trailing: Edge,
    /// A static `class="..."` value, the only list that may wrap lines.
    pub(super) attribute: bool,
}

impl<'a> ClassList<'a> {
    /// The source range of `start..end` within this list.
    pub(super) fn range(&self, start: usize, end: usize) -> ByteRange {
        ByteRange::new(self.start + start as u32, self.start + end as u32)
    }

    /// Every class with its offset in the list. A class that touches a
    /// [`Edge::Joined`] end is only part of a class and is skipped.
    pub(super) fn complete_classes(&self) -> impl Iterator<Item = (usize, &'a str)> + '_ {
        let text = self.text;
        runs(text).filter_map(move |(start, end, whitespace)| {
            let partial = (start == 0 && self.leading == Edge::Joined)
                || (end == text.len() && self.trailing == Edge::Joined);
            if whitespace || partial {
                return None;
            }
            Some((start, text.get(start..end)?))
        })
    }
}

/// Split `text` into maximal runs of ASCII whitespace and of other bytes, as
/// `(start, end, is_whitespace)`.
pub(super) fn runs(text: &str) -> impl Iterator<Item = (usize, usize, bool)> + '_ {
    let mut bytes = text.bytes().enumerate().peekable();
    std::iter::from_fn(move || {
        let (start, first) = bytes.next()?;
        let whitespace = first.is_ascii_whitespace();
        let mut end = start + 1;
        while let Some((index, _)) =
            bytes.next_if(|(_, byte)| byte.is_ascii_whitespace() == whitespace)
        {
            end = index + 1;
        }
        Some((start, end, whitespace))
    })
}

/// Collect every class list written on `element`.
///
/// `read_spreads` also collects the keys of object spreads. Only a rule that
/// never rewrites a list may ask for them: a spread key is merged with keys
/// the list cannot see, so a rewritten key can collide with a sibling, and a
/// helper's spread value may be a condition whose truthiness a fix changes.
pub(super) fn collect<'a>(
    source: &'a str,
    element: &MarkupElement<'a>,
    callees: &Callees,
    read_spreads: bool,
    lists: &mut Vec<ClassList<'a>>,
) {
    element.walk_bindings(&mut |binding| match binding.kind() {
        MarkupBindingKind::Attribute if binding.is_unqualified_arg_exact("class") => {
            if let Some(list) = static_class(source, &binding) {
                lists.push(list);
            }
        }
        MarkupBindingKind::Bind => {
            let Some(expression) = binding.retained_expression() else {
                return;
            };
            let mut collector = Collector {
                source,
                authored_range: &|span| expression.authored_range(span),
                callees,
                read_spreads,
                lists: &mut *lists,
            };
            if binding.is_unqualified_arg_exact("class") {
                collector.value(expression.ast, Mode::Binding, Edge::Open);
            } else {
                collector.visit_expression(expression.ast);
            }
        }
        _ => {}
    });
}

/// Reuse the module's shared parse, collecting only configured helper calls.
/// Standalone spans already address the authored source, so escapes and
/// interpolated partial classes keep the same refusal rules as templates.
pub(super) fn collect_program<'s>(
    source: &'s str,
    program: &Program<'_>,
    callees: &Callees,
) -> Vec<ClassList<'s>> {
    let mut lists = Vec::new();
    Collector {
        source,
        authored_range: &|span| {
            source.get(span.start as usize..span.end as usize)?;
            Some(ByteRange::new(span.start, span.end))
        },
        callees,
        read_spreads: false,
        lists: &mut lists,
    }
    .visit_program(program);
    lists
}

/// The value of `class="..."` when its authored text is its value.
fn static_class<'a>(source: &'a str, binding: &MarkupBinding<'a>) -> Option<ClassList<'a>> {
    let value = binding.static_value()?;
    let range = binding.range();
    let attribute = source.get(range.start as usize..range.end as usize)?;
    let equals = attribute.find('=')?;
    let after = attribute.get(equals + 1..)?;
    let skipped = after.len() - after.trim_start().len();
    let quoted = after.get(skipped..)?;
    let (offset, text) = match quoted.as_bytes().first()? {
        quote @ (b'"' | b'\'') => {
            let inner = quoted.get(1..)?;
            (1, inner.get(..inner.find(char::from(*quote))?)?)
        }
        _ => (0, quoted.split(|c: char| c.is_ascii_whitespace()).next()?),
    };
    if text != value {
        return None;
    }
    let start = range.start as usize + equals + 1 + skipped + offset;
    Some(ClassList {
        text,
        start: u32::try_from(start).ok()?,
        leading: Edge::Open,
        trailing: Edge::Open,
        attribute: true,
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    /// A `:class` value: object keys are classes.
    Binding,
    /// A helper argument: object keys are classes only when their value is a
    /// condition; otherwise the value holds classes (`cva` and `tv` variants).
    Helper,
}

struct Collector<'s, 'e, 'l> {
    source: &'s str,
    /// Maps a span of the retained expression to its authored range.
    authored_range: &'e dyn Fn(Span) -> Option<ByteRange>,
    callees: &'e Callees,
    /// Whether object spread keys are collected (see [`collect`]).
    read_spreads: bool,
    lists: &'l mut Vec<ClassList<'s>>,
}

impl<'s> Collector<'s, '_, '_> {
    fn value(&mut self, expression: &Expression<'_>, mode: Mode, edge: Edge) {
        match expression.get_inner_expression() {
            Expression::StringLiteral(literal) => {
                self.quoted(literal.span, literal.value.as_str(), edge);
            }
            Expression::TemplateLiteral(template) => self.template(template, mode, edge),
            Expression::ArrayExpression(array) => {
                for element in &array.elements {
                    if let Some(element) = element.as_expression() {
                        self.value(element, mode, Edge::Open);
                    }
                }
            }
            Expression::ObjectExpression(object) => self.object(object, mode),
            Expression::ConditionalExpression(conditional) => {
                self.visit_expression(&conditional.test);
                self.value(&conditional.consequent, mode, edge);
                self.value(&conditional.alternate, mode, edge);
            }
            Expression::LogicalExpression(logical) => {
                if logical.operator == LogicalOperator::And {
                    self.visit_expression(&logical.left);
                } else {
                    self.value(&logical.left, mode, edge);
                }
                self.value(&logical.right, mode, edge);
            }
            Expression::BinaryExpression(binary) if binary.operator == BinaryOperator::Addition => {
                self.value(&binary.left, mode, Edge::Joined);
                self.value(&binary.right, mode, Edge::Joined);
            }
            other => self.visit_expression(other),
        }
    }

    fn template(&mut self, template: &TemplateLiteral<'_>, mode: Mode, edge: Edge) {
        let last = template.quasis.len().saturating_sub(1);
        for (index, quasi) in template.quasis.iter().enumerate() {
            let raw = quasi.value.raw.as_str();
            if quasi
                .value
                .cooked
                .as_ref()
                .is_some_and(|cooked| cooked == raw)
            {
                let leading = if index == 0 { edge } else { Edge::Joined };
                let trailing = if index == last { edge } else { Edge::Joined };
                self.authored(quasi.span, 0, raw, leading, trailing);
            }
        }
        for expression in &template.expressions {
            self.value(expression, mode, Edge::Joined);
        }
    }

    fn object(&mut self, object: &ObjectExpression<'_>, mode: Mode) {
        for entry in &object.properties {
            let ObjectPropertyKind::ObjectProperty(property) = entry else {
                if let ObjectPropertyKind::SpreadProperty(spread) = entry
                    && self.read_spreads
                {
                    self.object_spread(&spread.argument, mode);
                }
                continue;
            };
            let key = property.key.static_name();
            if mode == Mode::Helper && holds_classes(&property.value) {
                match key.as_deref() {
                    Some("defaultVariants") => {}
                    Some("compoundVariants" | "compoundSlots") => {
                        self.compound_entries(&property.value);
                    }
                    _ => self.value(&property.value, mode, Edge::Open),
                }
                continue;
            }
            match &property.key {
                PropertyKey::StaticIdentifier(identifier) if !property.computed => {
                    self.authored(
                        identifier.span,
                        0,
                        identifier.name.as_str(),
                        Edge::Open,
                        Edge::Open,
                    );
                }
                PropertyKey::StringLiteral(literal) => {
                    self.quoted(literal.span, literal.value.as_str(), Edge::Open);
                }
                key => {
                    if let Some(Expression::StringLiteral(literal)) =
                        key.as_expression().map(Expression::without_parentheses)
                    {
                        self.quoted(literal.span, literal.value.as_str(), Edge::Open);
                    }
                }
            }
            self.visit_expression(&property.value);
        }
    }

    /// Object spreads contribute object keys, not the values of strings or
    /// arrays (which would become numeric property names). Keep helper calls
    /// discoverable without treating those unrelated values as class keys.
    fn object_spread(&mut self, expression: &Expression<'_>, mode: Mode) {
        match expression.get_inner_expression() {
            Expression::ObjectExpression(object) => self.object(object, mode),
            Expression::ConditionalExpression(conditional) => {
                self.visit_expression(&conditional.test);
                self.object_spread(&conditional.consequent, mode);
                self.object_spread(&conditional.alternate, mode);
            }
            Expression::LogicalExpression(logical) => {
                if logical.operator == LogicalOperator::And {
                    self.visit_expression(&logical.left);
                } else {
                    self.object_spread(&logical.left, mode);
                }
                self.object_spread(&logical.right, mode);
            }
            other => self.visit_expression(other),
        }
    }

    /// `compoundVariants: [{ size: "sm", class: "..." }]`: only `class` and
    /// `className` hold classes; the other keys select variants.
    fn compound_entries(&mut self, value: &Expression<'_>) {
        let Expression::ArrayExpression(array) = value.get_inner_expression() else {
            return;
        };
        for element in &array.elements {
            let Some(Expression::ObjectExpression(entry)) = element
                .as_expression()
                .map(Expression::get_inner_expression)
            else {
                continue;
            };
            for property in &entry.properties {
                if let ObjectPropertyKind::ObjectProperty(property) = property
                    && matches!(
                        property.key.static_name().as_deref(),
                        Some("class" | "className")
                    )
                {
                    self.value(&property.value, Mode::Helper, Edge::Open);
                }
            }
        }
    }

    /// A string literal whose authored text, quotes aside, is its value.
    fn quoted(&mut self, span: Span, value: &str, edge: Edge) {
        self.authored(span, 1, value, edge, edge);
    }

    /// Push the authored text of `span` (minus `trim` bytes at each end) when
    /// it equals `value`.
    fn authored(&mut self, span: Span, trim: u32, value: &str, leading: Edge, trailing: Edge) {
        if value.is_empty() {
            return;
        }
        let Some(range) = (self.authored_range)(span) else {
            return;
        };
        let (start, end) = (range.start + trim, range.end.saturating_sub(trim));
        let Some(text) = self.source.get(start as usize..end as usize) else {
            return;
        };
        if text == value {
            self.lists.push(ClassList {
                text,
                start,
                leading,
                trailing,
                attribute: false,
            });
        }
    }

    fn is_callee(&self, call: &CallExpression<'_>) -> bool {
        let name = match call.callee.get_inner_expression() {
            Expression::Identifier(identifier) => identifier.name.as_str(),
            Expression::StaticMemberExpression(member) => member.property.name.as_str(),
            _ => return false,
        };
        self.callees.contains(name)
    }
}

/// Whether a helper argument's property value holds classes rather than
/// deciding whether its key applies.
fn holds_classes(value: &Expression<'_>) -> bool {
    match value.get_inner_expression() {
        Expression::StringLiteral(_)
        | Expression::TemplateLiteral(_)
        | Expression::ArrayExpression(_)
        | Expression::ObjectExpression(_) => true,
        Expression::ConditionalExpression(conditional) => {
            holds_classes(&conditional.consequent) || holds_classes(&conditional.alternate)
        }
        Expression::BinaryExpression(binary) => binary.operator == BinaryOperator::Addition,
        _ => false,
    }
}

impl<'a> Visit<'a> for Collector<'_, '_, '_> {
    skip_type_syntax!('a);

    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if !self.is_callee(call) {
            walk::walk_call_expression(self, call);
            return;
        }
        for argument in &call.arguments {
            match argument.as_expression() {
                Some(argument) => self.value(argument, Mode::Helper, Edge::Open),
                None => walk::walk_argument(self, argument),
            }
        }
    }
}
