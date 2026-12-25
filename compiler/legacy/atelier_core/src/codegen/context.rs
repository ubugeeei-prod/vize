//! Code generation context and result types.

mod slot_outlet;
mod spans;
mod vnode_factory;

use crate::options::CodegenOptions;
use crate::runtime_helpers::RuntimeHelpers;
use crate::{Namespace, RuntimeHelper};

use super::document::EmitDocument;
use vize_shared_lib::FxHashMap;
use vize_shared_lib::Span;
use vize_shared_lib::String;
use vize_shared_lib::general::quoted_name::{
    KeySpelling, escaped_name_contents, key_spelling, name_needs_escape,
};

/// Code generation context using a UTF-8 string buffer for performance.
pub struct CodegenContext {
    /// The structured emission document: the generated code plus, when the
    /// `source_map` flag is on, the links from its bytes to the template. The
    /// code is byte-identical either way (TS-11).
    pub(super) out: EmitDocument,
    /// Current indentation level
    pub(super) indent_level: u32,
    /// Helper function alias map
    pub(super) helper_alias: fn(RuntimeHelper) -> &'static str,
    /// Custom JSX vnode factory. When present, all vnode creation helpers are
    /// emitted through this expression and omitted from the runtime import.
    pub(super) vnode_factory: Option<String>,
    /// Runtime global name
    pub(super) runtime_global_name: String,
    /// Runtime module name
    pub(super) runtime_module_name: String,
    /// Options
    pub(super) options: CodegenOptions,
    /// Whether object-valued props are combined through Vue's `mergeProps`
    /// helper. JSX Babel compatibility can disable this internally to emit
    /// JavaScript object spreads instead; the public core codegen entry points
    /// keep the existing `true` behavior.
    pub(super) merge_props: bool,
    /// Current component name for opt-in experimental self references.
    pub(super) component_name: Option<String>,
    /// Whether the reserved `<Self>` tag resolves to the current component.
    pub(super) experimental_self_component: bool,
    /// Observed at actual JSX value-child mints, never inferred from output text.
    pub(super) untracked_children: bool,
    /// JSX `class` follows `createVNode`: only truthy non-strings normalize.
    pub(super) jsx_class: bool,
    pub(super) no_slotted: bool,
    /// Whether development-only codegen hints should be retained.
    pub(super) development: bool,
    /// Pure annotation for tree-shaking
    pub(super) pure: bool,
    /// Helpers used during codegen
    pub(super) used_helpers: RuntimeHelpers,
    /// Cache index for v-once
    pub(super) cache_index: usize,
    /// Template-scope parameters (slot props, v-for aliases and match bindings)
    /// that should not be prefixed with `_ctx.`, counted per open scope: a nested
    /// scope that reuses a name must not unregister the enclosing one on exit.
    pub(super) slot_params: FxHashMap<String, usize>,
    /// When true, skip `is` prop in generate_props (used for dynamic components)
    pub(super) skip_is_prop: bool,
    /// When true, skip scope_id attribute in props (used for component/slot elements)
    pub(super) skip_scope_id: bool,
    /// When true, skip normalizeClass/normalizeStyle wrappers (inside mergeProps)
    pub(super) skip_normalize: bool,
    /// When true, we are inside a v-for loop (affects slot stability flags)
    pub(super) in_v_for: bool,
    /// When true, we are inside a patterned-template scope: its bindings
    /// change between renders like loop aliases, but refs stay single.
    pub(super) in_match_scope: bool,
    /// When true, skip v-memo wrapping (already handled by v-for + v-memo)
    pub(super) skip_v_memo: bool,
    /// When true, the props currently being generated belong to a plain
    /// (native) element rather than a component/slot/template. Affects v-on
    /// event-name casing rules (Vue preserves case via `on:` for plain
    /// elements that have uppercase letters in the raw event name).
    pub(super) props_is_plain_element: bool,
    /// When true, the props currently being generated belong to a component.
    /// Vue passes a method handler to a component uncached so the callee sees
    /// the original function and its arity (vuejs/core#1541).
    pub(super) props_is_component: bool,
    /// Namespace of the native parent currently generating children. Vue only
    /// needs block creation at SVG/MathML namespace boundaries, not for every
    /// descendant inside the same namespace.
    pub(super) parent_ns: Namespace,
    /// Whether static child VNodes should be cached in the render function.
    pub(super) static_cache: bool,
    /// True while emitting the children of an already-cached static VNode.
    /// Vue caches the top-most static element of a subtree as one entry and
    /// renders its descendants as plain `createElementVNode(...)` calls inside
    /// the cached array — no nested `_cache[...]` wrappers and no per-descendant
    /// `CACHED` patch flag. This flag suppresses re-caching inside that subtree.
    pub(super) in_cached_static: bool,
    /// True while emitting a cached `v-once` vnode: Vue caches no handlers
    /// inside `v-once`.
    pub(super) in_v_once: bool,
    /// Template-wide counter for v-if branch keys. Each branch in any
    /// conditional chain in the template consumes one value, so sibling
    /// `v-if`/`v-else` blocks do not reuse the same `{ key: n }` and a
    /// patch-time element from one branch can't be reused for another
    /// (#961). Vue uses the same shared counter.
    pub(super) v_if_branch_counter: usize,
    /// The template source node spans index into (the transformed root's
    /// `source`), used to recover covered text from a `SourceLocation`.
    pub(super) source: String,
    /// A key holding a backslash has been written. A dynamic prop name is
    /// written only after its element's props object spelled it as a key, so
    /// the dynamic-props arrays look at names only once this is set.
    pub(super) escape_names: bool,
    /// Only the additive authored-call entry installs this owned, lazy ledger.
    pub(super) authored_calls: Option<Box<super::authored_calls::CallState>>,
}

/// Byte offsets of the structural sections of a generated render module,
/// recorded at emission time.
///
/// SFC inline assembly needs the generated module split back into imports /
/// hoisted consts / asset preamble / render body. Recording the boundaries
/// while the code is written lets the caller slice the buffer directly
/// instead of re-scanning the output line by line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CodegenSections {
    /// Byte length of the import statement section at the start of
    /// `preamble`. Hoisted declarations (when present) follow after a single
    /// `'\n'` separator.
    pub imports_len: usize,
    /// Byte range in `code` covering the component/directive resolution
    /// statements inside the render function (raw, including indentation).
    pub assets_start: usize,
    pub assets_end: usize,
    /// Byte range in `code` covering the root `return` expression (the bytes
    /// after `"return "` up to the closing brace line).
    pub return_expr_start: usize,
    pub return_expr_end: usize,
}

/// Code generation result
pub struct CodegenResult {
    /// Generated code
    pub code: String,
    /// Preamble (imports)
    pub preamble: String,
    /// Source map (JSON)
    pub map: Option<String>,
}

/// Code generation result with emission-recorded section boundaries.
///
/// This is a separate wrapper so the longstanding public [`CodegenResult`]
/// remains constructible with the same public fields.
pub struct CodegenResultWithSections {
    /// Generated code, preamble, and source map.
    pub result: CodegenResult,
    /// Section boundaries recorded during emission (`None` when codegen
    /// bailed out before producing a render function).
    pub sections: Option<CodegenSections>,
}

impl CodegenResultWithSections {
    /// Drop section metadata and keep the public codegen result.
    pub fn into_result(self) -> CodegenResult {
        self.result
    }
}

impl CodegenContext {
    /// Anchor the next written byte at the authored byte `source_offset`,
    /// for generated structure that opens an authored unit (the render
    /// function at the template start). No-op unless the document records.
    #[inline]
    pub(super) fn anchor(&mut self, source_offset: u32) {
        self.out.anchor(source_offset);
    }

    /// Serialize the document's links as a v3 map, when it records. A
    /// composing compile hands them to its scope instead, and the map is empty.
    pub(super) fn source_map(&self, filename: &str, source: &str) -> Option<String> {
        self.out
            .is_recording()
            .then(|| super::document::recorded_map(&self.out, filename, source))
    }

    /// Byte length of the code generated so far.
    #[inline]
    pub(super) fn code_len(&self) -> usize {
        self.out.len()
    }

    /// Run codegen while treating `ns` as the current native parent namespace.
    pub(super) fn with_parent_namespace<T>(
        &mut self,
        ns: Namespace,
        f: impl FnOnce(&mut Self) -> T,
    ) -> T {
        let prev = self.parent_ns;
        self.parent_ns = ns;
        let result = f(self);
        self.parent_ns = prev;
        result
    }

    /// Allocate the next v-if branch key for the current template.
    ///
    /// Branch keys are unique across the whole template, matching Vue's
    /// shared counter, so two sibling conditional blocks never collide on
    /// `{ key: n }`.
    pub(super) fn next_v_if_branch_key(&mut self) -> usize {
        let key = self.v_if_branch_counter;
        self.v_if_branch_counter = self.v_if_branch_counter.saturating_add(1);
        key
    }

    /// Add template-scope parameters (identifiers that should not be prefixed)
    pub fn add_slot_params(&mut self, params: &[String]) {
        for param in params {
            *self.slot_params.entry(param.clone()).or_insert(0) += 1;
        }
    }

    /// Remove template-scope parameters when exiting their scope
    pub fn remove_slot_params(&mut self, params: &[String]) {
        for param in params {
            if let Some(count) = self.slot_params.get_mut(param) {
                *count -= 1;
                if *count == 0 {
                    self.slot_params.remove(param);
                }
            }
        }
    }

    /// Check if an identifier is a template-scope parameter
    pub fn is_slot_param(&self, name: &str) -> bool {
        self.slot_params.contains_key(name)
    }

    /// Check if there are any template-scope parameters registered
    #[inline]
    pub fn has_slot_params(&self) -> bool {
        !self.slot_params.is_empty()
    }

    /// Event handler caching is unsafe while template-scope params are in play,
    /// because a cached closure would capture the first scoped value.
    #[inline]
    pub fn cache_handlers_in_current_scope(&self) -> bool {
        self.options.cache_handlers && !self.in_v_once && !self.has_slot_params()
    }

    /// Run `generate` while emitting the props of a component.
    pub(super) fn with_component_props<R>(&mut self, generate: impl FnOnce(&mut Self) -> R) -> R {
        let previous = std::mem::replace(&mut self.props_is_component, true);
        let result = generate(self);
        self.props_is_component = previous;
        result
    }

    /// Get next cache index for v-once
    pub fn next_cache_index(&mut self) -> usize {
        let index = self.cache_index;
        self.cache_index += 1;
        index
    }

    /// Push string to buffer
    #[inline(always)]
    pub fn push(&mut self, code: &str) {
        self.out.push_str(code);
    }

    /// Push code with newline
    #[inline(always)]
    pub fn push_line(&mut self, code: &str) {
        self.push(code);
        self.newline();
    }

    /// Add a newline and the current indent. The space run is outlined so a
    /// wide literal is not copied into every caller.
    #[inline(always)]
    pub fn newline(&mut self) {
        self.out.push_char('\n');
        let level = self.indent_level;
        if level != 0 {
            Self::write_indent(&mut self.out, level);
        }
    }

    #[inline(never)]
    fn write_indent(out: &mut EmitDocument, level: u32) {
        const SPACES: &str = "                                                                                                                                ";
        match level {
            1 => out.push_str("  "),
            2 => out.push_str("    "),
            3 => out.push_str("      "),
            4 => out.push_str("        "),
            5 => out.push_str("          "),
            6 => out.push_str("            "),
            level => {
                let mut spaces = (level as usize).saturating_mul(2);
                while spaces > SPACES.len() {
                    out.push_str(SPACES);
                    spaces -= SPACES.len();
                }
                if let Some(indent) = SPACES.get(..spaces) {
                    out.push_str(indent);
                }
            }
        }
    }

    /// Increase indentation
    #[inline]
    pub fn indent(&mut self) {
        self.indent_level += 1;
    }

    /// Decrease indentation
    #[inline]
    pub fn deindent(&mut self) {
        if self.indent_level > 0 {
            self.indent_level -= 1;
        }
    }

    /// Add pure annotation /*#__PURE__*/
    #[inline]
    pub fn push_pure(&mut self) {
        if self.pure {
            self.out.push_str("/*#__PURE__*/ ");
        }
    }

    /// Get helper name
    #[inline]
    pub fn helper(&self, helper: RuntimeHelper) -> &'static str {
        (self.helper_alias)(helper)
    }

    /// Track a helper for preamble generation
    #[inline]
    pub fn use_helper(&mut self, helper: RuntimeHelper) {
        if let Some(helper) = self.child_value_helper(helper) {
            self.used_helpers.add(helper);
        }
    }

    /// Push string to buffer (alias for `push`, compatible with `appends!`/`append!` macros)
    #[inline(always)]
    pub fn push_str(&mut self, code: &str) {
        self.out.push_str(code);
    }

    /// Push formatted line (format_args! + newline with indentation)
    #[inline]
    pub fn push_line_fmt(&mut self, args: std::fmt::Arguments<'_>) {
        use std::fmt::Write as _;
        let _ = self.write_fmt(args);
        self.newline();
    }

    /// Get the generated code as a String
    pub fn into_code(self) -> String {
        self.out.into_string()
    }

    /// Get the generated code as a reference (for temporary use)
    pub fn code_as_str(&self) -> &str {
        self.out.as_str()
    }
}

impl std::fmt::Write for CodegenContext {
    #[inline]
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        self.out.push_str(s);
        Ok(())
    }
}

/// Authored names written between quotes: prop keys, event keys, dynamic
/// prop names, directive arguments and modifiers. A name is final text, so a
/// name with a backslash is spelled through the string-literal writer; every
/// other name is copied as it is.
impl CodegenContext {
    /// Push a dynamic prop name as a double-quoted JavaScript string literal.
    /// The name was already written as a key; see [`Self::escape_names`].
    #[inline(always)]
    pub(in crate::codegen) fn push_string_literal(&mut self, name: &str) {
        if self.escape_names {
            self.push_checked_string_literal_cold(name);
        } else {
            self.push("\"");
            self.push(name);
            self.push("\"");
        }
    }

    /// Push a name that no key wrote before (a modifier, a directive
    /// argument) as a double-quoted JavaScript string literal.
    #[inline(always)]
    pub(in crate::codegen) fn push_checked_string_literal(&mut self, name: &str) {
        if name_needs_escape(name) {
            self.push_escaped_string_literal(name);
        } else {
            self.push("\"");
            self.push(name);
            self.push("\"");
        }
    }

    #[cold]
    #[inline(never)]
    fn push_checked_string_literal_cold(&mut self, name: &str) {
        self.push_checked_string_literal(name);
    }

    #[cold]
    #[inline(never)]
    fn push_escaped_string_literal(&mut self, name: &str) {
        self.escape_names = true;
        self.push("\"");
        self.push(&escaped_name_contents(name));
        self.push("\"");
    }

    /// Push `key` as an object key: bare when it is an identifier, otherwise
    /// as the string literal that spells it.
    #[inline(always)]
    pub(in crate::codegen) fn push_key(&mut self, key: &str) {
        match key_spelling(key) {
            KeySpelling::Bare => self.push(key),
            KeySpelling::Quoted => {
                self.push("\"");
                self.push(key);
                self.push("\"");
            }
            KeySpelling::Escaped => self.push_escaped_string_literal(key),
        }
    }

    /// [`Self::push_key`], with the key generated from the authored range
    /// `span` that spells the symbol `name`.
    #[inline(always)]
    pub(in crate::codegen) fn push_named_key(&mut self, key: &str, span: Span, name: &str) {
        let needs_quotes = match key_spelling(key) {
            KeySpelling::Bare => false,
            KeySpelling::Quoted => true,
            KeySpelling::Escaped => {
                self.push_escaped_named_key(key, span, name);
                return;
            }
        };
        if needs_quotes {
            self.push("\"");
        }
        self.push_named(key, span, name);
        if needs_quotes {
            self.push("\"");
        }
    }

    #[cold]
    #[inline(never)]
    fn push_escaped_named_key(&mut self, key: &str, span: Span, name: &str) {
        self.escape_names = true;
        self.push("\"");
        self.push_named(&escaped_name_contents(key), span, name);
        self.push("\"");
    }
}
