use vize_carton::{String, cstr};
use vize_croquis::analysis::ComponentUsage;

use super::SlotPayloadContext;

pub(super) fn payload(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &SlotPayloadContext<'_>,
    usage: &ComponentUsage,
    (host, component, original): (&str, &str, &str),
) -> String {
    let mut binding = cstr!("{host}_keyed");
    while ctx
        .summary
        .scopes
        .iter()
        .any(|scope| scope.has_binding(&binding))
    {
        binding.push('_');
    }
    if !ctx.reuse_host {
        let name = cstr!("{host}_name.name");
        crate::virtual_ts::expressions::generate_keyed_slot_binding(
            ts,
            usage,
            (&binding, component, &name),
            ctx.template_binding_access,
            ctx.indent,
            ctx.source_context,
        );
    }
    cstr!("unknown extends typeof {binding} ? {original} : typeof {binding}")
}
