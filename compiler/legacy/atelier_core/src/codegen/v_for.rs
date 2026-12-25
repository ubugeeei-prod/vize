//! v-for generation functions.
//!
//! Generates code for v-for directives including the renderList callback,
//! fragment wrapping, and individual item rendering.

mod generate;
pub(crate) mod helpers;
mod item_props;
pub(crate) mod match_scope;
mod slot_outlet;
mod template_children;

use crate::steps::v_memo::{get_memo_exp, has_v_memo};
use crate::{ForNode, RuntimeHelper, TemplateChildNode};

use super::{
    children::generate_children, context::CodegenContext, expression::generate_expression,
};

use generate::generate_for_item;
use helpers::extract_for_params;
pub(crate) use helpers::{get_element_key, is_numeric_source};
use vize_shared_lib::String;
use vize_shared_lib::ToCompactString;

/// Generate for node
pub fn generate_for(ctx: &mut CodegenContext, for_node: &ForNode<'_>) {
    generate_for_inner(ctx, for_node, None)
}

pub(crate) fn generate_for_with_fragment_key(
    ctx: &mut CodegenContext,
    for_node: &ForNode<'_>,
    generate_key: &dyn Fn(&mut CodegenContext),
) {
    generate_for_inner(ctx, for_node, Some(generate_key))
}

fn generate_for_inner(
    ctx: &mut CodegenContext,
    for_node: &ForNode<'_>,
    generate_fragment_key: Option<&dyn Fn(&mut CodegenContext)>,
) {
    if for_node.parse_result.match_scope {
        match_scope::generate_match_scope(ctx, for_node, &match_scope::generate_scope_body);
        return;
    }
    ctx.use_helper(RuntimeHelper::OpenBlock);
    ctx.use_helper(RuntimeHelper::CreateElementBlock);
    ctx.use_helper(RuntimeHelper::Fragment);
    ctx.use_helper(RuntimeHelper::RenderList);

    // Determine if this is a numeric range (stable) or dynamic list
    let is_stable = is_numeric_source(&for_node.source);

    // Check if children have keys
    let has_key = for_node.children.iter().any(|child| {
        if let TemplateChildNode::Element(el) = child {
            !ctx.is_authored_call(el) && get_element_key(el).is_some()
        } else {
            false
        }
    });

    // Fragment type: 64 = STABLE, 128 = KEYED, 256 = UNKEYED
    let fragment_flag = if is_stable {
        64 // STABLE_FRAGMENT
    } else if has_key {
        128 // KEYED_FRAGMENT
    } else {
        256 // UNKEYED_FRAGMENT
    };

    ctx.push_mapped("(", for_node.loc.span.start);
    if !ctx.untracked_children {
        ctx.push_vnode_helper(RuntimeHelper::OpenBlock);
        ctx.push(if is_stable { "(), " } else { "(true), " });
    }
    ctx.push_vnode_helper(RuntimeHelper::CreateElementBlock);
    ctx.push("(");
    ctx.push(ctx.helper(RuntimeHelper::Fragment));
    if let Some(generate_key) = generate_fragment_key {
        ctx.push(", { key: ");
        generate_key(ctx);
        ctx.push(" }, ");
    } else {
        ctx.push(", null, ");
    }
    ctx.push(ctx.helper(RuntimeHelper::RenderList));
    ctx.push("(");
    generate_expression(ctx, &for_node.source);
    ctx.push(", (");

    // Collect callback parameter names for scope registration
    let mut callback_params: Vec<String> = Vec::new();

    // Value alias
    if let Some(value) = &for_node.value_alias {
        generate_expression(ctx, value);
        extract_for_params(value, &mut callback_params);
    } else {
        ctx.push("_item");
    }

    // Key alias
    if let Some(key) = &for_node.key_alias {
        ctx.push(", ");
        generate_expression(ctx, key);
        extract_for_params(key, &mut callback_params);
    }

    // Index alias
    if let Some(index) = &for_node.object_index_alias {
        ctx.push(", ");
        generate_expression(ctx, index);
        extract_for_params(index, &mut callback_params);
    }

    // Register callback params so they don't get _ctx. prefix
    ctx.add_slot_params(&callback_params);

    // Check if the single child has v-memo (v-for + v-memo optimization)
    let child_memo = match for_node.children.as_slice() {
        [child @ TemplateChildNode::Element(el)] if has_v_memo(el) => {
            get_memo_exp(el).map(|exp| (child, exp))
        }
        _ => None,
    };

    if let Some((memo_child, memo_exp)) = child_memo {
        // v-for + v-memo: special optimized pattern
        // Register withMemo helper (needed by Vue runtime even though we don't call it directly)
        ctx.use_helper(RuntimeHelper::WithMemo);

        // Extra parameters: __, ___, _cached
        // Add placeholder parameters to reach _cached position
        if for_node.key_alias.is_none() {
            ctx.push(", __");
        }
        if for_node.object_index_alias.is_none() {
            ctx.push(", ___");
        }
        ctx.push(", _cached) => {");
        ctx.indent();
        ctx.newline();

        // const _memo = ([deps])
        ctx.push("const _memo = (");
        generate_expression(ctx, memo_exp);
        ctx.push(")");
        ctx.newline();

        // if (_cached && _cached.el && [_cached.key === key &&] _isMemoSame(_cached, _memo)) return _cached
        ctx.use_helper(RuntimeHelper::IsMemoSame);
        let key_exp = if let TemplateChildNode::Element(el) = memo_child {
            get_element_key(el)
        } else {
            None
        };
        ctx.push("if (_cached && _cached.el && ");
        // The key comparison is only emitted when the item has an explicit key.
        if let Some(key) = key_exp {
            ctx.push("_cached.key === ");
            let needs_parens = !matches!(key, crate::ExpressionNode::Simple(simple)
                if simple.is_static || crate::steps::expression::is_event_handler_reference_node(simple));
            if needs_parens {
                ctx.push("(");
            }
            generate_expression(ctx, key);
            if needs_parens {
                ctx.push(")");
            }
            ctx.push(" && ");
        }
        ctx.push(ctx.helper(RuntimeHelper::IsMemoSame));
        ctx.push("(_cached, _memo)) return _cached");
        ctx.newline();

        // const _item = (element generation)
        ctx.push("const _item = ");

        // Set in_v_for flag
        let prev_in_v_for = ctx.in_v_for;
        ctx.in_v_for = true;

        // Skip v-memo in generate_for_item since we handle it here
        ctx.skip_v_memo = true;
        generate_for_item(ctx, memo_child, is_stable);
        ctx.skip_v_memo = false;

        ctx.in_v_for = prev_in_v_for;

        ctx.newline();
        ctx.push("_item.memo = _memo");
        ctx.newline();
        ctx.push("return _item");

        // Unregister callback params
        ctx.remove_slot_params(&callback_params);

        ctx.deindent();
        ctx.newline();

        // Close callback, add _cache and index args
        let cache_index = ctx.next_cache_index();
        let flag_name = match fragment_flag {
            64 => "STABLE_FRAGMENT",
            128 => "KEYED_FRAGMENT",
            256 => "UNKEYED_FRAGMENT",
            _ => "FRAGMENT",
        };
        ctx.push("}, _cache, ");
        ctx.push(&cache_index.to_compact_string());
        ctx.push("), ");
        ctx.push(&fragment_flag.to_compact_string());
        ctx.push(" /* ");
        ctx.push(flag_name);
        ctx.push(" */))");
    } else {
        // Standard v-for (no v-memo)
        ctx.push(") => {");
        ctx.indent();
        ctx.newline();
        ctx.push("return ");

        // Set in_v_for flag so slot stability is DYNAMIC inside v-for
        let prev_in_v_for = ctx.in_v_for;
        ctx.in_v_for = true;

        // Generate child as block (not regular node)
        if let [only] = for_node.children.as_slice() {
            generate_for_item(ctx, only, is_stable);
        } else {
            generate_children(ctx, &for_node.children);
        }

        // Restore in_v_for flag
        ctx.in_v_for = prev_in_v_for;

        // Unregister callback params
        ctx.remove_slot_params(&callback_params);

        ctx.deindent();
        ctx.newline();
        // Close with fragment flag
        let flag_name = match fragment_flag {
            64 => "STABLE_FRAGMENT",
            128 => "KEYED_FRAGMENT",
            256 => "UNKEYED_FRAGMENT",
            _ => "FRAGMENT",
        };
        ctx.push("}), ");
        ctx.push(&fragment_flag.to_compact_string());
        ctx.push(" /* ");
        ctx.push(flag_name);
        ctx.push(" */))");
    }
}

// Note: Directive skipping behavior (v-for with custom directives, :key handling)
// is tested via SFC snapshot tests in tests/fixtures/sfc/patches.pkl.
