//! Emission of the component instance type and its constructors.
//!
//! The generic constructor declares the SFC's type parameters, so module-scope
//! aliases that re-declared those parameters must be instantiated inside it: a
//! bare reference is legal TypeScript that silently resolves against the
//! alias's declared defaults instead of the caller's arguments (#3354).

mod emission;
mod generic_function;
use emission::AliasReference;

use vize_carton::config::VueVersion;
use vize_carton::{String, append, cstr};
use vize_shared_lib::ts;

use super::component_export::GenericComponentContract;
use super::legacy_vue2::{
    exposed_unwrap_helper, generic_instance_suffix, instance_base, instance_helper,
    needs_legacy_vue2_helpers,
};
use super::setup_props::SetupPropsPlan;

/// Which module-scope aliases took the SFC's type parameters, plus the flags
/// shaping the emitted instance type.
pub(super) struct ComponentInstanceAliases<'a> {
    pub(super) generic_params: Option<&'a (String, String)>,
    pub(super) generic_parameters:
        Option<&'a crate::virtual_ts::generic_parameters::GenericParameters>,
    pub(super) slots_is_generic: bool,
    pub(super) has_authored_slots: bool,
    pub(super) emits_is_generic: bool,
    pub(super) exposed_is_generic: bool,
    pub(super) has_emits_for_props: bool,
    pub(super) has_exposed_type: bool,
    pub(super) has_root_el: bool,
    /// `inferComponentDollarRefs`: the instance holds the template's refs.
    pub(super) has_refs: bool,
    pub(super) jsx_slots: bool,
    pub(super) has_authored_default: bool,
    pub(super) hoist_shared_preamble: bool,
    /// Declarations will be emitted from this program.
    pub(super) declaration_names: bool,
    /// The projection's file names the instance; the Content Mapper also
    /// names the component export.
    pub(super) generation: crate::virtual_ts::types::VirtualTsGenerationOptions<'a>,
}

/// Reference to a module-scope alias inside the generic component constructor:
/// instantiated with the SFC's parameters when the alias re-declared them, bare
/// otherwise. Instantiating an alias that took no parameters is a hard
/// `TS2315`, so the decision is per alias.
fn alias_ref<'a>(name: &'a str, is_generic: bool, generic_names: &'a str) -> AliasReference<'a> {
    AliasReference::new(name, is_generic, generic_names)
}

const LEGACY_VUE2_COMPONENT_CONSTRUCTOR_STATICS: &str = r#"type $Vue2ComponentConstructorStatics = {
  extend: (...args: any[]) => any;
  nextTick: (...args: any[]) => any;
  set: (...args: any[]) => any;
  delete: (...args: any[]) => any;
  directive: (...args: any[]) => any;
  filter: (...args: any[]) => any;
  component: (...args: any[]) => any;
  use: (...args: any[]) => any;
  mixin: (...args: any[]) => any;
  compile: (...args: any[]) => any;
  observable: <T>(obj: T) => T;
  util: { warn: (...args: any[]) => void };
  config: any;
  version: string;
};
"#;

pub(super) fn emit_component_constructors<'a>(
    ts: &mut crate::virtual_ts::TextBuf,
    setup_props_plan: &'a SetupPropsPlan,
    aliases: &ComponentInstanceAliases<'a>,
    authored_generic: Option<&'a str>,
    legacy_vue2: bool,
    dialect: VueVersion,
) -> Option<GenericComponentContract<'a>> {
    let _profile = vize_shared_lib::profiler::global_profiler()
        .global_span("canon.virtual_ts.emit_component_constructors");
    let legacy_component = needs_legacy_vue2_helpers(legacy_vue2, dialect);
    let declared = crate::virtual_ts::generated_names::declared;
    let omit = crate::virtual_ts::generated_names::lib("Omit");
    let (props, emits, slots) = (declared("Props"), declared("Emits"), declared("$Slots"));
    if aliases.jsx_slots {
        append!(
            *ts,
            "declare global {{ namespace JSX {{ interface ElementChildrenAttribute {{}} }} }}\ntype {}<S> = {{ [K in keyof JSX.ElementChildrenAttribute]?: S }};\n",
            declared("$JsxSlotProps")
        );
    }
    if !legacy_component
        && let Some((declaration, names)) = aliases.generic_params
        && let Some(authored_generic) = authored_generic
    {
        generic_function::emit(
            ts,
            aliases,
            authored_generic,
            declaration,
            names,
            setup_props_plan.component_props_type_ref(),
        );
        return Some(GenericComponentContract {
            // Alias defaults keep bare type references legal. Calls infer from
            // the authored signature, including its genuine defaults only.
            declaration: authored_generic,
            names,
            slots_is_generic: aliases.slots_is_generic,
            public_type: "$GenericComponent",
            props_type: setup_props_plan.component_props_type_ref(),
            ref_resolver_type: Some("$GenericRefResolver"),
        });
    }
    ts.push_str("// ========== Default Export ==========\n");
    crate::virtual_ts::generated_names::push_lib_text(ts, instance_helper(legacy_vue2, dialect));
    if aliases.has_exposed_type {
        ts.push_str(exposed_unwrap_helper(legacy_vue2, dialect));
    }
    let authored_instance = declared("$AuthoredInstance");
    // Diagnostics print the instance by this alias.
    let instance = crate::virtual_ts::generated_names::display::instance_name(
        ts.as_str(),
        aliases.generation.self_component_name,
    );
    if aliases.has_authored_default && legacy_component {
        append!(*ts, "type {instance} = {authored_instance} & ");
    } else if aliases.has_authored_default {
        append!(
            *ts,
            "type {instance} = {omit}<{authored_instance}, '$props' | '$emit' | '$slots'> & "
        );
    } else {
        append!(*ts, "type {instance} = ");
    }
    // Keep the public instance's anonymous object unchanged for diagnostic text.
    // Reuse its four owned fields inline without a capturable utility lookup.
    let mut own = crate::virtual_ts::TextBuf::default();
    let fields = if legacy_component { &mut *ts } else { &mut own };
    fields.push_str("{\n");
    setup_props_plan.emit_component_props_field(
        fields,
        aliases.has_emits_for_props,
        aliases.generic_params.map(|(decl, _)| decl.as_str()),
        legacy_component,
        aliases.jsx_slots,
        aliases.hoist_shared_preamble,
    );
    if legacy_component {
        append!(*fields, "  $emit: __EmitFn<{emits}>;\n  $slots: {slots};\n");
    } else {
        append!(
            *fields,
            "  $emit: $PublicEmit<{emits}>;\n  $slots: $PublicSlots<"
        );
        if aliases.has_authored_slots {
            // Normalize only the returns of authored public slots. Keep the
            // original callable and brand the compatibility signature so it
            // cannot widen generic/overloaded calls. Mapping only authored
            // keys avoids Vue's open string index signature. Infer a type
            // parameter for the homomorphic map to preserve union branches.
            // Required exposes each member's declared value (without the
            // implicit optional-read undefined); the map retains its modifiers.
            let non_nullable = crate::virtual_ts::generated_names::lib("NonNullable");
            let return_type = crate::virtual_ts::generated_names::lib("ReturnType");
            let required = crate::virtual_ts::generated_names::lib("Required");
            let extract = crate::virtual_ts::generated_names::lib("Extract");
            let runtime_slot = vize_carton::cstr!(
                "{non_nullable}<import('vue').ComponentPublicInstance['$slots'][string]>"
            );
            append!(
                *fields,
                "{slots} extends infer S ? {{ [K in keyof S]: {non_nullable}<{required}<S>[K]> extends {runtime_slot} ? {required}<S>[K] : {non_nullable}<{required}<S>[K]> extends (...args: infer P) => unknown ? (((...args: P & {{ readonly __vizeSlotCompatibility: never }}) => {return_type}<{runtime_slot}>) & {non_nullable}<{required}<S>[K]>) | {extract}<{required}<S>[K], null | undefined> : {required}<S>[K] }} : never"
            );
        } else {
            append!(*fields, "{slots}");
        }
        fields.push_str(">;\n");
    }
    fields.push('}');
    if !legacy_component {
        ts.push_str(&own);
    }
    let mut base = crate::virtual_ts::TextBuf::default();
    if !legacy_component {
        let props_ref = aliases
            .generic_params
            .map(|_| setup_props_plan.generic_fallback_component_props_type_ref())
            .unwrap_or_else(|| setup_props_plan.component_props_type_ref().into());
        let readonly = crate::virtual_ts::generated_names::lib("Readonly");
        if setup_props_plan.may_be_union() {
            // One object with the keys every branch shares, as Vue's own
            // instance type has. `Readonly` alone distributes over the union,
            // and `keyof` on a union instance crosses every branch's keys,
            // which TypeScript gives up on once an app adds a few hundred
            // `ComponentCustomProperties` (TS2590). `$props` keeps the union.
            let pick = crate::virtual_ts::generated_names::lib("Pick");
            append!(
                base,
                "{pick}<{readonly}<{props_ref}>, keyof {props_ref}> & "
            );
        } else {
            append!(base, "{readonly}<{props_ref}> & ");
        }
    }
    instance_base(
        &mut base,
        legacy_vue2,
        dialect,
        aliases.has_exposed_type,
        (aliases.has_root_el, aliases.has_refs),
    );
    ts.push_str(" & ");
    ts.push_str(&base);
    ts.push_str(";\n");
    if legacy_component {
        ts.push_str(LEGACY_VUE2_COMPONENT_CONSTRUCTOR_STATICS);
        append!(
            *ts,
            "type $Ctor = {{\n  new (...args: any[]): any;\n  new (...args: any[]): {instance};\n}} & $Vue2ComponentConstructorStatics;\n",
        );
    } else {
        let mut props_ref = aliases
            .generic_params
            .map(|_| setup_props_plan.generic_fallback_component_props_type_ref())
            .unwrap_or_else(|| setup_props_plan.component_props_type_ref().into());
        if aliases.jsx_slots {
            props_ref = cstr!("{props_ref} & {}<{slots}>", declared("$JsxSlotProps"));
        }
        let emit_props_ref = if aliases.has_emits_for_props {
            let emit_props = crate::virtual_ts::helpers::shared_types::EMIT_PROPS
                .select(aliases.hoist_shared_preamble);
            cstr!("{emit_props}<{emits}>")
        } else {
            String::from("{}")
        };
        // `$ComponentInput` is a conditional on the authored type
        // parameter, so the checker defers it instead of resolving the input
        // shape while it checks the alias declaration. That matters because
        // `$ComponentInputProps` reaches `$FallthroughAttrs`, whose
        // `Omit<$DomListenerProps, ...>` distributes over the whole DOM
        // event map: eagerly resolving it once per component made `vize check`
        // ~6% slower on a 1000-file corpus, and every file that never
        // instantiates the component paid it for nothing. Call sites still
        // resolve the exact same intersection once the authored props `$a`
        // are inferred, so the authored contract is unchanged.
        // Constructor arguments (templates, `new`) bind `$a` and leave
        // undeclared attributes to the consumer's own excess-property check;
        // TSX binds its props `$j` and stays exact (#11629), while `$s`
        // receives the JSX attribute type itself so that a union of spreads is
        // checked member by member. These names never print, so they are
        // short: every projection spells them several times.
        // The public instance is chosen inline and the bound instance sits in
        // `NoInfer`: relations and `new` would otherwise infer both
        // parameters from the instance, instantiating every
        // `$ComponentInstanceFor` branch per relation (~7% of all types).
        let constructor_base = if aliases.has_authored_default {
            cstr!("{omit}<{authored_instance}, '$props' | '$emit' | '$slots'> & {base}")
        } else {
            String::from(base.as_str())
        };
        let no_infer = crate::virtual_ts::generated_names::lib("NoInfer");
        // Metadata readers inspect the uninstantiated signature. Its string
        // index supplies the public instance, retaining required props. Once
        // a call supplies constructor or JSX props, the literal key selects
        // `unknown` and leaves the inferred input and its diagnostics intact.
        let named_component_export = aliases.generation.component_name.is_some();
        let public_instance = if named_component_export {
            cstr!(
                " & ({{ [key: string]: {instance} }} & {{ input: unknown }})[unknown extends $a ? unknown extends $j ? string : 'input' : 'input']"
            )
        } else {
            String::default()
        };
        // Declaration consumers can name the signature instead of recursively
        // serializing its conditional return through every registered child.
        if aliases.declaration_names
            && aliases.hoist_shared_preamble
            && aliases.has_authored_default
            && !named_component_export
        {
            ts.push_str("export ");
        }
        // Keep instantiation of the public return deferred too: eagerly
        // inferring it expands unused recursive ComponentCustomProperties.
        append!(
            *ts,
            "type $Ctor = new <$a = unknown, $j = unknown, $s = unknown>(props?: $a & $ComponentInput<{props_ref}, {emit_props_ref}, $a>, ...args: any[]) => {no_infer}<($IsAny<$a> extends true ? true : $IsUnknown<$a> extends true ? $UsePublicInstance<$j> : false) extends true ? {instance} : {no_infer}<$ComponentInstanceFor<{instance}, {own}, {constructor_base}, {props_ref}, {emit_props_ref}, $a, $j, $s>>{public_instance}>;\n"
        );
    }

    let (generic_decl, generic_names) = aliases.generic_params?;
    let slots_ref = alias_ref(&slots, aliases.slots_is_generic, generic_names);
    let emits_ref = alias_ref(&emits, aliases.emits_is_generic, generic_names);
    let helper = crate::virtual_ts::generated_names::helper;
    let (component_props, emit_fn) = (helper("$ComponentProps", &[""]), helper("__EmitFn", &[""]));
    let emit_props_field = if aliases.has_emits_for_props {
        let emit_props = super::emits::emit_props_ref(aliases.hoist_shared_preamble);
        cstr!(" & {emit_props}<{emits_ref}>")
    } else {
        String::default()
    };
    ts! { &mut *ts =>
        #("type $GenericComponentConstructor = ")
        {
            #("\n  new (...args: any[]): any;\n  new <")
            #generic_decl
            #(">(...args: any[]): ")
            #{
                if aliases.has_authored_default {
                    __ts.push_str(&authored_instance);
                    __ts.push_str(" & ");
                }
            }
            #("{\n  $props: ")
            #component_props
            #("<")
            #props
            #("<")
            #generic_names
            #(">>")
            #emit_props_field
            #(";\n  readonly __vizeRawProps?: ")
            #props
            #("<")
            #generic_names
            #(">;\n  $emit: ")
            #emit_fn
            #("<")
            #emits_ref
            #(">;\n  $slots: ")
            #slots_ref
            #(";\n")
            #{
                generic_instance_suffix(
                    __ts,
                    (legacy_vue2, dialect),
                    aliases.has_exposed_type,
                    aliases.exposed_is_generic.then_some(generic_names.as_str()),
                );
            }
        }
        #(" & $Vue2ComponentConstructorStatics;\n")
    }
    Some(GenericComponentContract {
        declaration: generic_decl,
        names: generic_names,
        slots_is_generic: aliases.slots_is_generic,
        public_type: "$GenericComponentConstructor & $Ctor & $VueComponentOptions",
        props_type: setup_props_plan.component_props_type_ref(),
        ref_resolver_type: None,
    })
}

pub(super) fn has_authored_slots(summary: &vize_semantic::Croquis) -> bool {
    summary
        .macros
        .define_slots()
        .is_some_and(|slot| slot.type_args.is_some())
}
