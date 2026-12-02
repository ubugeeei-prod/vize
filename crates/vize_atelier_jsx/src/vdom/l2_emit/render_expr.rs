//! Native host expressions have one authoritative route or an explicit error.

use vize_l0::pass::NoObserver;
use vize_l0::{Allocator, Span, String, cstr};
use vize_l1_to_l2::pass::{TransformProfile, run_transform_with_profile};
use vize_l1_to_l2::{LegacyCaps, Lowered};
use vize_l2::artifact::L2TemplateParts;
use vize_l2::op::{Op, Region};
use vize_l4::targets::dom::artifact::{
    DomEmitMode, DomEmitOptions, emit_dom_recorded_with_imports, emit_dom_with_imports,
};
use vize_l4::write::document::EmitDocument;

use super::{L2VdomEmit, VdomCompatOptions, VdomCompileOptions};
use crate::{JsxDiagnostic, l2::JsxL2Root};

pub(in crate::vdom) fn emit<'a>(
    allocator: &'a Allocator,
    root: JsxL2Root<'a>,
    is_ts: bool,
    component_name: Option<&str>,
    scope_id: Option<&str>,
    options: &VdomCompileOptions,
    compat: &VdomCompatOptions<'_>,
) -> Result<L2VdomEmit, JsxDiagnostic> {
    let span = Span::new(0, u32::try_from(root.source.len()).unwrap_or(u32::MAX));
    let refusal = |message: String| JsxDiagnostic::error(message, span.start, span.end);
    if !compat.is_native_l2_surface() || options.hoist_static || options.cache_handlers {
        return Err(refusal("render expressions require native VDOM options without static hoisting or handler caching".into()));
    }
    if !supported(&root.root) {
        return Err(refusal(
            "this JSX operation inside a render expression has no native VDOM realization yet"
                .into(),
        ));
    }
    let mut lowered: Lowered<'a> = Lowered {
        allocator,
        artifact: L2TemplateParts {
            scopes: root.scopes,
            features: root.features,
            ..L2TemplateParts::new(root.source, root.root)
        },
        op_count: root.op_count,
        diagnostics: Default::default(),
        consumed_expressions: Default::default(),
        caps: LegacyCaps::VUE3,
    };
    let facts = run_transform_with_profile(
        &mut lowered,
        &mut NoObserver,
        TransformProfile::DEFAULT
            .without_static_analysis()
            .without_complexity_analysis(),
    );
    let emit_options = DomEmitOptions {
        mode: DomEmitMode::Module,
        runtime_module_name: "vue",
        runtime_global_name: "Vue",
        prefix_identifiers: false,
        hoist_static: false,
        inline: false,
        component_name,
        cache_handlers: false,
        hoisted_scope_id: None,
        scope_id,
        is_ts,
        comments: false,
        experimental_in_tag_comments: false,
        custom_element_patterns: &[],
        custom_element_predicate: None,
        bindings: None,
    };
    let (emit, map) = if options.source_map {
        let recorded =
            emit_dom_recorded_with_imports(&lowered, &facts, &emit_options, compat.dom_aliases)
                .map_err(|error| refusal(cstr!("render expression refused: {error:?}")))?;
        let map = EmitDocument::from_parts(recorded.emit.code.clone(), recorded.links)
            .source_map(if is_ts { "module.tsx" } else { "module.jsx" }, root.source);
        (recorded.emit, Some(map))
    } else {
        (
            emit_dom_with_imports(&lowered, &facts, &emit_options, compat.dom_aliases)
                .map_err(|error| refusal(cstr!("render expression refused: {error:?}")))?,
            None,
        )
    };
    Ok(L2VdomEmit {
        code: emit.code,
        preamble: emit.preamble,
        map,
        imports: Some(crate::runtime_imports::RootDomRuntimeImports {
            runtime: emit.runtime,
            imports: emit.imports,
            preamble_imports_len: emit.sections.imports_len,
        }),
    })
}

pub(in crate::vdom) fn supported(region: &Region<'_>) -> bool {
    vize_l0::ensure_sufficient_stack(|| {
        region.ops.iter().all(|op| match op {
        Op::RenderExpr(host) | Op::RenderSlotProbeOnce(host) | Op::DefaultSlotValue(host) | Op::SlotObjectProperties(host) => host.regions.iter().all(|part| supported(&part.region)),
        Op::Element(element) => {
            if element.tag == "template" && super::has_slot_content(&element.bindings) {
                return super::slots::slot_template_is_supported_with(element, supported);
            }
            super::element_bindings_are_supported(element) && supported(&element.children)
        }
        Op::Component(component) => {
            !matches!(&component.callee, vize_l2::op::ComponentCallee::Asset(name) if super::component_name_needs_component_semantics(name))
                && component.bindings.iter().all(|binding| {
                    super::component_binding_is_supported(binding)
                        || matches!(binding, vize_l2::op::BindingOp::Bind(bind)
                            if matches!(bind.name, Some(vize_l2::op::DynamicName::Static("key")))
                                && bind.value.is_some() && bind.modifiers.is_empty())
                })
                && supported(&component.children)
        }
        Op::If(if_op) => super::control_flow::if_is_supported_with(if_op, supported),
        Op::For(for_op) => super::control_flow::for_is_supported_with(for_op, supported),
        other => super::op_is_supported(other),
    })
    })
}
