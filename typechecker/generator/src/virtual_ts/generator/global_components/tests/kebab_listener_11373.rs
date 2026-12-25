//! #11373: keep a typed registry owner before a listener needs its value.

#[test]
fn default_unknown_and_local_component_policies_remain_separate() {
    let unknown = "<unregistered-link to=\"/\" @click=\"() => {}\" />";
    let default = super::generate("", unknown, false);
    let checked = super::generate("", unknown, true);
    let local = super::generate(
        "const GlobalLink = (props: { to: number }) => props.to;",
        "<global-link :to=\"1\" />",
        false,
    );
    for (id, result) in [
        ("unknown-default", &default),
        ("unknown-explicit-check", &checked),
        ("local-binding", &local),
    ] {
        println!("vize-global-listener-policy id={id} result={result:#?}");
    }
    let probes = |code: &str| {
        code.lines()
            .filter(|line| {
                line.starts_with("const { \"unregistered-link\":")
                    || line.starts_with("void __vize_global_component_")
            })
            .map(str::to_owned)
            .collect::<Vec<_>>()
    };
    assert_eq!(
        probes(&default.code),
        Vec::<String>::new(),
        "{}",
        default.code
    );
    assert_eq!(probes(&checked.code), vec![
        "const { \"unregistered-link\": __vize_global_component_0 } = {} as (\"UnregisteredLink\" extends keyof import('vue').GlobalComponents ? { \"unregistered-link\": unknown } : \"unregisteredLink\" extends keyof import('vue').GlobalComponents ? { \"unregistered-link\": unknown } : \"unregistered-link\" extends keyof import('vue').GlobalComponents ? { \"unregistered-link\": unknown } : {});".to_owned(),
        "void __vize_global_component_0;".to_owned(),
    ], "{}", checked.code);
    let local_registry = local
        .code
        .lines()
        .filter(|line| {
            line.starts_with("declare const global_link:")
                || line.starts_with("type $GlobalComponent<")
        })
        .collect::<Vec<_>>();
    assert_eq!(local_registry, Vec::<&str>::new(), "{}", local.code);
}
