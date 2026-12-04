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
use vize_l0::{Span, String, cstr};
use vize_l2::framework::vue::{ComponentShape, OptionMember, OptionMemberKind};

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
            use vize_l0::{Allocator, Lang, SourceRoot, recursion::with_stack_for_script};
            use vize_l1::embed::{
                EmbedSource,
                syntax::{ProgramOptions, parse_program_once},
            };
            use vize_l2::framework::vue::OptionsObserver;
            use vize_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};

            for hoisted in [false, true] {
                let declaration = if hoisted {
                    "var state = { nestedOnly: 2 };"
                } else {
                    "const unrelated = 2;"
                };
                let source = cstr!(
                    "const state = {{ moduleOnly: 1 }}; export default {{ data() {{ {}{}{} return state }} }}",
                    "{".repeat(2048),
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
