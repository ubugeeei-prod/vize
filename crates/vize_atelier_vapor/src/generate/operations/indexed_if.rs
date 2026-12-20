//! Vue 3.6.0-rc.20 evaluates an entire chain in one effect. A standalone
//! condition still returns its authored value, including non-boolean values.

use std::fmt::Write as _;

use crate::ir::{BlockIRNode, IfIRNode, NegativeBranch};
use vize_atelier_core::codegen::document::EmitDocument;
use vize_carton::{FxHashMap, SmallVec, ToCompactString};

use super::{
    super::{context::GenerateContext, generate_block},
    block_shape::{MULTI_ROOT, shape},
    insertion::emit_insertion_state,
};

const ONCE: usize = 1;
const CHAIN: usize = 2;
const SLOT_ROOT: usize = 4;

pub(super) fn generate(
    ctx: &mut GenerateContext,
    first: &IfIRNode<'_>,
    templates: &FxHashMap<usize, usize>,
) {
    ctx.use_helper("createIf");
    emit_insertion_state(ctx, first.parent, first.anchor);
    let mut head = EmitDocument::plain(&["const n", &first.id.to_compact_string(), " = "].concat());
    let mut blocks = SmallVec::<[(&BlockIRNode<'_>, Option<u32>); 3]>::new();
    let mut flags = if first.once { ONCE } else { 0 };
    if ctx.transition_slot && first.parent.is_none() {
        flags |= SLOT_ROOT;
    }
    let chain = first.negative.is_some();
    let mut param = vize_carton::String::from("_branch");
    if chain {
        flags |= CHAIN;
        head.push_spanned(&ctx.spanned_at("_createIf(() => ", ctx.unit_of(&first.condition)));
        let mut node = first;
        loop {
            if node.condition.is_static {
                head.push_str(&["\"", node.condition.content, "\""].concat());
            } else {
                head.push_str("(");
                head.push_spanned(&ctx.spanned_expression_node(&node.condition));
                head.push_str(")");
            }
            head.push_str(" ? ");
            head.push_str(&blocks.len().to_compact_string());
            head.push_str(" : ");
            blocks.push((&node.positive, ctx.unit_of(&node.condition)));
            match &node.negative {
                Some(NegativeBranch::If(next)) => node = next,
                Some(NegativeBranch::Block(block)) => {
                    head.push_str(&blocks.len().to_compact_string());
                    blocks.push((block, ctx.else_unit_of(&node.condition)));
                    break;
                }
                None => {
                    // Hydration recovers the empty branch index with ~selected.
                    head.push_str(&(-(blocks.len() as i64) - 1).to_compact_string());
                    break;
                }
            }
        }
        if !first.once {
            flags |= (crate::if_protocol::reserve_keys(blocks.len()) + 1) << 3;
        }
        while ctx.source.contains(param.as_str()) {
            param.push('_');
        }
        head.push_str(", ");
        head.push_str(&param);
        head.push_str(" => {");
    } else {
        head.push_spanned(&ctx.if_head(first));
        blocks.push((&first.positive, None));
    }
    ctx.push_line_spanned(&head);
    let transition = core::mem::replace(&mut ctx.transition_slot, false);
    let fragment = core::mem::replace(&mut ctx.is_fragment, true);
    let row = ctx.loop_row_ifs.contains(&first.id);
    let mut multi_root = SmallVec::<[u32; 1]>::new();
    let mut no_scope = SmallVec::<[u32; 1]>::new();

    ctx.indent();
    for (i, (block, source)) in blocks.iter().enumerate() {
        push_bit(
            &mut multi_root,
            i,
            row || shape(ctx, block, templates) == MULTI_ROOT,
        );
        // Only elide a branch scope when all it does is clone static templates.
        push_bit(
            &mut no_scope,
            i,
            block.operation.is_empty() && block.effect.is_empty(),
        );
        if chain {
            let start = ctx.spanned_at(
                &["if (", &param, " === ", &i.to_compact_string(), ") {"].concat(),
                *source,
            );
            ctx.push_line_spanned(&start);
            ctx.indent();
        }
        ctx.push_component_scope();
        generate_block(ctx, block, templates);
        if block.returns.is_empty() {
            ctx.push_line("return []");
        }
        ctx.pop_component_scope();
        if chain {
            ctx.deindent();
            ctx.push_line("}");
        }
    }
    ctx.deindent();
    ctx.transition_slot = transition;
    ctx.is_fragment = fragment;
    ctx.push_indent();
    let _ = write!(ctx, "}}, {flags}");
    let multi = multi_root.iter().any(|&word| word != 0);
    if multi || no_scope.iter().any(|&word| word != 0) {
        push_mask(ctx, &no_scope);
    }
    if multi {
        push_mask(ctx, &multi_root);
    }
    ctx.push(")\n");
}

fn push_bit(words: &mut SmallVec<[u32; 1]>, index: usize, set: bool) {
    if index.is_multiple_of(32) {
        words.push(0);
    }
    if let Some(last) = words.last_mut() {
        *last |= u32::from(set) << (index % 32);
    }
}

/// The runtime accepts a scalar for up to 32 branches and an array thereafter.
fn push_mask(ctx: &mut GenerateContext, words: &[u32]) {
    if let [word] = words {
        let _ = write!(ctx, ", {word}");
    } else {
        let _ = write!(ctx, ", {words:?}");
    }
}
