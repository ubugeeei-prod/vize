//! Proposed diagnostic only: no allocation or speed measurement in this program.
//! Compile identically as an untracked vize_l1_to_l2 example at each exact source.
use vize_l0::Allocator;
use vize_l0::pass::NoObserver;
use vize_l1::markup::parse;
use vize_l1_to_l2::lower;
use vize_l4::targets::dom::artifact::emit_dom;

fn main() {
    for path in std::env::args().skip(1) {
        let source = std::fs::read_to_string(&path).expect("read pinned fixture");
        let allocator = Allocator::new();
        let (tree, errors) = parse(&allocator, &source);
        let mut lowered = lower(&allocator, &tree, &errors);
        let facts = vize_l1_to_l2::pass::run_transform(&mut lowered, &mut NoObserver);
        let emitted = emit_dom(&lowered, &facts).expect("original bench fixture emits");
        let observation = serde_json::json!({
            "input_path": path,
            "parse_error_count": errors.len(),
            "lowering_diagnostic_count": lowered.diagnostics.len(),
            "op_count": lowered.op_count,
            "scope_count": lowered.artifact.scopes.len(),
            "preamble": emitted.preamble.as_str(),
            "code": emitted.code.as_str(),
        });
        println!("{}", serde_json::to_string(&observation).expect("serialize observation"));
    }
}
