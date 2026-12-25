//! Prototype setters are not own data properties; the other object forms are.
#[expect(dead_code, reason = "these cases require only the Options observer")]
mod support {
    pub mod vue_options;
    pub mod vue_setup;
}

use serde::Deserialize;
use vize_ir_l2::framework::vue::{
    ComponentOptions, ComponentShape, OptionKey, OptionMember, OptionMemberKind,
};
use vize_shared_lib::{Span, String, cstr};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    script: String,
    native_keys: Vec<String>,
}
#[derive(Deserialize)]
struct Pack {
    cases: Vec<Case>,
}

#[test]
fn local_prototype_setters_never_supply_module_or_inherited_members() {
    let pack: Pack =
        serde_json::from_str(include_str!("fixtures/vue_options_prototype_returns.json"))
            .expect("independent prototype cases");
    assert_eq!(pack.cases.len(), 7);
    for case in pack.cases {
        let source = cstr!("<!-- 日本 -->\r\n<script>{}</script>", case.script);
        let (_, _, facts) = support::vue_options::observe(&source).expect("original authored SFC");
        let facts = facts.expect("complete Options analysis");
        let start = source.find("export default ").unwrap() + "export default ".len();
        let owner = Span::new(start as u32, source.rfind("</script>").unwrap() as u32);
        let data = source.find("data()").unwrap();
        let data = Span::new(data as u32, (data + "data".len()) as u32);
        let members = case
            .native_keys
            .iter()
            .map(|name| {
                // Each authored object key is its name's final occurrence, after
                // any shorthand binding or setter-body use in the same script.
                let start = source
                    .rfind(name.as_str())
                    .expect("authored final object key");
                let key = Span::new(start as u32, (start + name.len()) as u32);
                OptionMember {
                    kind: OptionMemberKind::Data,
                    name: key,
                    key,
                    owner,
                }
            })
            .collect();
        assert_eq!(
            facts.component(),
            Some(&ComponentOptions {
                shape: ComponentShape::Options,
                declaration: owner,
                option_keys: vec![OptionKey {
                    name: data,
                    key: data
                }],
                members,
                escaped: Vec::new(),
            }),
            "{}",
            case.id
        );
    }
}
