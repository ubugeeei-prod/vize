//! Vue 2 pipe-filter emission pins for the L2 DOM backend.

#![expect(clippy::panic, reason = "tests assert by panicking")]
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "test fixtures and insta snapshots use std strings and format"
)]

use crate::support;

use support::with_transformed_caps;
use vize_compiler_emitter::targets::dom::artifact::{
    DomEmitOptions, emit_dom, emit_dom_source_with_caps, emit_dom_source_with_options,
};
use vize_ir_l1_to_l2::LegacyCaps;
use vize_shared_lib::Allocator;
use vize_shared_lib::config::VueVersion;

fn vue2() -> LegacyCaps {
    LegacyCaps::for_version(VueVersion::V2)
}

fn assembled(source: &str) -> String {
    with_transformed_caps(source, vue2(), |lowered, _folio, facts, _budget| {
        emit_dom(lowered, facts)
            .unwrap_or_else(|error| panic!("emit refused {source:?}: {error:?}"))
            .assembled()
            .to_string()
    })
}

fn assembled_prefixed(source: &str) -> String {
    let allocator = Allocator::new();
    emit_dom_source_with_options(
        &allocator,
        source,
        vue2(),
        &DomEmitOptions {
            prefix_identifiers: true,
            ..DomEmitOptions::DEFAULT
        },
    )
    .unwrap_or_else(|error| panic!("emit refused {source:?}: {error:?}"))
    .assembled()
    .to_string()
}

#[test]
fn vue2_resolves_filters_once_in_first_seen_order() {
    assert_eq!(
        assembled(
            "<div><span>{{ msg | cap | trim(arg) }}</span><span>{{ other | cap }}</span></div>"
        ),
        concat!(
            "const { resolveFilter: _resolveFilter, toDisplayString: _toDisplayString, ",
            "createElementVNode: _createElementVNode, openBlock: _openBlock, ",
            "createElementBlock: _createElementBlock } = Vue\n",
            "\n",
            "function render(_ctx, _cache, $props, $setup, $data, $options) {\n",
            "  const _filter_cap = _resolveFilter(\"cap\")\n",
            "  const _filter_trim = _resolveFilter(\"trim\")\n",
            "  \n",
            "  return (_openBlock(), _createElementBlock(\"div\", null, [\n",
            "    _createElementVNode(\"span\", null, ",
            "_toDisplayString(_filter_trim(_filter_cap(msg),arg)), 1 /* TEXT */),\n",
            "    _createElementVNode(\"span\", null, ",
            "_toDisplayString(_filter_cap(other)), 1 /* TEXT */)\n",
            "  ]))\n",
            "}"
        )
    );
}

#[test]
fn vue2_filter_names_use_the_shipped_asset_identifier_rule() {
    assert_eq!(
        assembled("<div>{{ x | foo-bar | $cash }}</div>"),
        concat!(
            "const { resolveFilter: _resolveFilter, toDisplayString: _toDisplayString, ",
            "openBlock: _openBlock, createElementBlock: _createElementBlock } = Vue\n",
            "\n",
            "function render(_ctx, _cache, $props, $setup, $data, $options) {\n",
            "  const _filter_foo_bar = _resolveFilter(\"foo-bar\")\n",
            "  const _filter_36cash = _resolveFilter(\"$cash\")\n",
            "  \n",
            "  return (_openBlock(), _createElementBlock(\"div\", null, ",
            "_toDisplayString(_filter_36cash(_filter_foo_bar(x))), 1 /* TEXT */))\n",
            "}"
        )
    );
}

#[test]
fn vue2_prefixed_filters_keep_generated_helpers_local() {
    assert_eq!(
        assembled_prefixed("<div>{{ msg | cap }}</div>"),
        concat!(
            "const { resolveFilter: _resolveFilter, toDisplayString: _toDisplayString, ",
            "openBlock: _openBlock, createElementBlock: _createElementBlock } = Vue\n",
            "\n",
            "function render(_ctx, _cache, $props, $setup, $data, $options) {\n",
            "  const _filter_cap = _resolveFilter(\"cap\")\n",
            "  \n",
            "  return (_openBlock(), _createElementBlock(\"div\", null, ",
            "_toDisplayString(_filter_cap(_ctx.msg)), 1 /* TEXT */))\n",
            "}"
        )
    );
}

#[test]
fn vue2_filter_inside_mixed_text_run_resolves_filter_asset() {
    assert_eq!(
        assembled_prefixed("<div>USD {{ price | money }}</div>"),
        concat!(
            "const { resolveFilter: _resolveFilter, toDisplayString: _toDisplayString, ",
            "openBlock: _openBlock, createElementBlock: _createElementBlock } = Vue\n",
            "\n",
            "function render(_ctx, _cache, $props, $setup, $data, $options) {\n",
            "  const _filter_money = _resolveFilter(\"money\")\n",
            "  \n",
            "  return (_openBlock(), _createElementBlock(\"div\", null, ",
            "\"USD \" + _toDisplayString(_filter_money(_ctx.price)), 1 /* TEXT */))\n",
            "}"
        )
    );
}

#[test]
fn vue3_pipe_expressions_do_not_resolve_filters() {
    let allocator = Allocator::new();
    let out = emit_dom_source_with_caps(&allocator, "<div>{{ msg | cap }}</div>", LegacyCaps::VUE3)
        .expect("emit")
        .assembled();
    assert_eq!(
        out.as_str(),
        "\
const { toDisplayString: _toDisplayString, openBlock: _openBlock, createElementBlock: _createElementBlock } = Vue

function render(_ctx, _cache, $props, $setup, $data, $options) {
  return (_openBlock(), _createElementBlock(\"div\", null, _toDisplayString(msg | cap), 1 /* TEXT */))
}"
    );
}
