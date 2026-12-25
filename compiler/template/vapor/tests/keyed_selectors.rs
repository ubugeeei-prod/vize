//! Keyed selection effects retain row identity and match the rc.17 runtime.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "runtime oracle uses JSON process transport"
)]
use serde_json::json;
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use vize_carton::Allocator;
use vize_compiler_vapor::{VaporCompilerOptions, compile_vapor};

#[derive(Default)]
struct Helpers {
    selectors: usize,
    classes: usize,
    resets: usize,
}
impl<'a> oxc_ast_visit::Visit<'a> for Helpers {
    fn visit_call_expression(&mut self, call: &oxc_ast::ast::CallExpression<'a>) {
        use oxc_ast::ast::Expression;
        match &call.callee {
            Expression::Identifier(name) if name.name == "_createSelector" => self.selectors += 1,
            Expression::Identifier(name) if name.name == "_setClassName" => self.classes += 1,
            Expression::StaticMemberExpression(member) if member.property.name == "onReset" => {
                self.resets += 1
            }
            _ => {}
        }
        oxc_ast_visit::walk::walk_call_expression(self, call);
    }
}

#[test]
fn keyed_selectors_match_updates_resets_and_nonselector_controls() {
    let report = include_str!(
        "../../../../tests/_fixtures/differential/compiler/vapor-keyed-selectors/Layout.vue.txt"
    );
    let template = report
        .split_once("<template>")
        .expect("template")
        .1
        .split_once("</template>")
        .expect("template close")
        .0
        .trim();
    const ONCE_CONTROL: &str = r#"<section><i v-for="row of rows" :key="row.id" v-once :class="selected === row.id ? 'danger' : ''"/></section>"#;
    let sources = [
        (template, 1, 1),
        (
            r#"<table><tbody><tr v-for="row of rows" :key="row.id" :class="{ danger: row.id === selected }"></tr></tbody></table>"#,
            1,
            1,
        ),
        (
            r#"<table><tbody><tr v-for="row of rows" :key="row.id" :class="selected === row.id ? 'a' : ''" :title="active === row.id ? 'b' : ''"></tr></tbody></table>"#,
            2,
            1,
        ),
        (
            r#"<section><i v-for="row of rows" :class="selected === row.id ? 'danger' : ''"/></section>"#,
            0,
            1,
        ),
        (
            r#"<section><i v-for="row of rows" :key="row.id" :class="selected == row.id ? 'danger' : ''"/></section>"#,
            0,
            1,
        ),
        (
            r#"<section><i v-for="row of rows" :key="row.id" :class="selected === row.id ? row.label : ''"/></section>"#,
            0,
            0,
        ),
        (
            r#"<section><i v-for="row of rows" :key="row.id" :class="row.selected === row.id ? 'danger' : ''"/></section>"#,
            0,
            1,
        ),
        (
            r#"<section><i v-for="{ id } of rows" :key="id" :class="selected === id ? 'danger' : ''"/></section>"#,
            0,
            1,
        ),
        (ONCE_CONTROL, 0, 1),
        (
            r#"<section><input v-for="row of rows" :key="row.id" :class="selected === row.id ? 'danger' : ''" v-model="model"/></section>"#,
            0,
            1,
        ),
        (
            r#"<section><div v-for="group of groups" :key="group.id"><i v-for="row of group.rows" :key="row.id" :class="group.selected === row.id ? 'danger' : ''"/></div></section>"#,
            1,
            1,
        ),
    ];
    let mut cases = Vec::new();
    for retained in [false, true] {
        for (source, selectors, classes) in sources {
            let allocator = Allocator::new();
            let result = compile_vapor(
                &allocator,
                source,
                VaporCompilerOptions {
                    prefix_identifiers: true,
                    davinci_retained_lane: retained,
                    ..Default::default()
                },
            );
            assert_eq!(
                result.error_messages.len(),
                0,
                "{:?}",
                result.error_messages
            );
            let parsed = oxc_parser::Parser::new(
                allocator.as_oxc(),
                &result.code,
                oxc_span::SourceType::mjs(),
            )
            .parse();
            assert_eq!(parsed.diagnostics.len(), 0, "{:?}", parsed.diagnostics);
            let mut helpers = Helpers::default();
            oxc_ast_visit::Visit::visit_program(&mut helpers, &parsed.program);
            assert_eq!(
                (helpers.selectors, helpers.classes, helpers.resets),
                (selectors, classes, selectors),
                "{source}\n{}",
                result.code
            );
            cases.push(json!({"source":source,"code":result.code.as_str(), "rowUpdates": source != ONCE_CONTROL}));
        }
    }
    let script = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../tests/tooling/support/vapor-parity/keyed-selectors.ts");
    let mut child = Command::new("node")
        .arg(script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("runtime oracle");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(json!({"cases":cases}).to_string().as_bytes())
        .expect("compiled cases");
    let output = child.wait_with_output().expect("oracle exits");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let receipt: serde_json::Value = serde_json::from_slice(&output.stdout).expect("receipt");
    assert_eq!(receipt["cases"], 22);
}
