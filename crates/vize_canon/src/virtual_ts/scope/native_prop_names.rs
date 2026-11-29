//! Native attribute names are excess-checked when `vueCompilerOptions.target`
//! is omitted. A resolved Vue 3 target leaves ordinary names unchecked while
//! preserving strict checks owned by authored expectations.

use crate::{
    template_diagnostic_directives::{DirectivePolicy, TemplateDiagnosticDirectives},
    virtual_ts::{
        VizeMapping,
        expressions::{binds_dom_property, dom_property_key, push_dom_element_lookup},
        helpers::push_ts_string_literal,
    },
};
use vize_carton::{FxHashSet, append, is_native_tag};
use vize_croquis::script_parser::ScriptParses;
use vize_relief::{ExpressionNode, PropNode, RootNode, TemplateChildNode};

mod dom_lookup;
mod isolation;
use dom_lookup::{DomNameLookup, NameTarget};
use isolation::NameCheckChunks;

/// `moved` holds the expectation owners whose checks are emitted at their
/// splice point (`expect_owner_splices`) instead: a name check reads no
/// binding, so any position in the template body keeps its result.
pub(super) fn emit(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    root: &RootNode<'_>,
    offset: u32,
    (vue3_compiler_target, moved): (bool, &FxHashSet<(u32, u32)>),
    (summary, script, parses): (
        &vize_croquis::Croquis,
        Option<&str>,
        Option<&ScriptParses<'_>>,
    ),
) {
    let owner = (root, summary, script, parses);
    let expected_native_owners =
        if vue3_compiler_target && root.source.contains("@vue-expect-error") {
            TemplateDiagnosticDirectives::for_root(root, 0)
                .directives()
                .iter()
                .filter(|directive| directive.policy == DirectivePolicy::Expect)
                .flat_map(|directive| {
                    directive
                        .targets
                        .iter()
                        .map(|range| (range.start, range.end))
                })
                .collect()
        } else {
            FxHashSet::default()
        };
    let mut context = VisitContext {
        offset,
        vue3_compiler_target,
        expected_native_owners: &expected_native_owners,
        moved,
        dom_lookup: DomNameLookup::default(),
    };
    let mut chunks = NameCheckChunks::default();
    for child in &root.children {
        visit(ts, mappings, child, &mut context, &mut chunks, owner);
    }
    chunks.finish_run(ts);
}

struct VisitContext<'a> {
    offset: u32,
    vue3_compiler_target: bool,
    expected_native_owners: &'a FxHashSet<(usize, usize)>,
    moved: &'a FxHashSet<(u32, u32)>,
    dom_lookup: DomNameLookup,
}

type IsolationOwner<'a, 'template, 'script> = (
    &'a RootNode<'template>,
    &'a vize_croquis::Croquis,
    Option<&'a str>,
    Option<&'a ScriptParses<'script>>,
);

/// Only ordinary direct emission carries chunks. Relocated expectation owners
/// use the public helper unchanged and keep all their checks in one interval.
struct NameChunkContext<'a, 'template, 'script> {
    chunks: &'a mut NameCheckChunks,
    owner: IsolationOwner<'a, 'template, 'script>,
    dom_lookup: &'a mut DomNameLookup,
}

/// Whether `element` has its own attribute-name checks.
pub(super) fn checks_names(element: &vize_relief::ElementNode<'_>) -> bool {
    is_native_tag(element.tag) && !is_fragment(element)
}

fn is_fragment(element: &vize_relief::ElementNode<'_>) -> bool {
    element.tag == "template" && element.props.iter().any(|prop| {
        matches!(prop,
            PropNode::Directive(d) if matches!(d.name, "for" | "if" | "else-if" | "else" | "slot")
        )
    })
}

fn visit(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    child: &TemplateChildNode<'_>,
    context: &mut VisitContext<'_>,
    chunks: &mut NameCheckChunks,
    owner: IsolationOwner<'_, '_, '_>,
) {
    let TemplateChildNode::Element(element) = child else {
        return;
    };
    let offset = context.offset;
    let fragment = is_fragment(element);
    let slot_template = element
        .props
        .iter()
        .any(|prop| matches!(prop, PropNode::Directive(d) if d.name == "slot"));
    if fragment && !slot_template {
        chunks.finish_run(ts);
        emit_fragment_prop_names(ts, mappings, element, offset);
    }
    // Vue 3 accepts intrinsic names that `NativeElements` does not list.
    // An omitted target still excess-checks the name (TS2353 on the key).
    // An authored expectation asks for vue-tsc's strict name check on only its
    // owning element: a known name leaves it unused, while an unknown name
    // consumes it without rejecting permissive Vue 3 attributes elsewhere.
    // Assigning the name to `never` was TS2322 and anchored the binding note
    // on a neighboring attribute.
    let span = (element.loc.span.start, element.loc.span.end);
    let expected_owner = context
        .expected_native_owners
        .contains(&(span.0 as usize, span.1 as usize));
    if is_native_tag(element.tag)
        && !fragment
        && (!context.vue3_compiler_target || expected_owner)
        && (context.moved.is_empty() || !context.moved.contains(&span))
    {
        emit_element_names_inner(
            ts,
            mappings,
            element,
            offset,
            Some(NameChunkContext {
                chunks: &mut *chunks,
                owner,
                dom_lookup: &mut context.dom_lookup,
            }),
        );
    }
    for child in &element.children {
        visit(ts, mappings, child, context, chunks, owner);
    }
}

/// The name checks of one native element.
pub(super) fn emit_element_names(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    element: &vize_relief::ElementNode<'_>,
    offset: u32,
) {
    emit_element_names_inner(ts, mappings, element, offset, None);
}

fn emit_element_names_inner(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    element: &vize_relief::ElementNode<'_>,
    offset: u32,
    mut isolation: Option<NameChunkContext<'_, '_, '_>>,
) {
    for prop in &element.props {
        let (name, location) = match prop {
            PropNode::Attribute(attribute) => (attribute.name, &attribute.name_loc),
            PropNode::Directive(directive) if directive.name == "bind" => {
                let Some(ExpressionNode::Simple(argument)) = &directive.arg else {
                    continue;
                };
                if !argument.is_static {
                    continue;
                }
                if binds_dom_property(directive) {
                    let target = if let Some(context) = &mut isolation {
                        context.chunks.finish_run(ts);
                        context.dom_lookup.prepare(
                            ts,
                            context.owner,
                            (element.tag, element.ns, argument.loc.span.start),
                        )
                    } else {
                        NameTarget::Inline
                    };
                    emit_dom_property_name(
                        ts,
                        mappings,
                        element,
                        &dom_property_key(directive, argument.content),
                        &argument.loc,
                        offset,
                        target,
                    );
                    continue;
                }
                (argument.content, &argument.loc)
            }
            _ => continue,
        };
        // Vue accepts user data attributes independently of DOM typings.
        if name.starts_with("data-") {
            continue;
        }
        let (Ok(tag), Ok(key)) = (
            serde_json::to_string(element.tag),
            serde_json::to_string(name),
        ) else {
            continue;
        };
        if let Some(context) = &mut isolation {
            context.chunks.before_check(ts, mappings.len());
        }
        let partial = crate::virtual_ts::generated_names::lib("Partial");
        append!(
            *ts,
            "  const __vize_native_key_{}: {partial}<$NativeElement<{tag}>> = {{ ",
            location.span.start
        );
        let key_start = ts.len();
        ts.push_str(key.as_str());
        let key_end = ts.len();
        append!(
            *ts,
            ": undefined as never }};\n  void __vize_native_key_{};\n",
            location.span.start
        );
        mappings.push(VizeMapping {
            gen_range: key_start..key_end,
            src_range: (offset + location.span.start) as usize
                ..(offset + location.span.end) as usize,
            sub_spans: Vec::new(),
        });
        if let Some(context) = &mut isolation {
            context.chunks.after_check(ts, mappings, context.owner);
        }
    }
}

/// A `.prop` binding assigns a property of the mounted element, so its key is
/// excess-checked against the element's DOM interface (`HTMLVideoElement`
/// declares `srcObject`, which no attribute type lists). A tag the DOM
/// tag-name map does not list accepts any key.
fn emit_dom_property_name(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    element: &vize_relief::ElementNode<'_>,
    key: &str,
    location: &vize_relief::SourceLocation,
    offset: u32,
    target: NameTarget,
) {
    if let NameTarget::Reuse(id) = target {
        append!(*ts, "  __vize_native_key_{id} = {{ ");
    } else {
        let partial = crate::virtual_ts::generated_names::lib("Partial");
        let keyword = if matches!(target, NameTarget::Declare) {
            "let"
        } else {
            "const"
        };
        append!(
            *ts,
            "  {keyword} __vize_native_key_{}: {partial}<",
            location.span.start
        );
        if matches!(target, NameTarget::Inline) {
            push_dom_element_lookup(ts, element.tag, element.ns);
            ts.push_str("__E : { [key: string]: unknown })> = { ");
        } else {
            dom_lookup::push_reference(ts, element.tag, element.ns);
            ts.push_str("> = { ");
        }
    }
    let key_start = ts.len();
    push_ts_string_literal(ts, key);
    let key_end = ts.len();
    if matches!(target, NameTarget::Reuse(_)) {
        append!(
            *ts,
            ": undefined as never }}; // __vize_native_key_site_{}\n",
            location.span.start
        );
    } else {
        append!(
            *ts,
            ": undefined as never }};\n  void __vize_native_key_{};\n",
            location.span.start
        );
    }
    mappings.push(VizeMapping {
        gen_range: key_start..key_end,
        src_range: (offset + location.span.start) as usize..(offset + location.span.end) as usize,
        sub_spans: Vec::new(),
    });
}

/// A `<template v-if>` / `<template v-for>` renders no element, so a prop
/// bound on it (other than the reserved `key`) is dropped at runtime.
/// `vue-tsc` checks that props object against the `<template>` element's own
/// attributes, so an unknown name is an excess property (TS2353) on the
/// authored attribute name; a real `<template>` attribute passes.
fn emit_fragment_prop_names(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    element: &vize_relief::ElementNode<'_>,
    offset: u32,
) {
    for prop in &element.props {
        let (name, location) = match prop {
            PropNode::Attribute(attribute) => (attribute.name, &attribute.name_loc),
            PropNode::Directive(directive) if directive.name == "bind" => {
                let Some(ExpressionNode::Simple(argument)) = &directive.arg else {
                    continue;
                };
                if !argument.is_static {
                    continue;
                }
                (argument.content, &argument.loc)
            }
            _ => continue,
        };
        if matches!(name, "key" | "ref") || name.starts_with("data-") {
            continue;
        }
        let Ok(key) = serde_json::to_string(name) else {
            continue;
        };
        let partial = crate::virtual_ts::generated_names::lib("Partial");
        append!(
            *ts,
            "  const __vize_fragment_prop_{}: {partial}<$NativeElement<\"template\">> = {{ ",
            location.span.start
        );
        let key_start = ts.len();
        ts.push_str(key.as_str());
        let key_end = ts.len();
        append!(
            *ts,
            ": undefined as never }};\n  void __vize_fragment_prop_{};\n",
            location.span.start
        );
        mappings.push(VizeMapping {
            gen_range: key_start..key_end,
            src_range: (offset + location.span.start) as usize
                ..(offset + location.span.end) as usize,
            sub_spans: Vec::new(),
        });
    }
}
