use vize_carton::cstr;
use vize_semantic::analysis::ComponentUsage;

use super::{SlotPayloadContext, SlotTypes};

pub(super) fn resolve(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &SlotPayloadContext<'_>,
    usage: &ComponentUsage,
    (host, component): (&str, &str),
    original: SlotTypes,
) -> SlotTypes {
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
    SlotTypes {
        payload: cstr!(
            "unknown extends typeof {binding} ? {} : typeof {binding} extends (props: infer __P) => any ? __P : {}",
            original.payload,
            original.payload
        ),
        member: cstr!(
            "unknown extends typeof {binding} ? {} : typeof {binding}",
            original.member
        ),
    }
}
