//! Public Vapor codegen entrypoints.

use std::fmt::Write;

use crate::ir::{OperationNode, RootIRNode};
use vize_atelier_core::{Namespace, codegen::document::EmitDocument, options::BindingMetadata};
use vize_carton::{FxHashSet, String, cstr};

use super::context::GenerateContext;
use super::root_key::collect_root_key_templates;
use super::setup::generate_imports;
use super::spans::{TEMPLATE_ESCAPES, VaporSourceSpans};
use super::{
    block_has_template_refs, collect_custom_directives, collect_root_if_templates,
    collect_single_root_returns, directive_resolution_ident, generate_block,
};

/// Vapor code generation result
pub struct VaporGenerateResult {
    /// Generated code, or empty when a template expression does not parse.
    pub code: String,
    /// Static templates
    pub templates: Vec<String>,
    /// Source Map v3 JSON for the generated render code.
    pub map: Option<String>,
}

/// Options for Vapor code generation.
#[derive(Debug, Clone, Copy, Default)]
pub struct VaporGenerateOptions {
    /// JSX closure mode: the render code runs inside the authoring component
    /// function, so free identifiers stay bare instead of `_ctx.`-prefixed.
    pub jsx_closure: bool,
}

/// Experimental Vapor codegen options kept separate from
/// [`VaporGenerateOptions`] so existing Rust option literals remain
/// source-compatible.
#[derive(Debug, Clone, Copy, Default)]
pub struct VaporGenerateExperimentalOptions<'a> {
    /// Normalize intrinsic JSX child values while lowering a host-supplied root.
    /// Already-lowered IR carries explicit operation kinds. Closure identifier
    /// resolution alone retains the caller's existing template semantics.
    pub jsx_children: bool,
    /// Current SFC component name for experimental `<Self>` resolution.
    pub component_name: Option<&'a str>,
    /// Treat the reserved `<Self>` tag as a reference to the current SFC.
    pub self_component: bool,
    /// Generate a Source Map v3 document for Vapor render code.
    pub source_map: bool,
    /// Filename recorded in the Source Map v3 `file` and `sources` fields.
    pub source_map_filename: Option<&'a str>,
    /// Prefer the separate setup-state argument for setup calls in handlers.
    #[doc(hidden)]
    pub setup_handler_receiver: bool,
}

/// Generate Vapor code from IR
pub fn generate_vapor(
    ir: &RootIRNode<'_>,
    binding_metadata: Option<&BindingMetadata>,
) -> VaporGenerateResult {
    generate_vapor_with_options(ir, binding_metadata, VaporGenerateOptions::default())
}

/// Generate Vapor code from IR with explicit [`VaporGenerateOptions`].
pub fn generate_vapor_with_options(
    ir: &RootIRNode<'_>,
    binding_metadata: Option<&BindingMetadata>,
    options: VaporGenerateOptions,
) -> VaporGenerateResult {
    generate_vapor_with_options_and_experimentals(
        ir,
        binding_metadata,
        options,
        VaporGenerateExperimentalOptions::default(),
    )
}

/// Generate Vapor code from IR with explicit [`VaporGenerateOptions`] and
/// opt-in experimental context.
#[doc(hidden)]
pub fn generate_vapor_with_options_and_experimentals(
    ir: &RootIRNode<'_>,
    binding_metadata: Option<&BindingMetadata>,
    options: VaporGenerateOptions,
    experimental_options: VaporGenerateExperimentalOptions<'_>,
) -> VaporGenerateResult {
    super::generate_vapor_with_spans(ir, binding_metadata, options, experimental_options, None)
}

/// Generate Vapor code, taking the authored anchors a map-requesting compile
/// collected beyond the IR (Davinci P3-9). Without them, a requested map
/// still carries the render entry and every IR expression's anchors.
pub(crate) fn generate_vapor_with_spans(
    ir: &RootIRNode<'_>,
    binding_metadata: Option<&BindingMetadata>,
    options: VaporGenerateOptions,
    experimental_options: VaporGenerateExperimentalOptions<'_>,
    spans: Option<&VaporSourceSpans>,
) -> VaporGenerateResult {
    generate_vapor_with_spans_and_runtime(
        ir,
        binding_metadata,
        options,
        experimental_options,
        spans,
        "vue",
        false,
    )
}

/// Append `index` in decimal, without the formatting machinery.
fn push_index(out: &mut EmitDocument, index: usize) {
    if index >= 10 {
        push_index(out, index / 10);
    }
    out.push_char(char::from(b'0' + (index % 10) as u8));
}

/// `is_ts`: the IR's authored expressions may contain TypeScript.
pub(crate) fn generate_vapor_with_spans_and_runtime(
    ir: &RootIRNode<'_>,
    binding_metadata: Option<&BindingMetadata>,
    options: VaporGenerateOptions,
    experimental_options: VaporGenerateExperimentalOptions<'_>,
    spans: Option<&VaporSourceSpans>,
    runtime_module_name: &str,
    is_ts: bool,
) -> VaporGenerateResult {
    let ir_only =
        (spans.is_none() && experimental_options.source_map).then(VaporSourceSpans::default);
    let spans = spans.or(ir_only.as_ref());
    let mut ctx = GenerateContext::new(
        &ir.element_template_map,
        &ir.standalone_text_elements,
        binding_metadata,
        ir.source,
    );
    ctx.templates = &ir.templates;
    ctx.jsx_closure = options.jsx_closure;
    ctx.setup_handler_receiver = (experimental_options.setup_handler_receiver && !ctx.jsx_closure)
        .then(|| setup_handler_receiver_name(binding_metadata));
    ctx.is_ts = is_ts;
    ctx.component_name = experimental_options.component_name;
    ctx.experimental_self_component = experimental_options.self_component;
    ctx.spans = spans;
    if spans.is_some() {
        ctx.out = EmitDocument::with_capacity(4096, true);
    }

    if !ir.templates.is_empty() {
        ctx.use_helper("template");
    }

    let mut root_template_indices: FxHashSet<usize> = FxHashSet::default();
    if let [element_id] = ir.block.returns.as_slice() {
        if let Some(&template_index) = ir.element_template_map.get(element_id) {
            root_template_indices.insert(template_index);
        } else {
            collect_root_key_templates(
                &ir.block,
                &ir.element_template_map,
                &mut root_template_indices,
            );
        }
    }
    for op in ir.block.operation.iter() {
        if let OperationNode::If(if_node) = op {
            collect_root_if_templates(
                if_node,
                &ir.element_template_map,
                &mut root_template_indices,
            );
        }
    }

    // Only the render's single root component inherits the owner's fallthrough attrs.
    collect_single_root_returns(&ir.block, &mut ctx.root_components);

    // Template strings keep the links lowering gave them through escaping.
    let mut template_code = EmitDocument::new(spans.is_some());
    for (i, template) in ir.templates.iter().enumerate() {
        let links = spans
            .and_then(|spans| spans.templates.get(&i))
            .map_or(&[][..], std::vec::Vec::as_slice);
        template_code.push_str("const t");
        push_index(&mut template_code, i);
        template_code.push_str(" = _template(\"");
        template_code.push_escaped_text(template, links, &TEMPLATE_ESCAPES);
        let root = root_template_indices.contains(&i);
        // `template(html, root, ns)` parses a non-HTML template inside an
        // `<svg>`/`<math>` wrapper; without it an SVG fragment split into its
        // own template (a `v-if` branch, a `v-for` item) becomes HTML elements.
        match ir
            .template_namespaces
            .get(i)
            .copied()
            .unwrap_or(Namespace::Html)
        {
            Namespace::Html if root => template_code.push_str("\", true)\n"),
            Namespace::Html => template_code.push_str("\")\n"),
            namespace => template_code.push_str(&cstr!("\", {root}, {})\n", namespace as u8)),
        }
    }

    ctx.indent();

    if block_has_template_refs(&ir.block) {
        ctx.use_helper("createTemplateRefSetter");
        // Only a `<script setup>` returns the SFC's binding-aware setter; reading
        // it elsewhere warns in development that `_ctx` lacks the property. A
        // JSX closure render has no `_ctx` at all: its refs are closure values.
        if !ctx.jsx_closure
            && ctx
                .binding_metadata
                .is_some_and(|bindings| bindings.is_script_setup)
        {
            ctx.push_line(
                "const _setRef = _ctx.vaporTemplateRefSetter || _createTemplateRefSetter()",
            );
        } else {
            ctx.push_line("const _setRef = _createTemplateRefSetter()");
        }
    }

    for tag in super::component_assets::hoisted(&ir.block) {
        if !ctx.is_component_resolved(tag) {
            let var = super::operations::component_resolution_var(tag);
            super::operations::emit_component_resolution(&mut ctx, var.as_str(), tag);
            ctx.mark_component_resolved(tag);
        }
    }

    let custom_directives = collect_custom_directives(&ir.block);
    if !custom_directives.is_empty() {
        for directive in custom_directives {
            let binding = ctx
                .resolve_directive_binding_expr(&directive)
                .unwrap_or_else(|| {
                    ctx.use_helper("resolveDirective");
                    vize_carton::cstr!(
                        "_resolveDirective(\"{}\")",
                        super::escape_js_string_literal(directive.as_str())
                    )
                });
            ctx.push_line(&vize_carton::cstr!(
                "const _directive_{} = {}",
                directive_resolution_ident(directive.as_str()),
                binding
            ));
        }
    }

    generate_block(&mut ctx, &ir.block, &ir.element_template_map);
    ctx.deindent();
    ctx.push_line("}");

    let mut delegate_code = String::default();
    if !ctx.delegate_events.is_empty() {
        ctx.use_helper("delegateEvents");
        let mut events: Vec<_> = ctx.delegate_events.iter().collect();
        events.sort();
        for event in events {
            writeln!(delegate_code, "_delegateEvents(\"{}\")", event).ok();
        }
    }

    let imports = generate_imports(&ctx, runtime_module_name);
    let signature = if let Some(receiver) = ctx
        .setup_handler_receiver
        .as_deref()
        .filter(|_| ctx.uses_setup_handler_receiver.get())
    {
        // Vue Vapor before 3.6.0-rc.19 passed only the first five arguments.
        cstr!("export function render(_ctx, $props, $emit, $attrs, $slots, {receiver} = _ctx) {{")
    } else {
        String::new("export function render(_ctx) {")
    };
    let capacity = imports.len()
        + template_code.len()
        + delegate_code.len()
        + signature.len()
        + ctx.out.len()
        + 2;
    let mut document = EmitDocument::with_capacity(capacity, spans.is_some());
    document.push_str(&imports);
    if ctx.jsx_children {
        document.push_str(super::operations::jsx_children::RUNTIME);
        document.push_str(super::operations::jsx_children::runtime_end(
            ctx.returns_jsx_nodes,
        ));
    }
    document.push_spanned(&template_code);
    if !delegate_code.is_empty() {
        document.push_str(&delegate_code);
    }
    if !document.is_empty() {
        document.push_char('\n');
    }
    document.push_spanned(&ctx.spanned_at(&signature, spans.map(|s| s.root)));
    document.push_char('\n');
    document.push_spanned(&ctx.out);

    // JSX was parsed before it reached this stage, so only a template can hold
    // text that is no expression, and no module can hold that text.
    let (code, map) = if ctx.invalid_expression.get() && !ctx.jsx_closure {
        (String::default(), None)
    } else {
        let map = spans.map(|_| {
            let filename = experimental_options
                .source_map_filename
                .unwrap_or("template.vue");
            document.source_map(filename, ir.source)
        });
        (document.into_string(), map)
    };
    VaporGenerateResult {
        code,
        templates: ir.templates.iter().map(|t| String::new(t)).collect(),
        map,
    }
}

/// Avoid shadowing authored names when adding the raw setup-state parameter.
fn setup_handler_receiver_name(bindings: Option<&BindingMetadata>) -> String {
    let mut name = String::new("$setup");
    while bindings.is_some_and(|metadata| metadata.bindings.contains_key(name.as_str())) {
        name.push('_');
    }
    name
}
