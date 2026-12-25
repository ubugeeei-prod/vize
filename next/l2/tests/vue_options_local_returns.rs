//! Function-local return names must never acquire same-spelled module facts.

#[expect(
    dead_code,
    reason = "these cases need Options facts, not setup corpus facts"
)]
mod support {
    pub mod vue_options;
    pub mod vue_setup;
}

use serde::Deserialize;
use vize_ir_l2::framework::vue::{ComponentShape, OptionMember, OptionMemberKind};
use vize_shared_lib::{Span, String, cstr};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    script: String,
    native_keys: Vec<String>,
}

#[derive(Deserialize)]
struct Cases {
    cases: Vec<Case>,
}

#[test]
fn returned_names_use_their_actual_function_declarations() {
    let pack: Cases = serde_json::from_str(include_str!("fixtures/vue_options_local_returns.json"))
        .expect("return-scope cases");
    assert_eq!(pack.cases.len(), 36);
    for case in pack.cases {
        // Nonzero original coordinates and multibyte source precede the script.
        let source = cstr!("<!-- 日本 -->\r\n<script>{}</script>", case.script);
        let (_, _, facts) = support::vue_options::observe(&source).expect("authored script");
        let facts = facts.expect("complete Options observation");
        let component = facts.component().expect("declared component");
        assert_eq!(component.shape, ComponentShape::Options, "{}", case.id);
        assert!(component.escaped.is_empty(), "{}", case.id);
        let start =
            source.find("export default {").expect("options object") + "export default ".len();
        let end = source.rfind("</script>").expect("script end");
        let owner = Span::new(start as u32, end as u32);
        assert_eq!(component.declaration, owner, "{}", case.id);
        let expected = case
            .native_keys
            .iter()
            .map(|name| {
                let script_at = source.find("<script>").expect("script open") + "<script>".len();
                let start = script_at
                    + case
                        .script
                        .find(name.as_str())
                        .expect("independent authored key");
                let key = Span::new(start as u32, (start + name.len()) as u32);
                OptionMember {
                    kind: OptionMemberKind::Data,
                    name: key,
                    key,
                    owner,
                }
            })
            .collect::<Vec<_>>();
        assert_eq!(component.members, expected, "{}", case.id);
    }
}

#[test]
fn deep_authored_function_scopes_survive_a_small_observer_stack() {
    std::thread::Builder::new()
        .stack_size(128 * 1024)
        .spawn(|| {
            use vize_shared_lib::{Allocator, Lang, SourceRoot, recursion::with_stack_for_script};
            use vize_ir_l1::embed::{
                EmbedSource,
                syntax::{ProgramOptions, parse_program_once},
            };
            use vize_ir_l2::framework::vue::OptionsObserver;
            use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};

            for (hoisted, branching) in [(false, false), (true, false), (false, true), (true, true)] {
                let declaration = if hoisted {
                    "var state = { nestedOnly: 2 };"
                } else {
                    "const unrelated = 2;"
                };
                let source = cstr!(
                    "const state = {{ moduleOnly: 1 }}; export default {{ data() {{ {}{}{} return state }} }}",
                    (if branching { "{;" } else { "{" }).repeat(2048),
                    declaration,
                    "}".repeat(2048),
                );
                let arena = Allocator::default();
                let span = Span::new(0, u32::try_from(source.len()).unwrap());
                // Grow only the parser's stack. The actual observer below
                // runs on the 128 KiB caller and needs its own recursion guard.
                let syntax = with_stack_for_script(source.len(), || {
                    parse_program_once(
                        &arena,
                        EmbedSource::authored(&source, span).unwrap(),
                        ProgramOptions::module(Lang::Js),
                    )
                });
                let input = ProgramInput::checked(
                    syntax.admitted_program().expect("deep authored Program"),
                    SourceRoot::new(&source).unwrap().whole_block(),
                    0,
                )
                .unwrap();
                let mut observer = OptionsObserver::new();
                L2IrProducer::new(&arena, &source)
                    .unwrap()
                    .program_observed(input, ProgramScope::Nested, &mut observer)
                    .unwrap();
                let facts = observer.finish().unwrap();
                let component = facts.component().unwrap();
                let expected = if hoisted {
                    Vec::new()
                } else {
                    let start = source.find("moduleOnly").unwrap();
                    let key = Span::new(start as u32, (start + "moduleOnly".len()) as u32);
                    vec![OptionMember {
                        kind: OptionMemberKind::Data,
                        name: key,
                        key,
                        owner: component.declaration,
                    }]
                };
                assert_eq!(component.members, expected);
                assert!(component.escaped.is_empty());
            }
        })
        .expect("small-stack observer thread")
        .join()
        .expect("deep original scope observation");
}

#[test]
fn deep_authored_binding_patterns_survive_a_small_observer_stack() {
    let array = cstr!("{}state{}", "[".repeat(2048), "]".repeat(2048));
    let object = cstr!("{}state{}", "{ item: ".repeat(2048), " }".repeat(2048));
    let rest = cstr!("{}...state{}", "[".repeat(2048), "]".repeat(2048));
    let mut array_branches = cstr!("state");
    let mut object_branches = cstr!("state");
    for index in 0..2048 {
        array_branches = cstr!("[other{index}, {array_branches}]");
        object_branches = cstr!("{{ left: other{index}, child: {object_branches} }}");
    }
    let script = |params: &str, body: &str| {
        cstr!(
            "const state = {{ moduleOnly: 1 }}; export default {{ data({params}) {{ {body} return state }} }}"
        )
    };
    let cases = vec![
        ("array parameter", script(&array, ""), true),
        ("object parameter", script(&object, ""), true),
        ("rest parameter", script(&cstr!("...{array}"), ""), true),
        ("nested rest parameter", script(&rest, ""), true),
        (
            "branching array parameter",
            script(&array_branches, ""),
            true,
        ),
        (
            "branching object parameter",
            script(&object_branches, ""),
            true,
        ),
        ("array var", script("", &cstr!("var {array} = [];")), true),
        (
            "object var",
            script("", &cstr!("var {object} = {{}};")),
            true,
        ),
        ("rest var", script("", &cstr!("var {rest} = [];")), true),
        (
            "nested var",
            script("", &cstr!("{{ var {array} = []; }}")),
            true,
        ),
        ("default reads module", script("other = state", ""), false),
        (
            "computed key reads module",
            script("", "var { [state]: other } = {};"),
            false,
        ),
    ];
    std::thread::Builder::new()
        .stack_size(128 * 1024)
        .spawn(move || {
            use vize_ir_l1::embed::{
                EmbedSource,
                syntax::{ProgramOptions, parse_program_once},
            };
            use vize_ir_l2::framework::vue::OptionsObserver;
            use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};
            use vize_shared_lib::{Allocator, Lang, SourceRoot, recursion::with_stack_for_script};

            for (id, source, shadows) in cases {
                let arena = Allocator::default();
                let span = Span::new(0, u32::try_from(source.len()).unwrap());
                let syntax = with_stack_for_script(source.len(), || {
                    parse_program_once(
                        &arena,
                        EmbedSource::authored(&source, span).unwrap(),
                        ProgramOptions::module(Lang::Js),
                    )
                });
                let input = ProgramInput::checked(
                    syntax.admitted_program().expect(id),
                    SourceRoot::new(&source).unwrap().whole_block(),
                    0,
                )
                .unwrap();
                let mut observer = OptionsObserver::new();
                L2IrProducer::new(&arena, &source)
                    .unwrap()
                    .program_observed(input, ProgramScope::Nested, &mut observer)
                    .unwrap();
                let facts = observer.finish().unwrap();
                let component = facts.component().expect(id);
                let start = source.find("export default ").unwrap() + "export default ".len();
                let owner = Span::new(start as u32, source.len() as u32);
                assert_eq!(component.declaration, owner, "{id}");
                let expected = if shadows {
                    Vec::new()
                } else {
                    let start = source.find("moduleOnly").unwrap();
                    let key = Span::new(start as u32, (start + "moduleOnly".len()) as u32);
                    vec![OptionMember {
                        kind: OptionMemberKind::Data,
                        name: key,
                        key,
                        owner,
                    }]
                };
                assert_eq!(component.members, expected, "{id}");
                assert!(component.escaped.is_empty(), "{id}");
            }
        })
        .expect("small-stack binding observer thread")
        .join()
        .expect("deep original binding observation");
}
