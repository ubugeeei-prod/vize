//! One opt-in authored-tag Warning, using the original strict header admission.

use vize_ir_l1::markup::{ElementView, TagAnalysisKind};
use vize_shared_lib::{
    String,
    diag::{Advisory, Diagnostic, DiagnosticPart, MessageLookup, PartKind, Stage},
};

use crate::tag_policy::DEPRECATED_ELEMENTS;

use super::{DEPRECATED_ELEMENT_RULE, NativeLintFinding, NativeLintRefusal, header, header_rules};

pub(super) fn check(
    element: &ElementView<'_, '_>,
    messages: &impl MessageLookup,
) -> Result<Option<NativeLintFinding>, NativeLintRefusal> {
    let mut dynamic_component = false;
    let (kind, opening) = header_rules::inspect(element, |binding| {
        dynamic_component |= matches!(
            binding,
            header::Binding::Static { name: "is", .. }
                | header::Binding::Bind { name: "is", .. }
                | header::Binding::Other {
                    full_directive_name: Some("is"),
                    ..
                }
        );
    })?;
    let tag = element.surface().tag();
    if dynamic_component
        || kind == TagAnalysisKind::Component
        || !DEPRECATED_ELEMENTS.contains(&tag)
    {
        return Ok(None);
    }
    let template = messages.lookup("html/deprecated-element.message");
    let mut message = String::new("");
    for (index, piece) in template.split("{tag}").enumerate() {
        if index != 0 {
            message.push_str(tag);
        }
        message.push_str(piece);
    }
    let help = messages.lookup("html/deprecated-element.help");
    Ok(Some(NativeLintFinding {
        rule_name: DEPRECATED_ELEMENT_RULE,
        diagnostic: Diagnostic::new(Advisory::Warning, Stage::Surface, opening, message.as_str())
            .with_part(DiagnosticPart::new(PartKind::Help, opening, help.as_ref())),
    }))
}
