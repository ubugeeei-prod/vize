use crate::virtual_ts::types::{
    AuthoredDefaultKind, VirtualTsCheckOptions, VirtualTsGenerationOptions,
};
use vize_carton::{String, append};
use vize_croquis::Croquis;

use super::emits::EmitsInfo;
mod generic;
mod named;
use generic::{generic_check_props_param, slot_resolvers};
pub(super) use named::DefaultExport;

pub(super) struct GenericComponentContract<'a> {
    pub(super) declaration: &'a str,
    pub(super) names: &'a str,
    pub(super) slots_is_generic: bool,
    pub(super) public_type: &'static str,
    pub(super) props_type: &'a str,
    pub(super) ref_resolver_type: Option<&'static str>,
}

/// The string index signature Vue's own component options carry, emitted ahead
/// of [`VUE_COMPONENT_OPTIONS_MEMBERS`] for non-generic components.
///
/// `ComponentOptionsBase` — and therefore every `DefineComponent` — extends
/// `LegacyOptions`, which declares:
///
/// ```ts
/// interface LegacyOptions<...> {
///   compatConfig?: CompatConfig;
///   [key: string]: any;
///   ...
/// }
/// ```
///
/// That is what makes `typeof SomeComponent` accept arbitrary members under
/// `vue-tsc`. Without it, the classic `ref<typeof Child | null>(null)` template
/// ref reports `TS2339` on every member of the child's expose surface (#4150).
/// Declared members still win over the index signature, so the `never` markers
/// keep excluding Fragment/Teleport/Suspense, and the *instance* type is
/// untouched: `InstanceType<typeof Child>` keeps reporting a genuinely absent
/// member exactly as `vue-tsc` does.
const COMPONENT_OPTIONS_INDEX_SIGNATURE: &str = "  [key: string]: any;\n";

/// Structural shape of the Vue component options object the SFC's default
/// export is intersected with, so template/`InstanceType` consumers see the
/// runtime option keys alongside the constructor.
const VUE_COMPONENT_OPTIONS_MEMBERS_BEFORE_SETUP: &str = "  name?: string;
  __name?: string;
  __file?: string;
  __vccOpts?: any;
  props?: any;
  emits?: any;
  slots?: any;
";

const VUE_COMPONENT_OPTIONS_MEMBERS_AFTER_SETUP: &str = "  render?: Function;
  components?: any;
  directives?: any;
  inheritAttrs?: boolean;
  compatConfig?: any;
  call?: (this: unknown, ...args: unknown[]) => never;
  __isFragment?: never;
  __isTeleport?: never;
  __isSuspense?: never;
  __defaults?: any;
  __vapor?: boolean;
  __multiRoot?: boolean;
  __isKeepAlive?: boolean;
  __isBuiltIn?: boolean;
}";

/// Holds the common raw-source and forwarded-attrs contract without growing
/// the compact string through another heap allocation.
const FALLTHROUGH_COMPONENT_CONTRACT_CAPACITY: usize = 384;

/// The alias an unnamed default export reaches its options through.
const VUE_COMPONENT_OPTIONS: &str = "$VueComponentOptions";

/// Emit the options object type the default export is intersected with.
///
/// A generic SFC is *not* a `DefineComponent` for `vue-tsc`: it compiles to a
/// bare generic function component, so member access on its value type reports
/// `TS2339` for everything but `Function`'s own members. Only the non-generic
/// spelling therefore carries [`COMPONENT_OPTIONS_INDEX_SIGNATURE`], which
/// keeps generic components reporting exactly what `vue-tsc` reports.
fn emit_vue_component_options_type(
    ts: &mut crate::virtual_ts::TextBuf,
    has_generic_params: bool,
    static_raw_props_ref: Option<&str>,
) {
    ts.push_str("{\n");
    if !has_generic_params {
        ts.push_str(COMPONENT_OPTIONS_INDEX_SIGNATURE);
    }
    ts.push_str(VUE_COMPONENT_OPTIONS_MEMBERS_BEFORE_SETUP);
    if has_generic_params {
        ts.push_str("  setup?: any;\n");
    } else {
        // Vue's `h()` overloads infer their `P` from `ComponentOptionsBase<P>`.
        // Keeping this member as `any` makes the options half of the generated
        // intersection match `ComponentOptions<any>`, bypassing the precise
        // constructor `$props` contract for imported SFCs (#9855).
        let props_ref = static_raw_props_ref.unwrap_or("any");
        let readonly = crate::virtual_ts::generated_names::lib("Readonly");
        append!(
            *ts,
            "  setup?: (this: void, props: {readonly}<{props_ref}>, ctx: any) => any;\n"
        );
    }
    crate::virtual_ts::generated_names::push_lib_text(
        ts,
        VUE_COMPONENT_OPTIONS_MEMBERS_AFTER_SETUP,
    );
}

/// Alias the authored default export and its instance type so the generated
/// component keeps the declarations the SFC itself wrote.
pub(super) fn emit_authored_component_aliases(
    ts: &mut crate::virtual_ts::TextBuf,
    authored: AuthoredDefaultKind,
) {
    if authored == AuthoredDefaultKind::None {
        return;
    }
    append!(
        *ts,
        "type $AuthoredComponent = {}[\"__default__\"];\n",
        crate::virtual_ts::generated_names::setup_return("")
    );
    if authored == AuthoredDefaultKind::Component {
        append!(
            *ts,
            "type {} = $AuthoredComponent extends abstract new (...args: any[]) => infer __I ? __I : {{}};\n\n",
            crate::virtual_ts::generated_names::declared("$AuthoredInstance")
        );
    }
}

#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
pub(super) fn emit_default_export_declaration(
    (ts, summary): (&mut crate::virtual_ts::TextBuf, &Croquis),
    emits_info: &EmitsInfo,
    generic_component_params: Option<GenericComponentContract<'_>>,
    (authored_default, has_normal_script_default, forwards_import): (
        AuthoredDefaultKind,
        bool,
        bool,
    ),
    static_raw_props_ref: Option<&str>,
    static_slots: bool,
    (fallthrough_props_ref, native_fallthrough_root, checks, hoist_shared_preamble): (
        Option<&str>,
        bool,
        VirtualTsCheckOptions,
        bool,
    ),
    export: named::DefaultExport<'_>,
) {
    // A checked component prints by its own name, so its options join it
    // inline instead of through one more module alias.
    let inline_options = matches!(export, named::DefaultExport::Checked(_))
        && generic_component_params
            .as_ref()
            .is_none_or(|contract| !contract.public_type.contains(VUE_COMPONENT_OPTIONS));
    let mut options = crate::virtual_ts::TextBuf::default();
    emit_vue_component_options_type(
        &mut options,
        generic_component_params.is_some(),
        static_raw_props_ref,
    );
    if !inline_options {
        append!(*ts, "type {VUE_COMPONENT_OPTIONS} = {options};\n");
    }
    let options = if inline_options {
        options.as_str()
    } else {
        VUE_COMPONENT_OPTIONS
    };
    let static_slots_ref =
        static_slots.then(|| crate::virtual_ts::generated_names::declared("$Slots"));
    let emit_props_static = emits_info.static_emit_props_field();
    let event_map_static = emits_info.static_event_map_field();
    let authored_component = if authored_default == AuthoredDefaultKind::Component {
        "A & "
    } else {
        ""
    };
    // Keep canonical props on the component value itself. The normalized
    // generic constructor selects a return type from authored input, so a raw
    // identity buried only in that return does not invalidate parent template
    // checks after an editor changes a child's props. This optional static
    // marker creates the dependency edge without changing InstanceType or the
    // authored call-site contract (#4034).
    //
    // Keep the metadata intersection first. Non-generic components defer their
    // input contract behind `$ComponentInput`; putting that constructor
    // before the raw-props member lets TypeScript's incremental relation cache
    // settle only the first of multiple consumers of the same changed SFC.
    // Leading with the direct `Props` identity makes every dependent program
    // observe the edit while the last construct signature remains unchanged.
    let mut component_contract_fields = String::with_capacity(if fallthrough_props_ref.is_some() {
        FALLTHROUGH_COMPONENT_CONTRACT_CAPACITY
    } else {
        0
    });
    if static_raw_props_ref.is_some()
        || static_slots_ref.is_some()
        || fallthrough_props_ref.is_some()
    {
        component_contract_fields.push_str("readonly __vizeComponentMarker: true;");
        // The authored options object already carries every prop the
        // component declares; only a wrapper intersected with a generated
        // component contributes props of its own.
        if authored_default != AuthoredDefaultKind::None {
            component_contract_fields.push_str(" readonly __vizeAuthoredOptions: true;");
        }
        // Editor projections omit the authored options value, but a normal
        // script can still declare emits through imports the collector cannot
        // resolve. Keep that surface open independently of value preservation.
        if has_normal_script_default && authored_default == AuthoredDefaultKind::None {
            component_contract_fields.push_str(" readonly __vizeNormalScriptEmits: true;");
        }
    }
    if let Some(props_ref) = static_raw_props_ref {
        append!(
            component_contract_fields,
            " readonly __vizeRawProps?: {props_ref};"
        );
    }
    // `defineSlots` describes the callable payload for each slot; it does not
    // require a parent to provide every declared slot. Keep the private marker
    // partial so parent payload inference remains exact without turning an
    // omitted slot into a component-usage error.
    if let Some(slots_ref) = &static_slots_ref {
        let partial = crate::virtual_ts::generated_names::lib("Partial");
        append!(
            component_contract_fields,
            " readonly __vizeSlots?: {partial}<{slots_ref}>;"
        );
    }
    if let Some(fallthrough_ref) = fallthrough_props_ref {
        if native_fallthrough_root {
            // ContentMapper consumers use this private bit to distinguish a
            // native target from open or component-root fallthrough surfaces.
            component_contract_fields.push_str(" readonly __vizeNativeFallthroughRoot: true;");
        }
        // Props and emits are consumed by this component; its root's native
        // attrs must not reintroduce those keys with an incompatible type when
        // another component forwards this component's public surface.
        let mut forwarded = String::from(fallthrough_ref);
        if generic_component_params.is_none() {
            let props = static_raw_props_ref.unwrap_or("{}");
            let emits = if emits_info.has_emits_for_props {
                "$StaticEmitProps"
            } else {
                "{}"
            };
            forwarded =
                vize_carton::cstr!("$UnownedComponentAttrs<{fallthrough_ref}, {props}, {emits}>");
        }
        // The raw surface, before owned keys are removed: removing keys cannot
        // add a required one, so a parent finds none here without the map.
        append!(
            component_contract_fields,
            " readonly __vizeFallthroughSource?: {fallthrough_ref}; readonly __vizeHasFallthroughProps: true; readonly __vizeFallthroughProps?: {forwarded};"
        );
    }
    let captured = (hoist_shared_preamble
        && authored_default == AuthoredDefaultKind::Component
        && generic_component_params.is_none()
        && export == named::DefaultExport::Declaration)
        .then(|| named::Names::fresh(ts))
        .flatten();
    // The original full type remains available to the equality guard.
    match (export, captured.as_ref()) {
        (named::DefaultExport::Type(name) | named::DefaultExport::Checked(name), _) => {
            append!(*ts, "type {name} = ");
        }
        (_, Some(names)) => append!(*ts, "type {} = ", names.original),
        _ => ts.push_str("declare const __vize_component__: "),
    }
    // A normal script may export a primitive. Adding the generated Vue
    // constructor to that value would change its authored public type.
    match authored_default {
        AuthoredDefaultKind::None => {}
        // Bind the authored value by inference: a true branch that names the
        // check type keeps it as a substitution type, and `keyof` over the
        // component then stays deferred in every consumer (#13113).
        AuthoredDefaultKind::Component => {
            // A plain script forwarding a callable component has no props of its own.
            // Adding a constructor here causes consumers such as Vue Test Utils to
            // infer its empty instance props instead of the original generic props.
            if forwards_import {
                ts.push_str(
                    "$AuthoredComponent extends (...args: any[]) => any ? $AuthoredComponent : ",
                );
            }
            ts.push_str("$AuthoredComponent extends infer A extends object ? ");
        }
        AuthoredDefaultKind::Options => ts.push_str("$AuthoredComponent extends object ? "),
    }
    if let Some(GenericComponentContract {
        declaration: "",
        public_type: public_component_type,
        ..
    }) = generic_component_params
    {
        append!(
            *ts,
            "{{ {emit_props_static} {event_map_static} {component_contract_fields} }} & {authored_component}{public_component_type}"
        );
    } else if let Some(GenericComponentContract {
        declaration: generic_decl,
        names: generic_names,
        slots_is_generic,
        public_type: public_component_type,
        props_type,
        ref_resolver_type,
    }) = generic_component_params
    {
        let emit_resolvers = emits_info.generic_emit_resolver_fields(
            generic_decl,
            generic_names,
            props_type,
            hoist_shared_preamble,
        );
        let event_map_separator = if emit_props_static.is_empty() || event_map_static.is_empty() {
            ""
        } else {
            " "
        };
        let emit_props_separator = if emit_resolvers.is_empty() { "" } else { " " };
        let slot_resolver = slot_resolvers(
            summary,
            generic_decl,
            generic_names,
            slots_is_generic,
            props_type,
        );
        let ref_resolver = ref_resolver_type
            .map(|resolver| vize_carton::cstr!("__vizeResolveRef?: {resolver}; "))
            .unwrap_or_default();
        let check_props_param = generic_check_props_param(
            generic_names,
            fallthrough_props_ref,
            props_type,
            checks.check_unknown_props,
            checks.check_unknown_fallthrough_props,
            checks.strict_component_attrs(),
        );
        append!(
            *ts,
            "{{ __vizeCheck: <{generic_decl}>(props: {check_props_param}) => void; __vizeResolveProps?: <{generic_decl}>(props: {check_props_param}) => {props_type}<{generic_names}>; {slot_resolver}{ref_resolver}{emit_props_static}{event_map_separator}{event_map_static}{emit_props_separator}{emit_resolvers} {component_contract_fields} }} & {authored_component}{public_component_type}",
        );
    } else if emits_info.has_emits_for_props {
        let event_map_separator = if event_map_static.is_empty() { "" } else { " " };
        append!(
            *ts,
            "{{ {emit_props_static}{event_map_separator}{event_map_static} {component_contract_fields} }} & {authored_component}$Ctor & {options}",
        );
    } else if !component_contract_fields.trim().is_empty() {
        append!(
            *ts,
            "{{ {component_contract_fields} }} & {authored_component}$Ctor & {options}",
        );
    } else {
        append!(*ts, "{authored_component}$Ctor & {options}",);
    }
    if authored_default != AuthoredDefaultKind::None {
        ts.push_str(" : $AuthoredComponent");
    }
    ts.push_str(";\n");
    if let Some(names) = captured {
        names.emit(ts);
    } else if let named::DefaultExport::Type(name) | named::DefaultExport::Checked(name) = export {
        append!(*ts, "declare const __vize_component__: {name};\n");
    }
}

/// The public names of a component, from its file: its type and, for the
/// Content Mapper, the exported value. `export default` carries every
/// meaning of the value's name, so the type takes its own. Diagnostics print
/// the component value by its type name instead of its generated members.
pub(super) struct ComponentNames {
    pub(super) value: Option<String>,
    pub(super) type_name: String,
}

impl ComponentNames {
    pub(super) fn type_name(&self) -> &str {
        &self.type_name
    }
}

pub(super) fn names(
    ts: &str,
    summary: &Croquis,
    generation: VirtualTsGenerationOptions<'_>,
    authored_script: Option<&str>,
) -> Option<ComponentNames> {
    let Some(component_name) = generation.component_name else {
        // A checking projection exports no named value; only its type is named.
        let stem = generation.self_component_name?;
        use crate::virtual_ts::generated_names::display;
        return Some(ComponentNames {
            value: None,
            type_name: display::fresh_display_name(ts, &display::component_base(stem), "Component"),
        });
    };
    // Both names are declared at module scope after `__setup`, but lexical
    // resolution still exposes them inside that function. Only keep the
    // filename spelling when setup owns the same binding; otherwise
    // `error.vue` would turn an authored `new Error(message)` into a
    // component constructor call. Inspect the authored script rather than
    // generated setup helpers so a synthetic self-component reference cannot
    // rename an existing export. A setup value owns no type, so the type name
    // always avoids authored text.
    let setup_binding = crate::virtual_ts::script_facts::contains_binding(summary, component_name);
    let mut type_name = String::from(component_name);
    type_name.push_str("Component");
    Some(ComponentNames {
        value: Some(public_name(
            ts,
            String::from(component_name),
            "VueComponent",
            setup_binding,
            authored_script,
        )),
        type_name: public_name(ts, type_name, "", false, authored_script),
    })
}

fn public_name(
    ts: &str,
    mut name: String,
    suffix: &str,
    setup_binding: bool,
    authored_script: Option<&str>,
) -> String {
    let authored =
        |name: &str| authored_script.is_some_and(|source| contains_identifier(source, name));
    if module_scope_contains_identifier(ts, name.as_str())
        || (!setup_binding && authored(name.as_str()))
    {
        name.push_str(suffix);
        while module_scope_contains_identifier(ts, name.as_str()) || authored(name.as_str()) {
            name.push('_');
        }
    }
    name
}

/// Return the export assignment that TypeScript navigates to for a mapped SFC.
pub(super) fn default_export(
    ts: &mut crate::virtual_ts::TextBuf,
    names: Option<&ComponentNames>,
) -> Option<std::ops::Range<usize>> {
    crate::virtual_ts::generated_names::emit_forwarded_helpers(ts);
    let Some(ComponentNames {
        value: Some(value), ..
    }) = names
    else {
        ts.push_str("export default __vize_component__;\n");
        return None;
    };
    append!(*ts, "declare const {value}: typeof __vize_component__;\n");
    let start = ts.len();
    // A bare identifier creates an alias with no valueDeclaration. A type
    // query lets metadata readers find the value, including primitive exports.
    append!(*ts, "export default {value} as typeof {value};");
    let end = ts.len();
    ts.push('\n');
    Some(start..end)
}

fn module_scope_contains_identifier(ts: &str, name: &str) -> bool {
    const SETUP: &[u8] = b"// ========== Setup Scope ==========";
    const AFTER_SETUP: &[u8] = b"// Invoke setup to verify types";
    let bytes = ts.as_bytes();
    let before_setup = memchr::memmem::find(bytes, SETUP)
        .and_then(|at| ts.get(..at))
        .unwrap_or(ts);
    let after_setup = memchr::memmem::rfind(bytes, AFTER_SETUP)
        .and_then(|at| ts.get(at + AFTER_SETUP.len()..))
        .unwrap_or_default();
    [before_setup, after_setup]
        .into_iter()
        .any(|source| contains_identifier(source, name))
}

/// `name` as a whole identifier. A projection is long, so the scan uses
/// memchr's SIMD finder; matches stay non-overlapping, as `match_indices`.
fn contains_identifier(source: &str, name: &str) -> bool {
    memchr::memmem::find_iter(source.as_bytes(), name.as_bytes()).any(|start| {
        let end = start + name.len();
        let boundary = |byte: u8| !byte.is_ascii_alphanumeric() && !matches!(byte, b'_' | b'$');
        source
            .as_bytes()
            .get(start.wrapping_sub(1))
            .is_none_or(|byte| boundary(*byte))
            && source
                .as_bytes()
                .get(end)
                .is_none_or(|byte| boundary(*byte))
    })
}

#[cfg(test)]
mod tests;
