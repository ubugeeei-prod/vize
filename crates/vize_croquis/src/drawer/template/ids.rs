//! Element ID collection and identifier/scope tracking.
//!
//! Handles:
//! - Element ID and ID-reference attribute detection (static and dynamic)
//! - v-for loop scope detection
//! - Expression undefined-reference checking

use crate::croquis::{ElementIdInfo, ElementIdKind, UndefinedRef};
use vize_carton::{CompactString, profile};
use vize_relief::{ElementNode, ExpressionNode, JsExpression, PropNode};

use super::super::Drawer;
use super::super::helpers::{
    extract_identifier_refs_retained, extract_identifiers_checked, extract_identifiers_retained,
    is_keyword,
};

/// Attributes that take ID references (not the ID itself).
const ID_REFERENCE_ATTRIBUTES: &[&str] = &[
    "for",              // <label for="...">
    "aria-labelledby",  // ARIA reference
    "aria-describedby", // ARIA reference
    "aria-controls",    // ARIA reference
    "aria-owns",        // ARIA reference
    "aria-activedescendant",
    "aria-flowto",
    "aria-details",
    "aria-errormessage",
    "headers", // <td headers="...">
    "list",    // <input list="...">
    "form",    // <button form="...">
    "popovertarget",
    "anchor",
];

/// Get the `ElementIdKind` for an attribute name.
#[inline]
fn get_id_kind(attr_name: &str, is_component: bool) -> Option<ElementIdKind> {
    let kind = if attr_name == "id" {
        Some(ElementIdKind::Id)
    } else if attr_name == "for" {
        Some(ElementIdKind::For)
    } else if attr_name.starts_with("aria-") && ID_REFERENCE_ATTRIBUTES.contains(&attr_name) {
        Some(ElementIdKind::AriaReference)
    } else if ID_REFERENCE_ATTRIBUTES.contains(&attr_name) {
        Some(ElementIdKind::OtherReference)
    } else {
        None
    }?;

    // Component props such as Quasar's `anchor` are not necessarily HTML ID
    // references, so only ARIA references stay checked. A component's `for`
    // may become its control's `id` (Quasar's `QInput`): a possible definition.
    match kind {
        ElementIdKind::OtherReference if is_component => None,
        ElementIdKind::For if is_component => Some(ElementIdKind::ComponentFor),
        _ => Some(kind),
    }
}

impl Drawer {
    /// Collect element IDs from an element node.
    ///
    /// Collects both:
    /// - Static IDs: `id="foo"`, `for="bar"`, etc.
    /// - Dynamic IDs: `:id="expr"`, `:for="expr"`, etc.
    pub(in crate::drawer) fn collect_element_ids(
        &mut self,
        el: &ElementNode<'_>,
        is_component: bool,
    ) {
        let scope_id = self.croquis.scopes.current_id();
        let in_loop = self.is_in_vfor_scope();

        for prop in &el.props {
            self.read_setup_ref_prop(prop);
            match prop {
                PropNode::Attribute(attr) => {
                    let attr_name = attr.name;
                    if let Some(kind) = get_id_kind(attr_name, is_component)
                        && let Some(value) = &attr.value
                    {
                        self.croquis.element_ids.push(ElementIdInfo {
                            value: value.content.into(),
                            start: attr.loc.span.start,
                            end: attr.loc.span.end,
                            is_static: true,
                            in_loop,
                            scope_id,
                            kind,
                        });
                    }
                }
                PropNode::Directive(dir) => {
                    if dir.name == "bind"
                        && let Some(ref arg) = dir.arg
                    {
                        let compound_arg;
                        let arg_name = match arg {
                            ExpressionNode::Simple(s) => s.content,
                            ExpressionNode::Compound(c) => {
                                compound_arg =
                                    CompactString::new(c.loc.span.slice(&self.template_source));
                                compound_arg.as_str()
                            }
                        };

                        if let Some(kind) = get_id_kind(arg_name, is_component)
                            && let Some(ref exp) = dir.exp
                        {
                            let content = match exp {
                                ExpressionNode::Simple(s) => s.content.into(),
                                ExpressionNode::Compound(c) => {
                                    CompactString::new(c.loc.span.slice(&self.template_source))
                                }
                            };

                            // Check if it's a static string literal
                            let is_static = Self::is_static_string(&content);

                            self.croquis.element_ids.push(ElementIdInfo {
                                value: if is_static {
                                    Self::extract_string_value(&content)
                                } else {
                                    content
                                },
                                start: dir.loc.span.start,
                                end: dir.loc.span.end,
                                is_static,
                                in_loop,
                                scope_id,
                                kind,
                            });
                        }
                    }
                }
            }
        }
    }

    /// Check if the current scope is inside a v-for loop.
    ///
    /// `vfor_depth` is maintained as v-for scopes are entered/exited (in
    /// `visit_element` and `visit_for`), so this is O(1) instead of walking the
    /// parent scope chain per element.
    fn is_in_vfor_scope(&self) -> bool {
        self.vfor_depth > 0
    }

    /// Check if an expression is a static string literal.
    fn is_static_string(expr: &str) -> bool {
        let trimmed = expr.trim();
        (trimmed.starts_with('\'') && trimmed.ends_with('\''))
            || (trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('`') && trimmed.ends_with('`') && !trimmed.contains("${"))
    }

    /// Extract the value from a static string literal.
    fn extract_string_value(expr: &str) -> CompactString {
        let trimmed = expr.trim();
        if let Some(inner) = ['\'', '"', '`'].into_iter().find_map(|quote| {
            trimmed
                .strip_prefix(quote)
                .and_then(|rest| rest.strip_suffix(quote))
        }) {
            CompactString::new(inner)
        } else {
            CompactString::new(trimmed)
        }
    }

    /// Check expression for undefined references.
    pub(super) fn check_expression_refs(
        &mut self,
        expr: &ExpressionNode<'_>,
        scope_vars: &[CompactString],
    ) {
        let compound_content;
        let (content, retained) = match expr {
            ExpressionNode::Simple(s) => (s.content, s.js_ast.and_then(|js| js.as_expression())),
            ExpressionNode::Compound(c) => {
                compound_content = CompactString::new(c.loc.span.slice(&self.template_source));
                (compound_content.as_str(), None)
            }
        };
        let base_offset = expr.loc().span.start;
        // Standalone petite-vue virtual documents have no occurrence packet.
        // Reuse the authenticated Davinci expression walk there; occurrence
        // capture still owns its richer reference/range packet on other paths.
        if self.occurrence_capture.is_none()
            && !self.ident_cache.contains_key(content)
            && let Some(names) = self
                .template_semantic_reuse
                .as_ref()
                .and_then(|reuse| reuse.petite_expression_names(expr))
        {
            let names = names.to_vec();
            self.ident_cache.insert(CompactString::new(content), names);
        }
        self.check_expression_text_refs(content, retained.as_ref(), base_offset, scope_vars, true);
    }

    /// Check an expression's authored text for undefined references.
    ///
    /// `content` starts at template offset `base_offset`; `retained` is its
    /// parse-once AST when the node carries one. A same-element `v-for`
    /// source has no node of its own (it is a slice of the directive's
    /// expression) and walks through here directly; its occurrences are
    /// captured with the loop scope, so it passes `note_occurrences = false`.
    /// The binding demand picks one of two compiled walks: without a demand
    /// it has no demand test. Only this function is compiled twice.
    #[inline(always)]
    pub(super) fn check_expression_text_refs(
        &mut self,
        content: &str,
        retained: Option<&JsExpression<'_>>,
        base_offset: u32,
        scope_vars: &[CompactString],
        note_occurrences: bool,
    ) {
        if self.binding_demand.has_template_demand() {
            self.check_expression_text_refs_in::<true>(
                content,
                retained,
                base_offset,
                scope_vars,
                note_occurrences,
            );
        } else {
            self.check_expression_text_refs_in::<false>(
                content,
                retained,
                base_offset,
                scope_vars,
                note_occurrences,
            );
        }
    }

    /// `DEMAND`: an unused-binding or read demand is set.
    #[inline(never)]
    fn check_expression_text_refs_in<const DEMAND: bool>(
        &mut self,
        content: &str,
        retained: Option<&JsExpression<'_>>,
        base_offset: u32,
        scope_vars: &[CompactString],
        note_occurrences: bool,
    ) {
        // Identifier extraction is a pure function of the expression text, and
        // template expressions repeat heavily (the same bindings/handlers across
        // every v-for iteration's rendered element). Memoize the walk per
        // distinct expression; scope resolution below still runs per call. The
        // cached idents are read by reference (disjoint from `self.croquis`), so
        // a hit costs neither a walk nor a clone. Nodes carrying the parse-once
        // retained AST (P1-5) feed the walk directly; the retained parse is a
        // pure function of the same text, so cache entries stay path-agnostic.
        if !self.ident_cache.contains_key(content) {
            if DEMAND {
                if self.binding_demand.reads() {
                    self.refuse_unparsed_expression(content, retained.is_none());
                } else if !self.croquis.unused_bindings.is_empty()
                    && retained.is_none()
                    && extract_identifiers_checked(content).is_none()
                {
                    self.croquis.unused_bindings.clear();
                }
            }
            let computed = profile!(
                "croquis.template.expression.extract_identifiers",
                if let Some(capture) = self.occurrence_capture.as_mut() {
                    let (names, references, runtime_only) =
                        extract_identifier_refs_retained(content, retained);
                    match references {
                        Some(references) => {
                            capture
                                .references
                                .insert(CompactString::new(content), (references, runtime_only));
                        }
                        None => capture.valid = false,
                    }
                    names
                } else {
                    extract_identifiers_retained(content, retained)
                }
            );
            self.ident_cache
                .insert(CompactString::new(content), computed);
        }
        // Inline test, out-of-line capture: both walks share one capture body.
        if note_occurrences && self.occurrence_capture.is_some() {
            self.note_expression_occurrences(content, base_offset, scope_vars);
        }
        let Some(idents) = self.ident_cache.get(content) else {
            return;
        };
        if DEMAND {
            if self.binding_demand.unused() && idents.iter().any(|name| name == "eval") {
                self.croquis.unused_bindings.clear();
            }
            if self.binding_demand.reads() {
                self.croquis
                    .setup_context
                    .note_template_expression_reads(idents, scope_vars);
            }
        }
        let report_undefined = self.options.detect_undefined && self.script_drawn;
        // TS-34 input relation for the `UndefinedRefs` spec (debug builds,
        // armed per thread by `facts::spec::trace::record`).
        #[cfg(debug_assertions)]
        if report_undefined && crate::facts::spec::trace::armed() {
            crate::facts::spec::trace::push(crate::facts::spec::trace::CheckedExpression {
                content: CompactString::new(content),
                base_offset,
                scope_vars: scope_vars.to_vec(),
                scope: self.croquis.scopes.current_id(),
            });
        }

        for ident in idents {
            let ident_str = ident.as_str();

            let in_scope_vars = scope_vars.iter().any(|v| v.as_str() == ident_str);
            let in_bindings = self.croquis.bindings.contains(ident_str);
            if DEMAND && self.binding_demand.unused() && in_bindings && !in_scope_vars {
                self.croquis
                    .unused_bindings
                    .retain(|candidate| candidate != ident);
            }
            // Every resolved spelling counts as a read, including lexical
            // bindings named like globals and the handler's implicit $event.
            let in_scope_chain = self.croquis.scopes.mark_used_if_defined(ident_str);

            // Builtin membership only decides whether to emit an undefined
            // diagnostic. Keep lexical read tracking above unconditional.
            if report_undefined
                && !in_scope_vars
                && !in_bindings
                && !in_scope_chain
                && !crate::builtins::is_js_global(ident_str)
                && !crate::builtins::is_vue_builtin(ident_str)
                && !crate::builtins::is_event_local(ident_str)
                && !is_keyword(ident_str)
            {
                let ident_offset_in_content = find_identifier_offset(content, ident_str, 0)
                    .or_else(|| content.find(ident_str))
                    .unwrap_or(0);
                self.croquis.undefined_refs.push(UndefinedRef {
                    name: ident.clone(),
                    offset: base_offset + ident_offset_in_content as u32,
                    context: CompactString::new("template expression"),
                });
            }
        }
    }
}

/// The first code occurrence of `ident` at or after `start`.
///
/// Quoted text, template-literal text and comments are not code: an earlier
/// `'missing'` string must not anchor the undefined `missing` read after it.
#[inline(always)]
fn find_identifier_offset(content: &str, ident: &str, start: usize) -> Option<usize> {
    let bytes = content.as_bytes();
    let needle = ident.as_bytes();
    let first = *needle.first()?;
    let from = start.min(bytes.len());
    for found in memchr::memchr_iter(first, bytes.get(from..).unwrap_or_default()) {
        let offset = from + found;
        if !bytes
            .get(offset..)
            .is_some_and(|rest| rest.starts_with(needle))
            || !is_identifier_match(bytes, offset, needle.len())
        {
            continue;
        }
        // Without a quote or slash before it, the first word match is code.
        let prefix = bytes.get(..offset).unwrap_or_default();
        if memchr::memchr3(b'\'', b'"', b'`', prefix).is_none()
            && memchr::memchr(b'/', prefix).is_none()
        {
            return Some(offset);
        }
        return find_code_offset(content, ident, start);
    }
    None
}

/// The first word-bounded, non-member occurrence of `ident` at or after
/// `start` outside quoted, template-literal and comment text.
fn find_code_offset(content: &str, ident: &str, start: usize) -> Option<usize> {
    let bytes = content.as_bytes();
    let first = *ident.as_bytes().first()?;
    // Brace depths at which an open `${` returns to template-literal text.
    let mut substitutions: Vec<usize> = Vec::new();
    let mut braces = 0usize;
    let mut in_template_text = false;
    let mut index = 0;
    while let Some(&byte) = bytes.get(index) {
        if in_template_text {
            match byte {
                b'\\' => index += 2,
                b'`' => {
                    in_template_text = false;
                    index += 1;
                }
                b'$' if bytes.get(index + 1) == Some(&b'{') => {
                    substitutions.push(braces);
                    braces += 1;
                    in_template_text = false;
                    index += 2;
                }
                _ => index += 1,
            }
            continue;
        }
        match byte {
            b'\'' | b'"' => index = skip_quoted(bytes, index),
            b'`' => {
                in_template_text = true;
                index += 1;
            }
            b'/' if bytes.get(index + 1) == Some(&b'/') => {
                index = bytes
                    .get(index..)
                    .and_then(|rest| rest.iter().position(|&byte| byte == b'\n'))
                    .map_or(bytes.len(), |end| index + end);
            }
            b'/' if bytes.get(index + 1) == Some(&b'*') => {
                index = content
                    .get(index + 2..)
                    .and_then(|rest| rest.find("*/"))
                    .map_or(bytes.len(), |end| index + 2 + end + 2);
            }
            b'{' => {
                braces += 1;
                index += 1;
            }
            b'}' => {
                braces = braces.saturating_sub(1);
                if substitutions.last() == Some(&braces) {
                    substitutions.pop();
                    in_template_text = true;
                }
                index += 1;
            }
            _ if byte == first
                && index >= start
                && content
                    .get(index..)
                    .is_some_and(|rest| rest.starts_with(ident))
                && is_identifier_match(bytes, index, ident.len()) =>
            {
                return Some(index);
            }
            _ => index += 1,
        }
    }

    None
}

/// The offset just past the string literal opened at `start`.
fn skip_quoted(bytes: &[u8], start: usize) -> usize {
    let quote = bytes.get(start).copied();
    let mut index = start + 1;
    while let Some(&byte) = bytes.get(index) {
        index += 1;
        if byte == b'\\' {
            index += 1;
        } else if Some(byte) == quote || byte == b'\n' {
            break;
        }
    }
    index.min(bytes.len())
}

fn is_identifier_match(bytes: &[u8], offset: usize, len: usize) -> bool {
    let before_is_ident = offset
        .checked_sub(1)
        .and_then(|prev| bytes.get(prev))
        .is_some_and(|&byte| is_ident_byte(byte));
    let after_is_ident = bytes
        .get(offset + len)
        .is_some_and(|&byte| is_ident_byte(byte));
    if before_is_ident || after_is_ident {
        return false;
    }

    let before = bytes.get(..offset).unwrap_or_default();
    before
        .iter()
        .rev()
        .find(|byte| !matches!(byte, b' ' | b'\t' | b'\n' | b'\r'))
        != Some(&b'.')
}

fn is_ident_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$'
}
