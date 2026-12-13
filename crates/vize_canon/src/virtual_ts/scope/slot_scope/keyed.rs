use vize_carton::cstr;
use vize_croquis::analysis::ComponentUsage;

use super::{SlotPayloadContext, SlotTypes};

pub(super) fn resolve(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &SlotPayloadContext<'_>,
    usage: &ComponentUsage,
    (host, component, name): (&str, &str, &str),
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
    let function = cstr!("(props: typeof {binding}) => any");
    let member = cstr!(
        "typeof {component} extends {{ readonly __vizeMethodSlotNames: infer __Names }} ? [{name}] extends [__Names] ? {{ __vizeSlot(props: typeof {binding}): any }}[\"__vizeSlot\"] : {function} : {function}"
    );
    SlotTypes {
        payload: cstr!(
            "unknown extends typeof {binding} ? {} : typeof {binding}",
            original.payload
        ),
        member: cstr!(
            "unknown extends typeof {binding} ? {} : ({member})",
            original.member
        ),
    }
}
