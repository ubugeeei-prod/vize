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
//!
//! The public name `Emits` can also be a module binding of the SFC that is
//! not its emit contract; [`emits_contract`] then moves the contract to
//! `$ResolvedEmits`.

use core::fmt;
use std::cell::RefCell;

use vize_carton::{String, append, cstr};
use vize_l0::ts_emit::{EmitHole, EmitLen, TsBuf};

use super::generic_parameters::GenericParameters;
use vize_croquis::Croquis;

pub(crate) mod display;
mod emits_contract;
pub(crate) use emits_contract::ModuleEmits;

#[derive(Default)]
struct Projection {
    bound: Vec<String>,
    authored: Vec<String>,
    /// Entries of [`LIB_TYPES`] an authored binding shadows.
    shadowed: Vec<&'static str>,
    /// Helper forwarding aliases `(fresh, helper, constraints)` emitted once.
    forwarded: Vec<(String, &'static str, &'static [&'static str])>,
    /// How the SFC's own module binds `Emits`.
    emits: ModuleEmits,
    /// The spelling of the slots contract, named after the SFC's file.
    slots: Option<String>,
    /// Shared helpers are declared once per program by the helper module.
    shared_helpers: bool,
}

impl Projection {
    /// The name the generator declares the public contract `public` under.
    fn owned(&self, public: &'static str) -> &'static str {
        if self.emits == ModuleEmits::Shadowed && public == "Emits" {
            emits_contract::RESOLVED_EMITS
        } else {
            public
        }
    }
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
    let emits = emits_contract::module_emits(summary);
    CURRENT.with_borrow_mut(|projection| {
        projection.shadowed = shadowed;
        projection.emits = emits;
    });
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
        emits: ModuleEmits::Unbound,
        slots: None,
        shared_helpers: false,
    };
    Binding(Some(CURRENT.with_borrow_mut(|current| {
        std::mem::replace(current, projection)
    })))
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

/// Reach the helpers the shared helper module declares through it, instead of
/// declaring them again in this module. A batch or shared Content Mapper
/// projection has that module in its program; a standalone one does not.
pub(crate) fn share_helpers(enabled: bool) {
    CURRENT.with_borrow_mut(|projection| projection.shared_helpers = enabled);
}

/// Whether this projection reaches shared helpers through the helper module.
pub(crate) fn shares_helpers() -> bool {
    CURRENT.with_borrow(|projection| projection.shared_helpers)
}

/// A helper the program-wide helper module declares in a projection that
/// shares it ([`helper`] hygiene applies), and that the module itself declares
/// otherwise.
pub(crate) fn program_helper(name: &'static str, constraints: &'static [&'static str]) -> String {
    if shares_helpers() {
        helper(name, constraints)
    } else {
        String::const_new(name)
    }
}

/// A module declaration the generator owns: its declaration and every
/// reference use this spelling.
pub(crate) fn declared(base: &'static str) -> String {
    CURRENT.with_borrow(|projection| {
        if base == SLOTS
            && let Some(slots) = &projection.slots
        {
            return fresh(projection, slots).unwrap_or_else(|| slots.clone());
        }
        let base = projection.owned(base);
        fresh(projection, base).unwrap_or(String::const_new(base))
    })
}

/// The generated slots contract; messages print it, so a projection of a
/// file names it after that file ([`name_slots`]).
const SLOTS: &str = "$Slots";
/// The name a component exports its slots contract under.
const PUBLIC_SLOTS: &str = "Slots";

/// Name the slots contract of a projection of a file by the name the
/// component already exports it under, `Slots`; when the SFC's script or
/// template spells that name itself, after the file (`Child.vue` declares
/// `ChildSlots`). Without a file it keeps the `$Slots` spelling.
pub(crate) fn name_slots(stem: Option<&str>, sources: [Option<&str>; 2]) {
    let Some(stem) = stem else {
        return;
    };
    let public = sources
        .iter()
        .flatten()
        .any(|source| display::spells_identifier(source, PUBLIC_SLOTS));
    let name = if public {
        display::fresh_display_name_in(sources, &display::component_base(stem), "Slots")
    } else {
        String::const_new(PUBLIC_SLOTS)
    };
    CURRENT.with_borrow_mut(|projection| projection.slots = Some(name));
}

/// How the projected SFC binds `Emits` itself; unbound outside a projection.
pub(crate) fn emits_binding() -> ModuleEmits {
    CURRENT.with_borrow(|projection| projection.emits)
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

/// Re-export a renamed public declaration under its public name, unless a
/// module binding of the SFC owns that name.
pub(crate) fn reexport(ts: &mut crate::virtual_ts::TextBuf, public: &'static str) {
    let local = declared(public);
    let owned = CURRENT.with_borrow(|projection| projection.owned(public) == public);
    if local != public && owned {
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
mod tests;
