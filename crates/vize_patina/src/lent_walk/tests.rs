//! Retained call references remain readable after the lending walk returns.
//! The Miri lane checks these references under the aliasing model.

use super::{LentNodes, walk_program};
use oxc_allocator::Allocator;
use oxc_ast::ast::CallExpression;
use oxc_parser::Parser;
use oxc_span::SourceType;

const SOURCE: &str = "const view = <main>{items.map((item) => <li key={item}>{format(item)}</li>)}<><b /></></main>;\nregister(defineComponent({}));\n";

#[derive(Default)]
struct Kept<'a> {
    calls: Vec<&'a CallExpression<'a>>,
}

impl<'a> LentNodes<'a> for Kept<'a> {
    fn call_expression(&mut self, call: &'a CallExpression<'a>) {
        self.calls.push(call);
    }
}

#[test]
fn a_whole_walk_lends_every_call_in_source_order() {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, SOURCE, SourceType::jsx()).parse();
    assert!(parsed.diagnostics.is_empty(), "the fixture parses");
    let program = parsed.program;
    let mut kept = Kept::default();
    walk_program(&mut kept, &program);
    // The kept references outlive the walk and still read the program.
    let callees: Vec<_> = kept.calls.iter().map(|call| call.callee_name()).collect();
    assert_eq!(
        callees,
        [
            Some("map"),
            Some("format"),
            Some("register"),
            Some("defineComponent")
        ]
    );
    let starts: Vec<_> = kept.calls.iter().map(|call| call.span.start).collect();
    assert!(starts.is_sorted());
}
