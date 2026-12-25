//! Definitions are handed over once each, the default export first, then in
//! walk order, and a rule can read every one while the walk lends it.

use super::{component_definition_spans, for_each_component_definition, static_property};
use oxc_allocator::Allocator;
use oxc_ast::ast::Expression;
use oxc_parser::Parser;
use oxc_span::SourceType;

const SOURCE: &str = "const Shared = { name: 'Shared' };
app.component('first', defineComponent({ name: 'First' }));
app.component('shared', Shared);
register(defineComponent(Shared));
export default defineComponent({ name: 'Root', components: { Inline: { name: 'Inline' } } });
";

fn names(source: &str) -> Vec<String> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::mjs()).parse();
    assert_eq!(parsed.diagnostics.len(), 0);
    let mut names = Vec::new();
    for_each_component_definition(&parsed.program, |options| {
        let name = match static_property(options, "name") {
            Some(Expression::StringLiteral(name)) => name.value.as_str(),
            _ => "?",
        };
        names.push(name.to_owned());
    });
    let spans = component_definition_spans(&parsed.program);
    assert_eq!(spans.len(), names.len());
    names
}

#[test]
fn definitions_come_once_each_export_first_then_in_walk_order() {
    assert_eq!(names(SOURCE), ["Root", "First", "Shared"]);
}
