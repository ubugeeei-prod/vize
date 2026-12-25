//! Source-owned classic callbacks; no emitter or runtime execution here.

use crate::lower::BabelLoweringOptions;
use crate::{JsxCompatMode, JsxLang, JsxOutputMode, LowerOutput, LoweringOptions};
use vize_ast::{ElementNode, TemplateChildNode};
use vize_shared_lib::Allocator;

pub(super) struct CapturedLowering<'a> {
    output: LowerOutput<'a>,
    pub(super) payload: crate::native_calls::CallEnvelopes<'a>,
}

impl<'a> std::ops::Deref for CapturedLowering<'a> {
    type Target = LowerOutput<'a>;
    fn deref(&self) -> &Self::Target {
        &self.output
    }
}

pub(super) fn lower<'a>(
    arena: &'a Allocator,
    source: &'a str,
    retain: bool,
    compat: JsxCompatMode,
    mode: JsxOutputMode,
) -> CapturedLowering<'a> {
    let parse = oxc_allocator::Allocator::default();
    let parts = crate::source::lower_parts::<crate::native_calls::NativeRoots>(
        arena,
        &parse,
        source,
        JsxLang::Jsx,
        LoweringOptions {
            compat,
            default_mode: mode,
            babel: BabelLoweringOptions {
                vdom_lane: true,
                retain_classic_map_callbacks: retain,
                ..Default::default()
            },
            ..Default::default()
        },
    );
    CapturedLowering {
        output: LowerOutput {
            roots: parts
                .roots
                .into_iter()
                .map(|root| root.into_lowered())
                .collect(),
            analysis: parts.analysis,
            diagnostics: parts.diagnostics,
        },
        payload: parts.payload,
    }
    // The caller's OXC arena is dropped before inspecting produced nodes.
}

pub(super) fn children<'o, 'a>(output: &'o LowerOutput<'a>) -> &'o [TemplateChildNode<'a>] {
    let root = output.roots.first().unwrap();
    let [TemplateChildNode::Element(element)] = root.root.children.as_slice() else {
        panic!("one outer element");
    };
    &element.children
}

pub(super) fn retained<'o, 'a>(output: &'o LowerOutput<'a>) -> &'o ElementNode<'a> {
    children(output)
        .iter()
        .find_map(|child| match child {
            TemplateChildNode::Element(element) if element.tag == "i" => Some(&**element),
            _ => None,
        })
        .unwrap()
}

pub(super) fn assert_same_root(actual: &crate::LoweredRoot<'_>, old: &crate::LoweredRoot<'_>) {
    assert_eq!(
        vize_shared_lib::cstr!("{:?}", actual.root),
        vize_shared_lib::cstr!("{:?}", old.root)
    );
    assert_eq!(
        vize_shared_lib::cstr!("{:?}", actual.l2),
        vize_shared_lib::cstr!("{:?}", old.l2)
    );
    assert_eq!(actual.vdom_value_children, old.vdom_value_children);
}
