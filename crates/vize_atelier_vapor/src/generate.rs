//! Vapor code generation.
//!
//! Generates JavaScript code from Vapor IR.
mod class_name;
mod component_assets;
mod context;
mod destructure;
mod effect_order;
mod entry;
mod expression;
mod expression_retained;
mod helpers;
mod names;
mod operations;
mod root_component;
mod root_key;
mod selectors;
mod setup;
pub(crate) mod spans;
mod transformed_root;

use crate::ir::{BlockIRNode, CreateComponentIRNode, NegativeBranch, OperationNode};
use vize_carton::{FxHashMap, FxHashSet, String, ToCompactString, ensure_sufficient_stack};

use context::GenerateContext;
pub use entry::{
    VaporGenerateExperimentalOptions, VaporGenerateOptions, VaporGenerateResult, generate_vapor,
    generate_vapor_with_options, generate_vapor_with_options_and_experimentals,
};
pub(crate) use entry::{generate_vapor_with_spans, generate_vapor_with_spans_and_runtime};
use operations::generate_operation;
use root_component::collect_single_root_returns;
pub(crate) use setup::escape_js_string_literal;
pub use transformed_root::generate_vapor_from_transformed_root;

fn block_has_template_refs(block: &BlockIRNode<'_>) -> bool {
    ensure_sufficient_stack(|| {
        block.operation.iter().any(operation_has_template_refs)
            || block
                .effect
                .iter()
                .any(|effect| effect.operations.iter().any(operation_has_template_refs))
    })
}

fn operation_has_template_refs(op: &OperationNode<'_>) -> bool {
    match op {
        OperationNode::SetTemplateRef(_) => true,
        OperationNode::If(if_node) => {
            block_has_template_refs(&if_node.positive)
                || if_node
                    .negative
                    .as_ref()
                    .is_some_and(negative_branch_has_template_refs)
        }
        OperationNode::For(for_node) => block_has_template_refs(&for_node.render),
        OperationNode::Key(node) => block_has_template_refs(&node.render),
        OperationNode::CreateComponent(component) => component
            .slots
            .iter()
            .any(|slot| slot.blocks().any(block_has_template_refs)),
        _ => false,
    }
}

fn negative_branch_has_template_refs(branch: &crate::ir::NegativeBranch<'_>) -> bool {
    match branch {
        crate::ir::NegativeBranch::Block(block) => block_has_template_refs(block),
        crate::ir::NegativeBranch::If(if_node) => {
            block_has_template_refs(&if_node.positive)
                || if_node
                    .negative
                    .as_ref()
                    .is_some_and(negative_branch_has_template_refs)
        }
    }
}

fn collect_custom_directives(block: &BlockIRNode<'_>) -> std::vec::Vec<String> {
    let mut directives = FxHashSet::default();
    collect_custom_directives_from_block(block, &mut directives);

    let mut directives: std::vec::Vec<_> = directives.into_iter().collect();
    directives.sort();
    directives
}

fn collect_custom_directives_from_block(
    block: &BlockIRNode<'_>,
    directives: &mut FxHashSet<String>,
) {
    for operation in block.operation.iter() {
        collect_custom_directives_from_operation(operation, directives);
    }

    for effect in block.effect.iter() {
        for operation in effect.operations.iter() {
            collect_custom_directives_from_operation(operation, directives);
        }
    }
}

fn collect_custom_directives_from_component(
    component: &CreateComponentIRNode<'_>,
    directives: &mut FxHashSet<String>,
) {
    for slot in component.slots.iter() {
        for block in slot.blocks() {
            collect_custom_directives_from_block(block, directives);
        }
    }
}

fn collect_custom_directives_from_negative_branch(
    branch: &NegativeBranch<'_>,
    directives: &mut FxHashSet<String>,
) {
    match branch {
        NegativeBranch::Block(block) => collect_custom_directives_from_block(block, directives),
        NegativeBranch::If(if_node) => {
            collect_custom_directives_from_block(&if_node.positive, directives);
            if let Some(negative) = &if_node.negative {
                collect_custom_directives_from_negative_branch(negative, directives);
            }
        }
    }
}

fn collect_custom_directives_from_operation(
    operation: &OperationNode<'_>,
    directives: &mut FxHashSet<String>,
) {
    match operation {
        OperationNode::Directive(directive) if !directive.builtin => {
            directives.insert(String::new(directive.name));
        }
        OperationNode::If(if_node) => {
            collect_custom_directives_from_block(&if_node.positive, directives);
            if let Some(negative) = &if_node.negative {
                collect_custom_directives_from_negative_branch(negative, directives);
            }
        }
        OperationNode::For(for_node) => {
            collect_custom_directives_from_block(&for_node.render, directives);
        }
        OperationNode::Key(node) => collect_custom_directives_from_block(&node.render, directives),
        OperationNode::CreateComponent(component) => {
            collect_custom_directives_from_component(component, directives);
        }
        _ => {}
    }
}

fn directive_resolution_ident(name: &str) -> String {
    let mut ident = String::with_capacity(name.len());
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            ident.push(ch);
        } else {
            ident.push('_');
        }
    }
    ident
}

/// Generate block
fn generate_block(
    ctx: &mut GenerateContext,
    block: &BlockIRNode<'_>,
    element_template_map: &FxHashMap<usize, usize>,
) {
    generate_block_with_selectors(ctx, block, element_template_map, &[]);
}

fn generate_block_with_selectors<'b, 'a>(
    ctx: &mut GenerateContext,
    block: &'b BlockIRNode<'a>,
    element_template_map: &FxHashMap<usize, usize>,
    selectors: &'b [selectors::Selector<'b, 'a>],
) {
    ensure_sufficient_stack(|| generate_block_guarded(ctx, block, element_template_map, selectors));
}

fn generate_block_guarded<'b, 'a>(
    ctx: &mut GenerateContext,
    block: &'b BlockIRNode<'a>,
    element_template_map: &FxHashMap<usize, usize>,
    selectors: &'b [selectors::Selector<'b, 'a>],
) {
    // Hydration advances through root nodes as they are created. Interleave
    // template instantiation with returned components, slots and control-flow
    // blocks in source order; creating every template first can make a later
    // DOM element consume an earlier component's server node.
    let root_ops: FxHashMap<usize, (usize, &OperationNode<'_>)> = block
        .operation
        .iter()
        .enumerate()
        .filter_map(|(index, op)| returned_root_operation_id(op).map(|id| (id, (index, op))))
        .collect();
    let mut generated_root_ops = FxHashSet::default();
    for element_id in block.returns.iter() {
        if let Some(&template_index) = element_template_map.get(element_id) {
            let mut line = String::with_capacity(32);
            line.push_str("const n");
            line.push_str(&element_id.to_compact_string());
            line.push_str(" = t");
            line.push_str(&template_index.to_compact_string());
            line.push_str("()");
            ctx.push_line(&line);
        } else if let Some(&(index, op)) = root_ops.get(element_id) {
            generate_operation(ctx, op, element_template_map);
            generated_root_ops.insert(index);
        }
    }

    // Generate ChildRef/NextRef operations first (before text refs, since text refs
    // may reference child nodes created by these operations). An inserted
    // element's own template is created here too, before its descendants'
    // refs; the insertion itself stays in operation order.
    for op in block.operation.iter() {
        match op {
            OperationNode::ChildRef(_) | OperationNode::NextRef(_) => {
                generate_operation(ctx, op, element_template_map);
            }
            OperationNode::InsertNode(insert) => {
                generate_inserted_templates(ctx, insert, element_template_map);
            }
            _ => {}
        }
    }

    // Generate text node references for any SetText operations in this block.
    // Skip _txt() for standalone text elements (interpolations with their own template)
    // since the element itself IS the text node.
    for op in block.operation.iter() {
        maybe_generate_text_ref(ctx, op);
    }
    for effect in block.effect.iter() {
        for op in effect.operations.iter() {
            maybe_generate_text_ref(ctx, op);
        }
    }

    // Generate remaining operations (skip ChildRef/NextRef already generated
    // above). The effects of elements that open before an inserted block run
    // before it; the rest share one effect after the operations.
    let mut effects = effect_order::EffectOrder::new(block, selectors);
    for (index, op) in block.operation.iter().enumerate() {
        if !generated_root_ops.contains(&index)
            && !matches!(op, OperationNode::ChildRef(_) | OperationNode::NextRef(_))
        {
            effects.before(ctx, op, element_template_map);
            generate_operation(ctx, op, element_template_map);
        }
    }
    effects.rest(ctx, element_template_map);

    // Generate return
    if !block.returns.is_empty() {
        let returns = block
            .returns
            .iter()
            .map(|r| {
                let owner = if ctx.returns_jsx_nodes && returns_jsx_nodes(block, *r) {
                    "x"
                } else {
                    "n"
                };
                [owner, &r.to_compact_string()].concat()
            })
            .collect::<Vec<_>>()
            .join(", ");

        if block.returns.len() == 1 {
            ctx.push_line(&["return ", &returns].concat());
        } else {
            ctx.push_line(&["return [", &returns, "]"].concat());
        }
    }
}

/// Whether the returned `id` is a JSX child run, whose `x` names its nodes.
#[cold]
fn returns_jsx_nodes(block: &BlockIRNode<'_>, id: usize) -> bool {
    block.operation.iter().any(|op| {
        matches!(op, OperationNode::SetJsxChildren(children)
            if children.returned && children.text.element == id)
    })
}

#[cold]
fn generate_inserted_templates(
    ctx: &mut GenerateContext,
    insert: &crate::ir::InsertNodeIRNode<'_>,
    element_template_map: &FxHashMap<usize, usize>,
) {
    for element_id in insert.elements.iter() {
        if let Some(&template_index) = element_template_map.get(element_id) {
            let mut line = String::with_capacity(32);
            line.push_str("const n");
            line.push_str(&element_id.to_compact_string());
            line.push_str(" = t");
            line.push_str(&template_index.to_compact_string());
            line.push_str("()");
            ctx.push_line(&line);
        }
    }
}

fn returned_root_operation_id(op: &OperationNode<'_>) -> Option<usize> {
    match op {
        OperationNode::CreateComponent(node) if node.parent.is_none() => Some(node.id),
        OperationNode::SlotOutlet(node) if node.parent.is_none() => Some(node.id),
        OperationNode::If(node) if node.parent.is_none() => Some(node.id),
        OperationNode::For(node) if node.parent.is_none() => Some(node.id),
        OperationNode::Key(node) if node.parent.is_none() => Some(node.id),
        _ => None,
    }
}

fn maybe_generate_text_ref(ctx: &mut GenerateContext, op: &OperationNode<'_>) {
    let set_text = match op {
        OperationNode::SetText(text) => text,
        OperationNode::SetJsxChildren(children) => &children.text,
        _ => return,
    };
    if !set_text.is_element
        && !ctx.standalone_text_elements.contains(&set_text.element)
        && !ctx.text_nodes.contains_key(&set_text.element)
    {
        ctx.use_helper("txt");
        let var_name = ctx.next_text_node(set_text.element);
        // Appended straight to the inlined output buffer: no line is built.
        ctx.push_indent();
        ctx.push("const ");
        ctx.push(&var_name);
        ctx.push(" = _txt(n");
        ctx.push(&set_text.element.to_compact_string());
        ctx.push(")\n");
    }
}

/// Collect root template indices from v-if branches (recursive for v-else-if chains)
fn collect_root_if_templates(
    if_node: &crate::ir::IfIRNode<'_>,
    element_template_map: &FxHashMap<usize, usize>,
    root_indices: &mut FxHashSet<usize>,
) {
    ensure_sufficient_stack(|| {
        collect_root_if_templates_guarded(if_node, element_template_map, root_indices);
    });
}

fn collect_root_if_templates_guarded(
    if_node: &crate::ir::IfIRNode<'_>,
    element_template_map: &FxHashMap<usize, usize>,
    root_indices: &mut FxHashSet<usize>,
) {
    // Only mark as root if the branch returns a single element
    if let [element_id] = if_node.positive.returns.as_slice()
        && let Some(&template_index) = element_template_map.get(element_id)
    {
        root_indices.insert(template_index);
    }
    // Handle negative branch
    if let Some(ref negative) = if_node.negative {
        match negative {
            crate::ir::NegativeBranch::Block(block) => {
                if let [element_id] = block.returns.as_slice()
                    && let Some(&template_index) = element_template_map.get(element_id)
                {
                    root_indices.insert(template_index);
                }
            }
            crate::ir::NegativeBranch::If(nested_if) => {
                collect_root_if_templates(nested_if, element_template_map, root_indices);
            }
        }
    }
}

#[cfg(test)]
mod tests;
