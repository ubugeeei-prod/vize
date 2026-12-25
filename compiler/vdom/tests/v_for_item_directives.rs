//! A `v-for` item root keeps its runtime directives and stays patchable.
//!
//! Both lanes dropped `v-show`, native `v-model` and custom directives from
//! the sole element under `<template v-for>`, and stripped NEED_PATCH from the
//! plain vnode of a constant-range loop, so its directives, refs and vnode
//! hooks never saw an update. Vnode kinds, flags and directive entries follow
//! `@vue/compiler-dom` 3.5.45 (`mode: "module"`): a stable loop item is a
//! plain vnode with NEED_PATCH unless a custom directive on an element with
//! children requires the block.

use vize_compiler_vdom::{
    DomCompilerOptions, compile_template, compile_template_legacy_with_options,
};
use vize_shared_lib::Allocator;

const CASES: &[(&str, &str)] = &[
    (
        r#"<template v-for="i in list" :key="i"><p v-show="ok">b</p></template>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  return (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(list, (i) => {
    return _withDirectives((_openBlock(), _createElementBlock("p", {
      key: i
    }, "b")), [
      [_vShow, ok]
    ])
  }), 128 /* KEYED_FRAGMENT */))
}"#,
    ),
    (
        r#"<template v-for="i in list"><input v-model="m"></template>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  return (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(list, (i) => {
    return _withDirectives((_openBlock(), _createElementBlock("input", { "onUpdate:modelValue": $event => ((m) = $event) }, null, 8 /* PROPS */, ["onUpdate:modelValue"])), [
      [_vModelText, m]
    ])
  }), 256 /* UNKEYED_FRAGMENT */))
}"#,
    ),
    (
        r#"<template v-for="i in list" :key="i"><p v-example:arg.mod="i">t</p></template>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  const _directive_example = _resolveDirective("example")
  
  return (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(list, (i) => {
    return _withDirectives((_openBlock(), _createElementBlock("p", {
      key: i
    }, "t")), [
      [_directive_example, i, "arg", { mod: true }]
    ])
  }), 128 /* KEYED_FRAGMENT */))
}"#,
    ),
    (
        r#"<template v-for="i in 3"><p v-show="ok">d</p></template>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  return (_openBlock(), _createElementBlock(_Fragment, null, _renderList(3, (i) => {
    return _withDirectives(_createElementVNode("p", { }, "d", 512 /* NEED_PATCH */), [
      [_vShow, ok]
    ])
  }), 64 /* STABLE_FRAGMENT */))
}"#,
    ),
    (
        r#"<p v-for="i in 3" v-show="ok">e</p>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  return (_openBlock(), _createElementBlock(_Fragment, null, _renderList(3, (i) => {
    return _withDirectives(_createElementVNode("p", { }, "e", 512 /* NEED_PATCH */), [
      [_vShow, ok]
    ])
  }), 64 /* STABLE_FRAGMENT */))
}"#,
    ),
    (
        r#"<p v-for="i in 3" :key="i" v-example="n"></p>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  const _directive_example = _resolveDirective("example")
  
  return (_openBlock(), _createElementBlock(_Fragment, null, _renderList(3, (i) => {
    return _withDirectives(_createElementVNode("p", {
      key: i
    }, null, 512 /* NEED_PATCH */), [
      [_directive_example, n]
    ])
  }), 64 /* STABLE_FRAGMENT */))
}"#,
    ),
    (
        r#"<p v-for="i in 3" ref="items">r</p>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  return (_openBlock(), _createElementBlock(_Fragment, null, _renderList(3, (i) => {
    return _createElementVNode("p", { ref_for: true, ref: "items" }, "r", 512 /* NEED_PATCH */)
  }), 64 /* STABLE_FRAGMENT */))
}"#,
    ),
    (
        // A custom directive over children owns their block, so
        // `beforeUpdate` runs before the children patch.
        r#"<p v-for="i in 3" v-example="n">h</p>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  const _directive_example = _resolveDirective("example")
  
  return (_openBlock(), _createElementBlock(_Fragment, null, _renderList(3, (i) => {
    return _withDirectives((_openBlock(), _createElementBlock("p", { }, "h")), [
      [_directive_example, n]
    ])
  }), 64 /* STABLE_FRAGMENT */))
}"#,
    ),
    (
        r#"<p v-for="i in 3" @vue:before-update="hook"><b>{{ n }}</b></p>"#,
        r#"function render(_ctx, _cache, $props, $setup, $data, $options) {
  return (_openBlock(), _createElementBlock(_Fragment, null, _renderList(3, (i) => {
    return (_openBlock(), _createElementBlock("p", { onVnodeBeforeUpdate: hook }, [
      _createElementVNode("b", null, _toDisplayString(n), 1 /* TEXT */)
    ], 8 /* PROPS */, ["onVnodeBeforeUpdate"]))
  }), 64 /* STABLE_FRAGMENT */))
}"#,
    ),
];

#[test]
fn v_for_item_roots_keep_runtime_directives_and_need_patch_in_both_lanes() {
    for (source, expected) in CASES {
        let allocator = Allocator::new();
        let (_, errors, l2) = compile_template(&allocator, source);
        assert_eq!(errors.len(), 0, "{source}");
        let allocator = Allocator::new();
        let (_, errors, legacy) =
            compile_template_legacy_with_options(&allocator, source, DomCompilerOptions::default());
        assert_eq!(errors.len(), 0, "{source}");
        assert_eq!(l2.code.trim_end(), *expected, "L2: {source}");
        assert_eq!(legacy.code.trim_end(), *expected, "legacy: {source}");
    }
}
