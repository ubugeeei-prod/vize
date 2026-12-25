//! `createIf` and `createFor` carry the block shapes the Vapor runtime reads
//! while hydrating, as Vue's compiler encodes them.

use super::{VaporCompilerOptions, compile_vapor};
use vize_carton::{Allocator, String};

fn compile(source: &str, davinci_retained_lane: bool) -> String {
    let allocator = Allocator::new();
    let result = compile_vapor(
        &allocator,
        source,
        VaporCompilerOptions {
            prefix_identifiers: true,
            davinci_retained_lane,
            ..Default::default()
        },
    );
    assert!(
        result.error_messages.is_empty(),
        "{:?}",
        result.error_messages
    );
    result.code
}

#[test]
fn template_loop_rows_are_wrapped_fragments() {
    for source in [
        r#"<template v-for="i in l"><span>{{ i }}</span><b></b></template>"#,
        r#"<template v-for="i in l" :key="i"><span>a</span><b></b></template>"#,
        r#"<div><template v-for="i in l" :key="i">{{ i }}</template></div>"#,
    ] {
        for retained in [false, true] {
            let code = compile(source, retained);
            assert!(
                code.contains("WRAPPED_ROWS */)"),
                "{retained} {source}\n{code}"
            );
        }
    }
}

#[test]
fn element_loops_and_single_element_template_rows_are_not_wrapped() {
    for source in [
        r#"<li v-for="i in l" :key="i">{{ i }}</li>"#,
        r#"<template v-for="i in l" :key="i"><li>{{ i }}</li></template>"#,
    ] {
        for retained in [false, true] {
            let code = compile(source, retained);
            assert!(
                !code.contains("WRAPPED_ROWS"),
                "{retained} {source}\n{code}"
            );
            assert!(
                code.contains("8 /* IS_SINGLE_NODE */)"),
                "{retained} {source}\n{code}"
            );
        }
    }
}

#[test]
fn branch_shapes_follow_their_roots() {
    let cases = [
        (
            r#"<template v-if="a"><b></b><i></i></template><p v-else>c</p>"#,
            "6 /* TRUE_MULTI_ROOT, FALSE_SINGLE_ROOT */)",
        ),
        (
            r#"<template v-if="a">text</template>"#,
            "2 /* TRUE_MULTI_ROOT */)",
        ),
        (
            r#"<p v-if="a">a</p><p v-else-if="b">b</p>"#,
            "13 /* TRUE_SINGLE_ROOT, FALSE_ELSE_IF */)",
        ),
    ];
    for (source, flags) in cases {
        for retained in [false, true] {
            let code = compile(source, retained);
            assert!(code.contains(flags), "{retained} {source}\n{code}");
        }
    }
    for retained in [false, true] {
        let code = compile(r#"<p v-if="a">a</p>"#, retained);
        assert!(code.contains("})"), "{code}");
        assert!(
            !code.contains("/* TRUE_"),
            "the runtime default needs no flags\n{code}"
        );
    }
}

#[test]
fn a_conditional_loop_row_is_a_fragment_in_both_branches() {
    let source = r#"<template v-for="i in l"><div v-if="i.ok">{{ i }}</div></template>"#;
    for retained in [false, true] {
        let code = compile(source, retained);
        assert!(
            code.contains("10 /* TRUE_MULTI_ROOT, FALSE_MULTI_ROOT */)"),
            "{code}"
        );
        assert!(
            code.contains("80 /* IS_FRAGMENT, WRAPPED_ROWS */)"),
            "{code}"
        );
    }
}

#[test]
fn a_loop_that_is_its_parents_only_child_removes_fast() {
    for retained in [false, true] {
        let code = compile(
            r#"<ul><li v-for="i in l" :key="i">{{ i }}</li></ul>"#,
            retained,
        );
        assert!(
            code.contains("9 /* FAST_REMOVE, IS_SINGLE_NODE */)"),
            "{code}"
        );
        let code = compile(
            r#"<ul><li v-for="i in l" :key="i">{{ i }}</li><li>last</li></ul>"#,
            retained,
        );
        assert!(!code.contains("FAST_REMOVE"), "{code}");
    }
}

/// The emitted `render` function, which carries the whole `createIf` call.
fn render_fn(code: &str) -> &str {
    let (_, render) = code
        .split_once("export function render(_ctx) {\n")
        .expect("render function");
    render.trim_end()
}

#[test]
fn indexed_if_flattens_chains_and_restores_the_callback_protocol() {
    let chain = r#"<p v-if="a">a</p><p v-else-if="b">b</p>"#;
    let cases = [
        (
            chain,
            r#"  const n0 = _createIf(() => (_ctx.a) ? 0 : (_ctx.b) ? 1 : -3, _branch => {
    if (_branch === 0) {
      const n2 = t0()
      return n2
    }
    if (_branch === 1) {
      const n4 = t1()
      return n4
    }
  }, 10, 3)
  return n0
}"#,
        ),
        (
            r#"<p v-if="a">a</p><p v-else-if="b">b</p><p v-else>c</p>"#,
            r#"  const n0 = _createIf(() => (_ctx.a) ? 0 : (_ctx.b) ? 1 : 2, _branch => {
    if (_branch === 0) {
      const n2 = t0()
      return n2
    }
    if (_branch === 1) {
      const n4 = t1()
      return n4
    }
    if (_branch === 2) {
      const n7 = t2()
      return n7
    }
  }, 10, 7)
  return n0
}"#,
        ),
        (
            r#"<p v-if="a">a</p>"#,
            r#"  const n0 = _createIf(() => (_ctx.a), () => {
    const n2 = t0()
    return n2
  }, 0, 1)
  return n0
}"#,
        ),
        (
            r#"<template v-if="a"><b></b><i></i></template><p v-else>c</p>"#,
            r#"  const n0 = _createIf(() => (_ctx.a) ? 0 : 1, _branch => {
    if (_branch === 0) {
      const n2 = t0()
      const n3 = t1()
      return [n2, n3]
    }
    if (_branch === 1) {
      const n5 = t2()
      return n5
    }
  }, 10, 3, 1)
  return n0
}"#,
        ),
    ];
    for retained in [false, true] {
        for (source, expected) in cases {
            let code = crate::with_indexed_if(true, || compile(source, retained));
            assert_eq!(render_fn(&code), expected, "{retained} {source}");
        }
        assert_eq!(
            render_fn(&compile(chain, retained)),
            r#"  const n0 = _createIf(() => (_ctx.a), () => {
    const n2 = t0()
    return n2
  }, () => _createIf(() => (_ctx.b), () => {
    const n4 = t1()
    return n4
  }), 13 /* TRUE_SINGLE_ROOT, FALSE_ELSE_IF */)
  return n0
}"#,
            "{retained}"
        );
    }
}

#[test]
fn reported_chain_selects_each_branch_with_one_effect() {
    let source = include_str!(
        "../../../../tests/_fixtures/differential/compiler/vapor-indexed-if-14953/Layout.vue.txt"
    );
    let template = source
        .split_once("<template>")
        .expect("template")
        .1
        .split_once("</template>")
        .expect("template close")
        .0
        .trim();
    for retained in [false, true] {
        let code = crate::with_indexed_if(true, || compile(template, retained));
        assert_eq!(
            render_fn(&code),
            r#"  const n0 = t3()
  _setInsertionState(n0)
  const n1 = _createIf(() => (_ctx.isClaimed && _ctx.count > 0) ? 0 : (_ctx.count > 0) ? 1 : 2, _branch => {
    if (_branch === 0) {
      const n3 = t0()
      return n3
    }
    if (_branch === 1) {
      const n5 = t1()
      return n5
    }
    if (_branch === 2) {
      const n8 = t2()
      return n8
    }
  }, 10, 7)
  return n0
}"#,
            "{retained}"
        );
    }
}
