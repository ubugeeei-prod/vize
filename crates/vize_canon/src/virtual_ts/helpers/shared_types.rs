//! Collision-proof references to helpers shared by batch-generated modules.
//!
//! An authored `<script setup>` type alias lives between the module preamble
//! and the nested generated template function. Unqualified ambient helper
//! names would therefore resolve to the authored alias. The batch path reaches
//! the canonical declarations through an ambient external module instead, under
//! one reserved namespace name. Standalone virtual documents keep their
//! existing local helpers.
//!
//! Each `import("...")` type is an import of its own to TypeScript. To print an
//! inferred type into a declaration, it searches every import of the file for
//! every name it cannot reach, so hundreds of them made one component take
//! seconds. A module therefore imports the namespace once.

#[derive(Clone, Copy)]
pub(crate) struct SharedTypeRef {
    embedded: &'static str,
    hoisted: &'static str,
}

impl SharedTypeRef {
    pub(crate) const fn select(self, hoisted: bool) -> &'static str {
        if hoisted { self.hoisted } else { self.embedded }
    }
}

/// The namespace a generated module reaches the shared helpers through.
const SHARED_NAMESPACE_REFERENCE: &str = "__vize_shared.";
/// TypeScript writes its quick fixes in the quotes of a file's first import, and
/// this is the first one of a component that imports nothing.
const SHARED_NAMESPACE_IMPORT: &str = "import type * as __vize_shared from 'vize:virtual-ts';\n";

/// Import the shared namespace into a complete module that refers to it.
pub(crate) fn import_shared_namespace(ts: &mut crate::virtual_ts::TextBuf) {
    if ts.contains(SHARED_NAMESPACE_REFERENCE) {
        ts.push_str(SHARED_NAMESPACE_IMPORT);
    }
}

macro_rules! shared_type_refs {
    ($($name:ident => ($embedded:literal, $exported:literal)),+ $(,)?) => {
        /// Public SDK exports consumed by native shared virtual modules.
        pub const SHARED_VIRTUAL_TYPE_EXPORTS: &[&str] = &[$($exported),+];
        $(
            pub(crate) const $name: SharedTypeRef = SharedTypeRef {
                embedded: $embedded,
                hoisted: concat!("__vize_shared.", $exported),
            };
        )+
    };
}

shared_type_refs! {
    IS_ANY => ("$IsAny", "IsAny"),
    COMPONENT_NAVIGATION_PROPS => ("$ComponentNavigationProps", "$ComponentNavigationProps"),
    EMIT_LISTENERS => ("$EmitListeners", "$EmitListeners"),
    COMPONENT_RAW_PROPS => ("$ComponentRawProps", "$ComponentRawProps"),
    COMPONENT_EVENTS => ("$ComponentEvents", "$ComponentEvents"),
    COMPONENT_LISTENER_KEYS => ("$ComponentListenerKeys", "$ComponentListenerKeys"),
    IS_LIBRARY_GENERIC_EXPORT => ("$IsLibraryGenericExport", "$IsLibraryGenericExport"),
    USAGE_PROPS => ("$UsageProps", "$UsageProps"),
    USAGE_INSTANCE_PROPS => ("$UsageInstanceProps", "$UsageInstanceProps"),
    USAGE_REQUIRED_FALLTHROUGH => ("$UsageRequiredFallthrough", "$UsageRequiredFallthrough"),
    EXTRA_FALLTHROUGH_KEYS => ("$ExtraFallthroughKeys", "$ExtraFallthroughKeys"),
    USAGE_LIBRARY => ("$UsageLibrary", "$UsageLibrary"),
    USAGE_PROPS_BOX => ("$UsagePropsBox", "$UsagePropsBox"),
    USAGE_EMIT_PROPS_BOX => ("$UsageEmitPropsBox", "$UsageEmitPropsBox"),
    USAGE_NATIVE_FALLTHROUGH_BOX => ("$UsageNativeFallthroughBox", "$UsageNativeFallthroughBox"),
    PROP_CHECKER => ("$PropChecker", "$PropChecker"),
    PROP_VALUE => ("$PropValue", "$PropValue"),
    PROP_VALUE_OR => ("$PropValueOr", "$PropValueOr"),
    FALLTHROUGH_SPREAD_CHECKER => ("$FallthroughSpreadChecker", "$FallthroughSpreadChecker"),
    CALLABLE_PROP => ("$CallableProp", "$CallableProp"),
    PROPS_RESOLVER => ("$PropsResolver", "$PropsResolver"),
    RESOLVED_CONTEXT_PROPS => ("$ResolvedContextProps", "$ResolvedContextProps"),
    PROPS_SELECTOR => ("$PropsSelector", "$PropsSelector"),
    RESOLVED_PROP => ("$ResolvedProp", "$ResolvedProp"),
    COMPONENT_REF_CALLBACK => ("$ComponentRefCallback", "$ComponentRefCallback"),
    DOM_ELEMENT => ("$DomElement", "$DomElement"),
    TEMPLATE_COMPONENT_REF => ("$TemplateComponentRef", "$TemplateComponentRef"),
    REF_INSTANCE_FACTORY => ("$RefInstanceFactory", "$RefInstanceFactory"),
    TEMPLATE_REF_INSTANCE => ("$TemplateRefInstance", "$TemplateRefInstance"),
    STRUCTURAL_SLOTS => ("$StructuralSlots", "$StructuralSlots"),
    NAVIGATION_SLOTS => ("$NavigationSlots", "$NavigationSlots"),
    REQUIRED_SLOTS => ("$RequiredSlots", "$RequiredSlots"),
    NATIVE_SLOT_CONTRACT => ("$NativeSlotContract", "$NativeSlotContract"),
    RESOLVED_VUE_TYPE => ("$ResolvedVueType", "$ResolvedVueType"),
    SLOT_CHILDREN => ("$SlotChildren", "$SlotChildren"),
    PROVIDED_SLOT_CHILDREN => ("$ProvidedSlotChildren", "$ProvidedSlotChildren"),
    SLOT_HOST_SLOTS => ("$SlotHostSlots", "$SlotHostSlots"),
    SLOTS_FACTORY => ("$SlotsFactory", "$SlotsFactory"),
    SLOT_CONSTRUCTOR => ("$SlotConstructor", "$SlotConstructor"),
    SLOT_CONSTRUCTOR_WITHOUT_ARGUMENTS => ("$SlotConstructorWithoutArguments", "$SlotConstructorWithoutArguments"),
    SLOT_CONSTRUCTOR_WITH_ARGUMENTS => ("$SlotConstructorWithArguments", "$SlotConstructorWithArguments"),
    SLOT_CONSTRUCTOR_INSTANCE => ("$SlotConstructorInstance", "$SlotConstructorInstance"),
    SLOT_CONSTRUCTOR_ARGS => ("$SlotConstructorArgs", "$SlotConstructorArgs"),
    SLOT_HOST_SELECTOR => ("$SlotHostSelector", "$SlotHostSelector"),
    SLOT_PAYLOAD => ("$SlotPayload", "$SlotPayload"),
    REGISTERED_SLOT_PROVIDER => ("$RegisteredSlotProvider", "$RegisteredSlotProvider"),
    EMIT_OWNED_KEYS => ("$EmitOwnedKeys", "$EmitOwnedKeys"),
    LISTENER_ARGS => ("$ListenerArgs", "$ListenerArgs"),
    LISTENER_CONTRACT => ("$ListenerContract", "$ListenerContract"),
    EMIT_PROPS_FACTORY => ("$EmitPropsFactory", "$EmitPropsFactory"),
    CLOSED_EMIT => ("__vize_emit_closed", "$ClosedEmit"),
    CLOSED_EMIT_FACTORY => ("__vize_emit_closed_factory", "$ClosedEmitFactory"),
    EMIT_GATE_RESOLVER => ("__vize_emit_resolver", "$EmitGateResolver"),
    EMIT_GATE_INPUT => ("__vize_emit_input", "$EmitGateInput"),
    SCOPED_EMIT_PROPS => ("__EmitProps", "__EmitProps"),
    TEMPLATE_REF_UNWRAP => ("__U", "$TemplateRefUnwrap"),
    TEMPLATE_REF_UNWRAP_NARROWED => ("__UN", "$TemplateRefUnwrapNarrowed"),
}

/// `__EmitProps` in a type a published declaration can name: publishing
/// relocates this import type expression to the package's helper module.
pub(crate) const EMIT_PROPS: SharedTypeRef = SharedTypeRef {
    embedded: "__EmitProps",
    hoisted: "import(\"vize:virtual-ts\").__EmitProps",
};
