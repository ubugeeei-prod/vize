//! The inputs of one component listener's event types.

use vize_carton::{CompactString, FxHashMap, FxHashSet};
use vize_croquis::{Croquis, EventHandlerScopeData, Scope};

use super::EmitInferenceDeclarations;
use crate::virtual_ts::expressions::ComponentPropSource;
use crate::virtual_ts::scope::context::EventContractKey;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::types::VirtualTsOptions;

pub(in crate::virtual_ts::scope) struct ComponentEventTypeContext<'a, 'template> {
    pub(in crate::virtual_ts::scope) summary: &'a Croquis,
    pub(in crate::virtual_ts::scope) virtual_ts_options: &'a VirtualTsOptions,
    pub(in crate::virtual_ts::scope) data: &'a EventHandlerScopeData,
    pub(in crate::virtual_ts::scope) scope: &'a Scope,
    pub(in crate::virtual_ts::scope) syntactic_type_only_imported_names:
        &'a FxHashSet<CompactString>,
    pub(in crate::virtual_ts::scope) template_binding_access: &'a TemplateBindingAccess<'a>,
    pub(in crate::virtual_ts::scope) template_ast: Option<&'a vize_relief::RootNode<'template>>,
    pub(in crate::virtual_ts::scope) source_context: ComponentPropSource<'a>,
    pub(in crate::virtual_ts::scope) legacy_vue2: bool,
    pub(in crate::virtual_ts::scope) hoist_shared_preamble: bool,
    pub(in crate::virtual_ts::scope) share_listener_relations: bool,
    pub(in crate::virtual_ts::scope) needs_typed_handler_assignment: bool,
    /// `fallthroughAttributes`: a listener the child neither declares nor
    /// emits may still be typed from its root's forwarded props.
    pub(in crate::virtual_ts::scope) fallthrough_listeners: bool,
    /// An omitted Vue 3 option accepts only an immediate native-root payload.
    pub(in crate::virtual_ts::scope) native_fallthrough_only: bool,
    /// The `@vue-generic` binding this listener's component resolves through.
    pub(in crate::virtual_ts::scope) explicit_generic: Option<&'a str>,
    /// Logical guard that keeps listener contracts scoped to their authored
    /// branch, even when the inference call needs its own physical wrapper.
    pub(in crate::virtual_ts::scope) enclosing_vif_guard: Option<&'a str>,
    /// Guard already wrapped around the emitted inference call. Only this may
    /// be subtracted from the call's own `v-if` guard.
    pub(in crate::virtual_ts::scope) inference_outer_vif_guard: Option<&'a str>,
    pub(in crate::virtual_ts::scope) event_inference_usages: &'a EmitInferenceDeclarations,
    pub(in crate::virtual_ts::scope) event_contracts:
        &'a std::cell::RefCell<FxHashMap<EventContractKey, u32>>,
    pub(in crate::virtual_ts::scope) indent: &'a str,
    /// A props-independent emit-props call checks its literal against `any`.
    pub(in crate::virtual_ts::scope) gated_inference: bool,
}
